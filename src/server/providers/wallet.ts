import { createHmac } from 'node:crypto';
import type { WalletPassProvider, WalletPassRequest, WalletPassResult } from './types.ts';

export interface PasskitProviderConfig {
  getClientId: () => string;
  getClientSecret: () => string;
  getProgramId: () => string;
  fetchFn?: typeof fetch;
  now?: () => number;
}

export function signPasskitJwt(
  clientId: string,
  clientSecret: string,
  nowSec: number = Math.floor(Date.now() / 1000),
): string {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(
    JSON.stringify({ uid: clientId, iat: nowSec, exp: nowSec + 3600 }),
  ).toString('base64url');
  const signature = createHmac('sha256', clientSecret)
    .update(`${header}.${payload}`)
    .digest('base64url');
  return `${header}.${payload}.${signature}`;
}

export function createPasskitWalletProvider(config: PasskitProviderConfig): WalletPassProvider {
  const fetchFn = config.fetchFn ?? fetch;
  const nowFn = config.now ?? (() => Date.now());

  return {
    name: 'passkit',

    isConfigured(): boolean {
      return (
        config.getClientId().trim().length > 0 &&
        config.getClientSecret().trim().length > 0 &&
        config.getProgramId().trim().length > 0
      );
    },

    async issuePass(request: WalletPassRequest): Promise<WalletPassResult> {
      const clientId = config.getClientId().trim();
      const clientSecret = config.getClientSecret().trim();
      const programId = config.getProgramId().trim();

      if (!clientId || !clientSecret) {
        return {
          issued: false,
          provider: 'passkit',
          message: 'PassKit REST credentials are not configured.',
        };
      }

      if (!programId) {
        return {
          issued: false,
          provider: 'passkit',
          message: 'PassKit live issuance requires a verified program template (PASSKIT_PROGRAM_ID).',
        };
      }

      const token = signPasskitJwt(clientId, clientSecret, Math.floor(nowFn() / 1000));
      const response = await fetchFn('https://api.pub2.passkit.io/eventTickets/ticket', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          ticketTypeId: programId,
          ticketNumber: request.barcodeNumber,
          eventId: request.eventId,
          eventName: request.eventTitle,
          venue: request.venue,
          startDate: request.date,
          attendeeName: request.holderName,
          tier: request.tier,
        }),
        signal: AbortSignal.timeout(10_000),
      });

      if (!response.ok) {
        return {
          issued: false,
          provider: 'passkit',
          message: `PassKit issuance returned HTTP ${response.status}.`,
        };
      }

      const data = await response.json();
      return {
        issued: true,
        provider: 'passkit',
        message: 'Wallet pass issued via PassKit.',
        passUrl: typeof data?.url === 'string' ? data.url : undefined,
      };
    },
  };
}

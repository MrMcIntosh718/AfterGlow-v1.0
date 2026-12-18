import { createHmac, timingSafeEqual } from 'node:crypto';
import { ProviderError, isTimeoutError } from './errors.ts';
import type { CheckoutSessionParams, CheckoutSessionResult, PaymentProvider } from './types.ts';

export interface StripeProviderConfig {
  getSecretKey: () => string;
  getWebhookSecret: () => string;
  fetchFn?: typeof fetch;
  now?: () => number;
}

export function createStripeProvider(config: StripeProviderConfig): PaymentProvider {
  const fetchFn = config.fetchFn ?? fetch;
  const nowFn = config.now ?? (() => Date.now());

  return {
    name: 'stripe',

    isConfigured(): boolean {
      return config.getSecretKey().trim().length > 0;
    },

    async createCheckout(params: CheckoutSessionParams): Promise<CheckoutSessionResult> {
      const secretKey = config.getSecretKey().trim();
      if (!secretKey) {
        throw new ProviderError('stripe', 'Stripe checkout is not configured.', 'not-configured');
      }

      const body = new URLSearchParams({
        mode: 'payment',
        success_url: params.successUrl,
        cancel_url: params.cancelUrl,
        client_reference_id: params.referenceId,
        'line_items[0][price_data][currency]': params.currency.toLowerCase(),
        'line_items[0][price_data][unit_amount]': String(Math.round(params.amountCents)),
        'line_items[0][price_data][product_data][name]': params.description.slice(0, 120),
        'line_items[0][quantity]': '1',
      });

      try {
        const response = await fetchFn('https://api.stripe.com/v1/checkout/sessions', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${secretKey}`,
            'Content-Type': 'application/x-www-form-urlencoded',
          },
          body: body.toString(),
          signal: AbortSignal.timeout(10_000),
        });

        if (!response.ok) {
          throw new ProviderError(
            'stripe',
            `Stripe API returned HTTP ${response.status}`,
            'upstream',
            response.status,
          );
        }

        const session = await response.json();
        if (!session?.id || !session?.url) {
          throw new ProviderError('stripe', 'Stripe returned an incomplete session.', 'upstream');
        }

        return {
          id: String(session.id),
          url: String(session.url),
          provider: 'stripe',
        };
      } catch (error) {
        if (error instanceof ProviderError) throw error;
        throw new ProviderError(
          'stripe',
          'Stripe checkout request failed.',
          isTimeoutError(error) ? 'timeout' : 'upstream',
        );
      }
    },

    verifyWebhookSignature(rawBody: string, signatureHeader: string): boolean {
      const webhookSecret = config.getWebhookSecret().trim();
      if (!webhookSecret || !signatureHeader) return false;

      const parts = signatureHeader.split(',').map((part) => part.trim());
      const timestampPart = parts.find((part) => part.startsWith('t='));
      const signatures = parts
        .filter((part) => part.startsWith('v1='))
        .map((part) => part.slice(3));

      if (!timestampPart || signatures.length === 0) return false;

      const timestampSec = Number(timestampPart.slice(2));
      if (!Number.isFinite(timestampSec)) return false;

      const nowSec = Math.floor(nowFn() / 1000);
      if (Math.abs(nowSec - timestampSec) > 300) return false;

      const expectedHex = createHmac('sha256', webhookSecret)
        .update(`${timestampSec}.${rawBody}`)
        .digest('hex');
      const expectedBuf = Buffer.from(expectedHex, 'hex');

      return signatures.some((sigHex) => {
        if (!/^[0-9a-f]+$/i.test(sigHex)) return false;
        const actualBuf = Buffer.from(sigHex, 'hex');
        return actualBuf.length === expectedBuf.length && timingSafeEqual(actualBuf, expectedBuf);
      });
    },
  };
}

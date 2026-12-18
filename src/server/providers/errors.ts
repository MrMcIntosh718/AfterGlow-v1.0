export type ProviderErrorCode = 'not-configured' | 'upstream' | 'timeout';

export class ProviderError extends Error {
  readonly provider: string;
  readonly code: ProviderErrorCode;
  readonly upstreamStatus?: number;

  constructor(
    provider: string,
    message: string,
    code: ProviderErrorCode = 'upstream',
    upstreamStatus?: number,
  ) {
    super(message);
    this.name = 'ProviderError';
    this.provider = provider;
    this.code = code;
    this.upstreamStatus = upstreamStatus;
  }
}

export function isProviderError(error: unknown): error is ProviderError {
  return error instanceof ProviderError;
}

export function isTimeoutError(error: unknown): boolean {
  return error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');
}

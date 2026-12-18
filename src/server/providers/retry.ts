export interface RetryConfig {
  retries?: number;
  baseDelayMs?: number;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Conservative retry helper for idempotent GET requests:
 * retries transient 502/503/504 and network errors, never 429 or timeouts.
 */
export async function fetchWithRetry(
  fetchFn: typeof fetch,
  url: string,
  options?: RequestInit,
  config: RetryConfig = {},
): Promise<Response> {
  const retries = config.retries ?? 1;
  const baseDelayMs = config.baseDelayMs ?? 250;

  for (let attempt = 0; ; attempt += 1) {
    let response: Response;
    try {
      response = await fetchFn(url, options);
    } catch (error) {
      const name = error instanceof Error ? error.name : '';
      if (attempt >= retries || name === 'AbortError' || name === 'TimeoutError') {
        throw error;
      }
      await delay(baseDelayMs * 2 ** attempt + Math.floor(Math.random() * 100));
      continue;
    }

    const isTransient = response.status === 502 || response.status === 503 || response.status === 504;
    if (!isTransient || attempt >= retries) {
      return response;
    }
    await delay(baseDelayMs * 2 ** attempt + Math.floor(Math.random() * 100));
  }
}

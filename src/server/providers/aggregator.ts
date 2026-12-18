import type { EventItem } from '../../types.ts';
import { ProviderError } from './errors.ts';
import type { EventProvider, EventSearchPage, EventSearchParams } from './types.ts';

function normalizeDedupePart(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, '');
}

/**
 * Deduplicate events across providers by normalized (title, venue, date) and merge
 * platform listings when the same real-world event appears from multiple providers.
 */
export function deduplicateEvents(events: EventItem[]): EventItem[] {
  const byKey = new Map<string, EventItem>();

  for (const event of events) {
    const key = `${normalizeDedupePart(event.title)}|${normalizeDedupePart(event.venue)}|${event.date}`;
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, {
        ...event,
        ticketPlatforms: [...event.ticketPlatforms],
      });
      continue;
    }

    const seenPlatforms = new Set(existing.ticketPlatforms.map((p) => p.platformName));
    for (const platform of event.ticketPlatforms) {
      if (!seenPlatforms.has(platform.platformName)) {
        existing.ticketPlatforms.push(platform);
        seenPlatforms.add(platform.platformName);
      }
    }

    if (existing.latitude === undefined && event.latitude !== undefined) {
      existing.latitude = event.latitude;
      existing.longitude = event.longitude;
    }
  }

  return Array.from(byKey.values());
}

export interface AggregatedSearchResult extends EventSearchPage {
  providersQueried: string[];
  providerErrors: Array<{ provider: string; message: string }>;
}

/** Query all configured EventProviders concurrently and merge deduplicated results. */
export async function searchAllEventProviders(
  providers: EventProvider[],
  params: EventSearchParams,
): Promise<AggregatedSearchResult> {
  const configured = providers.filter((provider) => provider.isConfigured());
  if (configured.length === 0) {
    throw new ProviderError(
      'events',
      'No event provider is configured.',
      'not-configured',
    );
  }

  const settled = await Promise.allSettled(configured.map((provider) => provider.searchEvents(params)));

  const collectedEvents: EventItem[] = [];
  const providerErrors: Array<{ provider: string; message: string }> = [];
  let maxTotalPages = 0;
  let successCount = 0;

  settled.forEach((result, index) => {
    const provider = configured[index];
    if (result.status === 'fulfilled') {
      successCount += 1;
      collectedEvents.push(...result.value.events);
      maxTotalPages = Math.max(maxTotalPages, result.value.totalPages);
    } else {
      const reason = result.reason instanceof Error ? result.reason.message : 'Upstream error';
      providerErrors.push({ provider: provider.name, message: reason });
    }
  });

  if (successCount === 0) {
    const firstErr = settled[0]?.status === 'rejected' ? settled[0].reason : null;
    if (firstErr instanceof ProviderError) throw firstErr;
    throw new ProviderError('events', 'All event providers failed.', 'upstream');
  }

  return {
    events: deduplicateEvents(collectedEvents),
    page: params.page ?? 0,
    totalPages: maxTotalPages,
    providersQueried: configured.map((p) => p.name),
    providerErrors,
  };
}

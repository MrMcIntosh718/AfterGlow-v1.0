import type { EventItem } from '../../types.ts';
import { formatEventDate } from '../../shared/ticketmasterMapping.ts';
import { sanitizeHttpUrl } from '../../shared/eventUtils.ts';
import { ProviderError, isTimeoutError } from './errors.ts';
import { fetchWithRetry } from './retry.ts';
import type { EventProvider, EventSearchPage, EventSearchParams } from './types.ts';

const FALLBACK_BANNER = 'https://images.unsplash.com/photo-1501281668745-f7f57925c3b4?auto=format&fit=crop&w=1200&q=80';

export interface SeatGeekProviderConfig {
  getClientId: () => string;
  fetchFn?: typeof fetch;
}

export function createSeatGeekProvider(config: SeatGeekProviderConfig): EventProvider {
  const fetchFn = config.fetchFn ?? fetch;

  return {
    name: 'seatgeek',

    isConfigured(): boolean {
      return config.getClientId().trim().length > 0;
    },

    async searchEvents(params: EventSearchParams): Promise<EventSearchPage> {
      const clientId = config.getClientId().trim();
      if (!clientId) {
        throw new ProviderError('seatgeek', 'SeatGeek client ID is not configured.', 'not-configured');
      }

      const size = Math.max(1, Math.min(50, params.size ?? 20));
      const page = Math.max(1, (params.page ?? 0) + 1);
      const url = new URL('https://api.seatgeek.com/2/events');
      url.searchParams.set('client_id', clientId);
      url.searchParams.set('per_page', String(size));
      url.searchParams.set('page', String(page));

      if (params.keyword) url.searchParams.set('q', params.keyword);
      if (params.city) url.searchParams.set('venue.city', params.city);
      if (params.stateCode) url.searchParams.set('venue.state', params.stateCode);
      if (params.postalCode) url.searchParams.set('venue.postal_code', params.postalCode);
      if (Number.isFinite(params.latitude) && Number.isFinite(params.longitude)) {
        url.searchParams.set('lat', String(params.latitude));
        url.searchParams.set('lon', String(params.longitude));
        url.searchParams.set('range', `${Math.round(params.radiusMiles ?? 35)}mi`);
      }
      if (params.from) url.searchParams.set('datetime_local.gte', `${params.from}T00:00:00`);
      if (params.to) url.searchParams.set('datetime_local.lte', `${params.to}T23:59:59`);

      try {
        const response = await fetchWithRetry(fetchFn, url.toString(), {
          headers: { Accept: 'application/json' },
          signal: AbortSignal.timeout(10_000),
        });

        if (!response.ok) {
          throw new ProviderError(
            'seatgeek',
            `SeatGeek API returned HTTP ${response.status}`,
            'upstream',
            response.status,
          );
        }

        const data = await response.json();
        const rawEvents: any[] = data.events || [];
        const events: EventItem[] = rawEvents.map((ev: any) => {
          const venueObj = ev.venue || {};
          const rawDatetime = typeof ev.datetime_local === 'string' ? ev.datetime_local : '';
          const rawDate = rawDatetime.slice(0, 10) || '2026-08-01';
          const rawTime = rawDatetime.slice(11, 16) || '19:30';
          const performers = Array.isArray(ev.performers)
            ? ev.performers.map((p: any) => p.name).filter(Boolean).join(', ')
            : ev.title;
          const lowestPrice = Number(ev.stats?.lowest_price);
          const hasPrice = Number.isFinite(lowestPrice) && lowestPrice > 0;
          const baseMin = hasPrice ? Math.round(lowestPrice) : 0;
          const latitude = Number(venueObj.location?.lat);
          const longitude = Number(venueObj.location?.lon);

          return {
            id: `sg-${ev.id}`,
            title: ev.title || 'Live Event',
            category: ev.type === 'sports' ? 'Sports' : ev.type === 'comedy' ? 'Comedy' : 'Concert',
            artistOrPerformer: performers || ev.title,
            venue: venueObj.name || 'Venue TBA',
            city: venueObj.city || 'City TBA',
            state: venueObj.state || 'US',
            postalCode: venueObj.postal_code || '',
            latitude: Number.isFinite(latitude) ? latitude : undefined,
            longitude: Number.isFinite(longitude) ? longitude : undefined,
            date: rawDate,
            formattedDate: formatEventDate(rawDate),
            time: rawTime,
            doorsOpen: 'Doors TBA',
            bannerUrl: sanitizeHttpUrl(ev.performers?.[0]?.image || '', FALLBACK_BANNER),
            description: `Resale and primary inventory on SeatGeek for ${ev.title}.`,
            lineup: [{ time: rawTime, act: performers || ev.title, stage: 'Main' }],
            rating: 4.8,
            reviewsCount: 0,
            ageRestriction: 'All Ages',
            priceAlertActive: false,
            tags: ['SeatGeek', venueObj.city || 'Live Event'].filter(Boolean),
            ticketPlatforms: [
              {
                platformName: 'SeatGeek',
                logoColor: '#f05323',
                reliabilityScore: 98,
                directUrl: sanitizeHttpUrl(ev.url || '', 'https://seatgeek.com'),
                tiers: hasPrice
                  ? [
                      {
                        tierName: 'General Admission',
                        basePrice: baseMin,
                        fee: 0,
                        totalPrice: baseMin,
                        availableCount: Number(ev.stats?.listing_count) || 10,
                        dealScore: 'Best Value',
                        inStock: true,
                        feeEstimated: true,
                      },
                    ]
                  : [],
              },
            ],
            isTicketmasterLive: true,
            sourceProvider: 'seatgeek',
          };
        });

        const total = Number(data.meta?.total) || events.length;
        return {
          events,
          page: Math.max(0, (data.meta?.page ?? 1) - 1),
          totalPages: Math.max(1, Math.ceil(total / size)),
        };
      } catch (error) {
        if (error instanceof ProviderError) throw error;
        throw new ProviderError(
          'seatgeek',
          'SeatGeek request failed.',
          isTimeoutError(error) ? 'timeout' : 'upstream',
        );
      }
    },
  };
}

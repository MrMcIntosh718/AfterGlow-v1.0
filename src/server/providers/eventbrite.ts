import type { EventItem } from '../../types.ts';
import { formatEventDate } from '../../shared/ticketmasterMapping.ts';
import { sanitizeHttpUrl } from '../../shared/eventUtils.ts';
import { ProviderError, isTimeoutError } from './errors.ts';
import { fetchWithRetry } from './retry.ts';
import type { EventProvider, EventSearchPage, EventSearchParams } from './types.ts';

const FALLBACK_BANNER = 'https://images.unsplash.com/photo-1516450360452-9312f5e86fc7?auto=format&fit=crop&w=1200&q=80';

export interface EventbriteProviderConfig {
  getToken: () => string;
  fetchFn?: typeof fetch;
}

export function createEventbriteProvider(config: EventbriteProviderConfig): EventProvider {
  const fetchFn = config.fetchFn ?? fetch;

  return {
    name: 'eventbrite',

    isConfigured(): boolean {
      return config.getToken().trim().length > 0;
    },

    async searchEvents(params: EventSearchParams): Promise<EventSearchPage> {
      const token = config.getToken().trim();
      if (!token) {
        throw new ProviderError('eventbrite', 'Eventbrite token is not configured.', 'not-configured');
      }

      const page = Math.max(1, (params.page ?? 0) + 1);
      const url = new URL('https://www.eventbriteapi.com/v3/events/search/');
      url.searchParams.set('expand', 'venue,ticket_availability');
      url.searchParams.set('page', String(page));

      if (params.keyword) url.searchParams.set('q', params.keyword);
      const locationParts = [params.city, params.stateCode, params.postalCode].filter(Boolean);
      if (locationParts.length > 0) {
        url.searchParams.set('location.address', locationParts.join(', '));
      }
      if (Number.isFinite(params.latitude) && Number.isFinite(params.longitude)) {
        url.searchParams.set('location.latitude', String(params.latitude));
        url.searchParams.set('location.longitude', String(params.longitude));
        url.searchParams.set('location.within', `${Math.round(params.radiusMiles ?? 35)}mi`);
      }
      if (params.from) url.searchParams.set('start_date.range_start', `${params.from}T00:00:00Z`);
      if (params.to) url.searchParams.set('start_date.range_end', `${params.to}T23:59:59Z`);

      try {
        const response = await fetchWithRetry(fetchFn, url.toString(), {
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: 'application/json',
          },
          signal: AbortSignal.timeout(10_000),
        });

        if (!response.ok) {
          throw new ProviderError(
            'eventbrite',
            `Eventbrite API returned HTTP ${response.status}`,
            'upstream',
            response.status,
          );
        }

        const data = await response.json();
        const rawEvents: any[] = data.events || [];
        const events: EventItem[] = rawEvents.map((ev: any) => {
          const title = ev.name?.text || 'Live Event';
          const venueObj = ev.venue || {};
          const addr = venueObj.address || {};
          const rawStart = typeof ev.start?.local === 'string' ? ev.start.local : '';
          const rawDate = rawStart.slice(0, 10) || '2026-08-01';
          const rawTime = rawStart.slice(11, 16) || '19:30';
          const minPriceVal = Number(ev.ticket_availability?.minimum_ticket_price?.major_value);
          const hasPrice = Number.isFinite(minPriceVal) && minPriceVal > 0;
          const baseMin = hasPrice ? Math.round(minPriceVal) : 0;
          const latitude = Number.parseFloat(addr.latitude);
          const longitude = Number.parseFloat(addr.longitude);

          return {
            id: `eb-${ev.id}`,
            title,
            category: 'Concert',
            artistOrPerformer: title,
            venue: venueObj.name || 'Venue TBA',
            city: addr.city || 'City TBA',
            state: addr.region || 'US',
            postalCode: addr.postal_code || '',
            latitude: Number.isFinite(latitude) ? latitude : undefined,
            longitude: Number.isFinite(longitude) ? longitude : undefined,
            date: rawDate,
            formattedDate: formatEventDate(rawDate),
            time: rawTime,
            doorsOpen: 'Doors TBA',
            bannerUrl: sanitizeHttpUrl(ev.logo?.original?.url || '', FALLBACK_BANNER),
            description: ev.description?.text || `Eventbrite listing for ${title}.`,
            lineup: [{ time: rawTime, act: title, stage: 'Main' }],
            rating: 4.7,
            reviewsCount: 0,
            ageRestriction: 'All Ages',
            priceAlertActive: false,
            tags: ['Eventbrite', addr.city || 'Live Event'].filter(Boolean),
            ticketPlatforms: [
              {
                platformName: 'Eventbrite',
                logoColor: '#f05537',
                reliabilityScore: 96,
                directUrl: sanitizeHttpUrl(ev.url || '', 'https://www.eventbrite.com'),
                tiers: hasPrice
                  ? [
                      {
                        tierName: 'General Admission',
                        basePrice: baseMin,
                        fee: 0,
                        totalPrice: baseMin,
                        availableCount: 25,
                        dealScore: 'Standard',
                        inStock: true,
                        feeEstimated: true,
                      },
                    ]
                  : [],
              },
            ],
            isTicketmasterLive: true,
            sourceProvider: 'eventbrite',
          };
        });

        return {
          events,
          page: Math.max(0, (data.pagination?.page_number ?? 1) - 1),
          totalPages: data.pagination?.page_count ?? 1,
        };
      } catch (error) {
        if (error instanceof ProviderError) throw error;
        throw new ProviderError(
          'eventbrite',
          'Eventbrite request failed.',
          isTimeoutError(error) ? 'timeout' : 'upstream',
        );
      }
    },
  };
}

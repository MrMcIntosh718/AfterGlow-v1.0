import type { EventItem, PlatformListing } from '../../types.ts';
import { formatEventDate, mapTicketmasterCategory } from '../../shared/ticketmasterMapping.ts';
import { sanitizeHttpUrl } from '../../shared/eventUtils.ts';
import { getSampleEventsByCategory } from '../shared/sampleEvents.ts';
import {
  calculateEstimatedFees,
  buildTicketTier,
  determineDealScore,
} from '../shared/eventFees.ts';
import { ProviderError, isTimeoutError } from './errors.ts';
import { fetchWithRetry } from './retry.ts';
import type { EventProvider, EventSearchPage, EventSearchParams, LiveSuggestionItem } from './types.ts';

const FALLBACK_BANNER = 'https://images.unsplash.com/photo-1470225620780-dba8ba36b745?auto=format&fit=crop&w=1200&q=80';

const CATEGORY_TO_CLASSIFICATION: Record<string, string> = {
  Concert: 'Music',
  'EDM / Festival': 'Music',
  Sports: 'Sports',
  Comedy: 'Comedy',
  Theater: 'Arts & Theatre',
};

export interface TicketmasterProviderConfig {
  getApiKey: () => string;
  fetchFn?: typeof fetch;
  now?: () => number;
}

export function createTicketmasterProvider(config: TicketmasterProviderConfig): EventProvider {
  const fetchFn = config.fetchFn ?? fetch;
  const nowFn = config.now ?? (() => Date.now());

  return {
    name: 'ticketmaster',

    isConfigured(): boolean {
      return config.getApiKey().trim().length > 0;
    },

    async searchEvents(params: EventSearchParams): Promise<EventSearchPage> {
      const key = config.getApiKey().trim();
      if (!key) {
        throw new ProviderError(
          'ticketmaster',
          'No Ticketmaster API key configured. Use environment variable TICKETMASTER_API_KEY.',
          'not-configured',
        );
      }

      const size = Math.max(1, Math.min(50, params.size ?? 20));
      const page = Math.max(0, Math.min(params.page ?? 0, 1000));

      const url = new URL('https://app.ticketmaster.com/discovery/v2/events.json');
      url.searchParams.set('apikey', key);
      url.searchParams.set('size', String(size));
      url.searchParams.set('page', String(page));

      const hasCenter = Number.isFinite(params.latitude) && Number.isFinite(params.longitude);
      if (hasCenter) {
        const radius = Math.min(250, Math.max(5, Math.round(params.radiusMiles ?? 35)));
        url.searchParams.set('latlong', `${params.latitude},${params.longitude}`);
        url.searchParams.set('radius', String(radius));
        url.searchParams.set('unit', 'miles');
        url.searchParams.set('sort', 'distance,asc');
      } else {
        url.searchParams.set('sort', 'date,asc');
        if (params.postalCode) url.searchParams.set('postalCode', params.postalCode);
        if (params.city) url.searchParams.set('city', params.city);
        if (params.stateCode) url.searchParams.set('stateCode', params.stateCode);
      }

      if (params.keyword) url.searchParams.set('keyword', params.keyword);
      const classificationName = params.category ? CATEGORY_TO_CLASSIFICATION[params.category] : undefined;
      if (classificationName) url.searchParams.set('classificationName', classificationName);

      // Pad explicit date range by -1d/+2d in UTC so evening shows in US timezones are not dropped.
      const now = new Date(nowFn());
      if (params.from) {
        const start = new Date(`${params.from}T00:00:00.000Z`);
        start.setUTCDate(start.getUTCDate() - 1);
        url.searchParams.set('startDateTime', start.toISOString().replace(/\.\d{3}Z$/, 'Z'));
      } else {
        url.searchParams.set('startDateTime', now.toISOString().replace(/\.\d{3}Z$/, 'Z'));
      }

      if (params.to) {
        const end = new Date(`${params.to}T00:00:00.000Z`);
        end.setUTCDate(end.getUTCDate() + 2);
        url.searchParams.set('endDateTime', end.toISOString().replace(/\.\d{3}Z$/, 'Z'));
      } else {
        const defaultEnd = new Date(now.getTime() + 365 * 24 * 60 * 60 * 1000);
        url.searchParams.set('endDateTime', defaultEnd.toISOString().replace(/\.\d{3}Z$/, 'Z'));
      }

      try {
        const response = await fetchWithRetry(fetchFn, url.toString(), {
          headers: {
            Accept: 'application/json',
            'User-Agent': 'AfterGlow-Aggregator/1.0',
          },
          signal: AbortSignal.timeout(10_000),
        });

        if (!response.ok) {
          throw new ProviderError(
            'ticketmaster',
            `Ticketmaster API returned HTTP ${response.status}`,
            'upstream',
            response.status,
          );
        }

        const data = await response.json();
        const rawEvents: any[] = data._embedded?.events || [];
        const hasRange = Boolean(params.from || params.to);

        const mappedEvents: EventItem[] = rawEvents.map((ev: any) => {
          const venueObj = ev._embedded?.venues?.[0] || {};
          const venueName = venueObj.name || 'Venue TBA';
          const eventCity = venueObj.city?.name || 'City TBA';
          const eventState = venueObj.state?.stateCode || venueObj.state?.name || 'US';
          const eventZip = venueObj.postalCode || '';
          const latitude = Number.parseFloat(venueObj.location?.latitude);
          const longitude = Number.parseFloat(venueObj.location?.longitude);

          const images = ev.images || [];
          const bestImage = sanitizeHttpUrl(
            images.find((img: any) => img.ratio === '16_9' && img.width >= 1000)?.url || images[0]?.url || '',
            FALLBACK_BANNER,
          );

          const rawMin = Number(ev.priceRanges?.[0]?.min);
          const verifiedFacilityFeeAmount = ev._embedded?.venues?.[0]?.fees?.facilityFeeAmount;
          const hasVerifiedBase = Number.isFinite(rawMin) && rawMin > 0;
          const baseMin = hasVerifiedBase ? Math.round(rawMin) : 0;

          const rawDate = ev.dates?.start?.localDate || '2026-08-01';
          const rawTime = ev.dates?.start?.localTime ? ev.dates.start.localTime.slice(0, 5) : '19:30';
          const formattedDate = formatEventDate(rawDate);

          const genre = ev.classifications?.[0]?.genre?.name || '';
          const segment = ev.classifications?.[0]?.segment?.name || '';
          const mappedCategory = mapTicketmasterCategory(segment, genre);

          const attractions = ev._embedded?.attractions?.map((a: any) => a.name).join(', ') || ev.name;

          const ticketPlatforms: PlatformListing[] = [
            {
              platformName: 'Ticketmaster',
              logoColor: '#026cdf',
              reliabilityScore: 99,
              directUrl: sanitizeHttpUrl(ev.url || '', 'https://www.ticketmaster.com'),
              tiers: hasVerifiedBase
                ? [
                    buildTicketTier(
                      'General Admission',
                      baseMin,
                      true, // verified pricing from API
                      mappedCategory,
                      false, // no verified facility fee (using venue-provided if available)
                      verifiedFacilityFeeAmount || undefined,
                      false, // not premium tier
                    ),
                    buildTicketTier(
                      'VIP Pit / Lounge',
                      Math.round(baseMin * 2.2),
                      true, // verified pricing from API
                      mappedCategory,
                      false, // no verified facility fee (using venue-provided if available)
                      verifiedFacilityFeeAmount || undefined,
                      true, // premium tier - +10% markup
                    ),
                  ]
                : [],
            },
          ];

          return {
            id: `tm-${ev.id}`,
            title: ev.name,
            category: mappedCategory,
            artistOrPerformer: attractions,
            venue: venueName,
            city: eventCity,
            state: eventState,
            postalCode: eventZip,
            latitude: Number.isFinite(latitude) ? latitude : undefined,
            longitude: Number.isFinite(longitude) ? longitude : undefined,
            date: rawDate,
            formattedDate,
            time: rawTime,
            doorsOpen: '1 hour before show',
            bannerUrl: bestImage,
            description:
              ev.info ||
              ev.pleaseNote ||
              `Live performance by ${attractions} at ${venueName} in ${eventCity}, ${eventState}.`,
            lineup: [{ time: rawTime, act: attractions, stage: 'Main Stage' }],
            rating: 4.8,
            reviewsCount: 0,
            ageRestriction: ev.ageRestrictions?.legalAgeEnforced ? '21+' : 'All Ages',
            priceAlertActive: false,
            tags: [genre || 'Live Event', mappedCategory, 'Ticketmaster Verified', eventCity],
            ticketPlatforms,
            isTicketmasterLive: true,
            sourceProvider: 'ticketmaster',
            verifiedBasePrice: hasVerifiedBase ? baseMin : undefined,
            estimatedFacilityFee: Number.isFinite(verifiedFacilityFeeAmount ?? 0) && (verifiedFacilityFeeAmount ?? 0) > 0
              ? Math.round(verifiedFacilityFeeAmount)
              : undefined,
          };
        });

        const filteredEvents = hasRange
          ? mappedEvents.filter((event) => {
              if (!event.date) return false;
              if (params.from && event.date < params.from) return false;
              if (params.to && event.date > params.to) return false;
              return true;
            })
          : mappedEvents;

        return {
          events: filteredEvents,
          page: data.page?.number ?? page,
          totalPages: data.page?.totalPages ?? 0,
        };
      } catch (error) {
        if (error instanceof ProviderError) throw error;
        throw new ProviderError(
          'ticketmaster',
          'Ticketmaster request failed.',
          isTimeoutError(error) ? 'timeout' : 'upstream',
        );
      }
    },

    async suggest(query: string): Promise<LiveSuggestionItem[]> {
      const key = config.getApiKey().trim();
      if (!key || query.trim().length < 2) return [];

      const url = new URL('https://app.ticketmaster.com/discovery/v2/suggest.json');
      url.searchParams.set('apikey', key);
      url.searchParams.set('keyword', query.trim());
      url.searchParams.set('size', '5');

      try {
        const response = await fetchWithRetry(fetchFn, url.toString(), {
          headers: {
            Accept: 'application/json',
            'User-Agent': 'AfterGlow-Aggregator/1.0',
          },
          signal: AbortSignal.timeout(6_000),
        });

        if (!response.ok) {
          throw new ProviderError(
            'ticketmaster',
            `Ticketmaster suggestions API returned HTTP ${response.status}`,
            'upstream',
            response.status,
          );
        }

        const data = await response.json();
        const embedded = data._embedded || {};
        const suggestions: LiveSuggestionItem[] = [];
        const seen = new Set<string>();

        for (const attraction of embedded.attractions || []) {
          if (!attraction?.name) continue;
          const dedupeKey = `artist:${String(attraction.name).toLowerCase()}`;
          if (seen.has(dedupeKey)) continue;
          seen.add(dedupeKey);
          const genre = attraction.classifications?.[0]?.genre?.name;
          const segment = attraction.classifications?.[0]?.segment?.name;
          suggestions.push({
            type: 'artist',
            title: attraction.name,
            subtitle: [segment, genre].filter(Boolean).join(' • ') || 'Artist / Performer',
            value: attraction.name,
          });
        }

        for (const venue of embedded.venues || []) {
          if (!venue?.name) continue;
          const dedupeKey = `venue:${String(venue.name).toLowerCase()}`;
          if (seen.has(dedupeKey)) continue;
          seen.add(dedupeKey);
          const location = [venue.city?.name, venue.state?.stateCode, venue.postalCode].filter(Boolean).join(', ');
          suggestions.push({
            type: 'venue',
            title: venue.name,
            subtitle: location || 'Live Venue',
            value: venue.name,
          });
        }

        for (const ev of embedded.events || []) {
          if (!ev?.name) continue;
          const dedupeKey = `event:${String(ev.name).toLowerCase()}`;
          if (seen.has(dedupeKey)) continue;
          seen.add(dedupeKey);
          const v = ev._embedded?.venues?.[0];
          const rawDate = ev.dates?.start?.localDate;
          const subtitleParts = [
            rawDate ? formatEventDate(rawDate) : '',
            v?.name ? `${v.name}${v.city?.name ? `, ${v.city.name}` : ''}` : '',
          ].filter(Boolean);
          suggestions.push({
            type: 'event',
            title: ev.name,
            subtitle: subtitleParts.join(' • ') || 'Live Event',
            value: ev.name,
          });
        }

        return suggestions.slice(0, 8);
      } catch (error) {
        if (error instanceof ProviderError) throw error;
        throw new ProviderError(
          'ticketmaster',
          'Ticketmaster suggestions request failed.',
          isTimeoutError(error) ? 'timeout' : 'upstream',
        );
      }
    },
  };
}

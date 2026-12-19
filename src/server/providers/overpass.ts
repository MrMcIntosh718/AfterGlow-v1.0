import { fetchWithRetry } from './retry.ts';
import { ProviderError } from './errors.ts';
import type { NearbyPoi, NearbyPoiKind, PoiProvider } from './types.ts';

const OVERPASS_ENDPOINT = 'https://overpass-api.de/api/interpreter';

function haversineMiles(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  const miles = 3958.8 * 2 * Math.asin(Math.min(1, Math.sqrt(a)));
  return Math.round(miles * 100) / 100;
}

function buildOverpassQuery(lat: number, lon: number, radiusMeters: number, kind: NearbyPoiKind): string {
  const clauses: string[] = [];
  if (kind === 'all' || kind === 'food') {
    clauses.push(`node["amenity"~"^(restaurant|cafe|fast_food)$"]["name"](around:${radiusMeters},${lat},${lon});`);
  }
  if (kind === 'all' || kind === 'drinks') {
    clauses.push(`node["amenity"~"^(bar|pub|nightclub|biergarten)$"]["name"](around:${radiusMeters},${lat},${lon});`);
  }
  if (kind === 'all' || kind === 'attractions') {
    clauses.push(`node["tourism"~"^(attraction|museum|gallery|viewpoint)$"]["name"](around:${radiusMeters},${lat},${lon});`);
  }
  return `[out:json][timeout:8];(${clauses.join('')});out body 24;`;
}

function classifyPoi(tags: Record<string, string>): NearbyPoi['category'] {
  if (tags.tourism) return 'Attraction';
  if (tags.amenity && /^(bar|pub|nightclub|biergarten)$/.test(tags.amenity)) return 'Drinks';
  return 'Food';
}

export function createOverpassPoiProvider(fetchFn: typeof fetch = fetch): PoiProvider {
  return {
    name: 'openstreetmap-overpass',

    async searchNearby({ latitude, longitude, kind = 'all', radiusMeters = 1500 }): Promise<NearbyPoi[]> {
      if (
        !Number.isFinite(latitude) ||
        !Number.isFinite(longitude) ||
        latitude < -90 ||
        latitude > 90 ||
        longitude < -180 ||
        longitude > 180
      ) {
        return [];
      }

      const clampedRadius = Math.min(2500, Math.max(300, Math.round(radiusMeters)));
      const query = buildOverpassQuery(latitude, longitude, clampedRadius, kind);

      const response = await fetchWithRetry(fetchFn, OVERPASS_ENDPOINT, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
          'User-Agent': 'AfterGlow-Aggregator/1.0',
        },
        body: new URLSearchParams({ data: query }).toString(),
        signal: AbortSignal.timeout(8_000),
      });

      if (!response.ok) {
        throw new ProviderError(
          'openstreetmap-overpass',
          `Overpass API returned HTTP ${response.status}`,
          'upstream',
          response.status,
        );
      }

      const data = await response.json();
      const elements: any[] = Array.isArray(data?.elements) ? data.elements : [];
      const seen = new Set<string>();
      const pois: NearbyPoi[] = [];

      for (const el of elements) {
        const name = typeof el?.tags?.name === 'string' ? el.tags.name.trim() : '';
        const lat = Number(el?.lat);
        const lon = Number(el?.lon);
        if (!name || !Number.isFinite(lat) || !Number.isFinite(lon)) continue;

        const key = name.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);

        const tags: Record<string, string> = el.tags || {};
        const streetLine = [tags['addr:housenumber'], tags['addr:street']].filter(Boolean).join(' ');
        const address = [streetLine, tags['addr:city']].filter(Boolean).join(', ') || 'Near venue';

        pois.push({
          id: `osm-${el.type || 'node'}-${el.id}`,
          name,
          category: classifyPoi(tags),
          address,
          latitude: lat,
          longitude: lon,
          distanceMiles: haversineMiles(latitude, longitude, lat, lon),
          source: 'OpenStreetMap',
        });
      }

      return pois.sort((a, b) => a.distanceMiles - b.distanceMiles).slice(0, 12);
    },
  };
}

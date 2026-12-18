import { fetchWithRetry } from './retry.ts';
import type { WeatherForecast, WeatherProvider } from './types.ts';

const NWS_USER_AGENT = 'AfterGlow-Aggregator/1.0 (afterglow-events)';

export function createNwsWeatherProvider(fetchFn: typeof fetch = fetch): WeatherProvider {
  return {
    name: 'nws',

    async getForecast({ latitude, longitude, date }): Promise<WeatherForecast> {
      if (
        !Number.isFinite(latitude) ||
        !Number.isFinite(longitude) ||
        latitude < -90 ||
        latitude > 90 ||
        longitude < -180 ||
        longitude > 180
      ) {
        return {
          available: false,
          source: 'National Weather Service',
          date,
          reason: 'Invalid venue coordinates.',
        };
      }

      try {
        const pointsUrl = `https://api.weather.gov/points/${latitude.toFixed(4)},${longitude.toFixed(4)}`;
        const pointsRes = await fetchWithRetry(fetchFn, pointsUrl, {
          headers: {
            Accept: 'application/geo+json',
            'User-Agent': NWS_USER_AGENT,
          },
          signal: AbortSignal.timeout(8_000),
        });

        if (pointsRes.status === 404) {
          return {
            available: false,
            source: 'National Weather Service',
            date,
            reason: 'NWS forecasts are available for US locations only.',
          };
        }

        if (!pointsRes.ok) {
          return {
            available: false,
            source: 'National Weather Service',
            date,
            reason: `Weather lookup returned HTTP ${pointsRes.status}.`,
          };
        }

        const pointsData = await pointsRes.json();
        const forecastUrl = pointsData?.properties?.forecast as string | undefined;
        const city = pointsData?.properties?.relativeLocation?.properties?.city as string | undefined;
        const state = pointsData?.properties?.relativeLocation?.properties?.state as string | undefined;
        const locationName = [city, state].filter(Boolean).join(', ') || undefined;

        if (!forecastUrl) {
          return {
            available: false,
            source: 'National Weather Service',
            locationName,
            date,
            reason: 'No NWS forecast grid available for this venue.',
          };
        }

        const forecastRes = await fetchWithRetry(fetchFn, forecastUrl, {
          headers: {
            Accept: 'application/geo+json',
            'User-Agent': NWS_USER_AGENT,
          },
          signal: AbortSignal.timeout(8_000),
        });

        if (!forecastRes.ok) {
          return {
            available: false,
            source: 'National Weather Service',
            locationName,
            date,
            reason: `Forecast feed returned HTTP ${forecastRes.status}.`,
          };
        }

        const forecastData = await forecastRes.json();
        const periods: any[] = forecastData?.properties?.periods || [];
        const matchingPeriods = periods.filter(
          (period) => typeof period?.startTime === 'string' && period.startTime.slice(0, 10) === date,
        );

        if (matchingPeriods.length === 0) {
          return {
            available: false,
            source: 'National Weather Service',
            locationName,
            date,
            reason: 'NWS 7-day forecast window does not cover this event date yet.',
          };
        }

        // Prefer evening/night forecast when available for event-night accuracy.
        const chosen =
          matchingPeriods.find((period) => period.isDaytime === false) || matchingPeriods[0];

        return {
          available: true,
          source: 'National Weather Service',
          locationName,
          date,
          temperature: typeof chosen.temperature === 'number' ? chosen.temperature : undefined,
          temperatureUnit: typeof chosen.temperatureUnit === 'string' ? chosen.temperatureUnit : 'F',
          shortForecast: typeof chosen.shortForecast === 'string' ? chosen.shortForecast : undefined,
          detailedForecast: typeof chosen.detailedForecast === 'string' ? chosen.detailedForecast : undefined,
          windSpeed: typeof chosen.windSpeed === 'string' ? chosen.windSpeed : undefined,
          precipitationChance:
            typeof chosen.probabilityOfPrecipitation?.value === 'number'
              ? chosen.probabilityOfPrecipitation.value
              : null,
          isDaytime: typeof chosen.isDaytime === 'boolean' ? chosen.isDaytime : undefined,
        };
      } catch {
        return {
          available: false,
          source: 'National Weather Service',
          date,
          reason: 'Weather service is temporarily unavailable.',
        };
      }
    },
  };
}

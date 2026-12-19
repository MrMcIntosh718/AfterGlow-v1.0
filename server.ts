import dotenv from 'dotenv';
import express, { Express, Request, Response } from 'express';
import { createServer as createViteServer } from 'vite';
import path from 'path';
import { fileURLToPath } from 'url';
import { clampPageSize, firstString } from './src/shared/ticketmasterMapping.ts';
import { sanitizeHttpUrl } from './src/shared/eventUtils.ts';
import { searchAllEventProviders } from './src/server/providers/aggregator.ts';
import { isProviderError, isTimeoutError, ProviderError } from './src/server/providers/errors.ts';
import { createEventbriteProvider } from './src/server/providers/eventbrite.ts';
import { createNwsWeatherProvider } from './src/server/providers/nws.ts';
import { createOverpassPoiProvider } from './src/server/providers/overpass.ts';
import { createSeatGeekProvider } from './src/server/providers/seatgeek.ts';
import { createStripeProvider } from './src/server/providers/stripe.ts';
import { createTicketmasterProvider } from './src/server/providers/ticketmaster.ts';
import { createPasskitWalletProvider } from './src/server/providers/wallet.ts';
import type { EventProvider, NearbyPoiKind, PoiProvider, WeatherProvider } from './src/server/providers/types.ts';

// Load the documented local secrets file first; then allow a plain .env to fill unset values.
dotenv.config({ path: '.env.local' });
dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_REQUESTS = 60;
const MAX_RATE_LIMIT_BUCKETS = 5_000;

const EVENTS_CACHE_TTL_MS = 120_000;
const WEATHER_CACHE_TTL_MS = 1_200_000; // 20 minutes
const POI_CACHE_TTL_MS = 900_000; // 15 minutes
const MAX_CACHE_ENTRIES = 300;

const ALLOWED_PARTNER_DOMAINS = [
  'ticketmaster.com',
  'ticketmaster.ca',
  'ticketmaster.co.uk',
  'ticketmaster.com.au',
  'livenation.com',
  'ticketweb.com',
  'universe.com',
  'seatgeek.com',
  'stubhub.com',
  'vividseats.com',
  'dice.fm',
  'eventbrite.com',
  'axs.com',
];

export interface ServerOptions {
  fetchImpl?: typeof fetch;
  getApiKey?: () => string;
  getEventbriteToken?: () => string;
  getSeatGeekClientId?: () => string;
  getStripeSecretKey?: () => string;
  getStripeWebhookSecret?: () => string;
  getPasskitClientId?: () => string;
  getPasskitClientSecret?: () => string;
  getPasskitProgramId?: () => string;
  eventProviders?: EventProvider[];
  weatherProvider?: WeatherProvider;
  poiProvider?: PoiProvider;
  now?: () => number;
  serveFrontend?: boolean;
  rateLimitMax?: number;
}

function sanitizeQueryText(value: unknown, maxLength: number): string {
  return firstString(value).replace(/[\x00-\x1f\x7f]/g, '').slice(0, maxLength);
}

export function isValidIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export function isValidCoordinates(lat: number, lon: number): boolean {
  return Number.isFinite(lat) && Number.isFinite(lon) && lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180;
}

export function isAllowedPartnerUrl(raw: string): boolean {
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:') return false;
    return ALLOWED_PARTNER_DOMAINS.some(
      (domain) => url.hostname === domain || url.hostname.endsWith(`.${domain}`),
    );
  } catch {
    return false;
  }
}

export async function createApp(options: ServerOptions = {}): Promise<Express> {
  const app = express();
  const isProduction = process.env.NODE_ENV === 'production';

  const fetchFn = options.fetchImpl ?? fetch;
  const nowFn = options.now ?? (() => Date.now());
  const rateLimitMax = options.rateLimitMax ?? RATE_LIMIT_MAX_REQUESTS;
  const serveFrontend = options.serveFrontend ?? true;

  // Server-only credential getters; never fall back to VITE_-prefixed env vars.
  const getTicketmasterKey = options.getApiKey ?? (() => (process.env.TICKETMASTER_API_KEY || '').trim());
  const getEventbriteToken = options.getEventbriteToken ?? (() => (process.env.EVENTBRITE_TOKEN || '').trim());
  const getSeatGeekClientId = options.getSeatGeekClientId ?? (() => (process.env.SEATGEEK_CLIENT_ID || '').trim());
  const getStripeSecretKey = options.getStripeSecretKey ?? (() => (process.env.STRIPE_SECRET_KEY || '').trim());
  const getStripeWebhookSecret = options.getStripeWebhookSecret ?? (() => (process.env.STRIPE_WEBHOOK_SECRET || '').trim());
  const getPasskitClientId = options.getPasskitClientId ?? (() => (process.env.PASSKIT_CLIENT_ID || '').trim());
  const getPasskitClientSecret = options.getPasskitClientSecret ?? (() => (process.env.PASSKIT_CLIENT_SECRET || '').trim());
  const getPasskitProgramId = options.getPasskitProgramId ?? (() => (process.env.PASSKIT_PROGRAM_ID || '').trim());

  const ticketmasterProvider = createTicketmasterProvider({
    getApiKey: getTicketmasterKey,
    fetchFn,
    now: nowFn,
  });
  const eventbriteProvider = createEventbriteProvider({
    getToken: getEventbriteToken,
    fetchFn,
  });
  const seatGeekProvider = createSeatGeekProvider({
    getClientId: getSeatGeekClientId,
    fetchFn,
  });

  const eventProviders = options.eventProviders ?? [ticketmasterProvider, eventbriteProvider, seatGeekProvider];
  const weatherProvider = options.weatherProvider ?? createNwsWeatherProvider(fetchFn);
  const poiProvider = options.poiProvider ?? createOverpassPoiProvider(fetchFn);
  const stripeProvider = createStripeProvider({
    getSecretKey: getStripeSecretKey,
    getWebhookSecret: getStripeWebhookSecret,
    fetchFn,
    now: nowFn,
  });
  const walletProvider = createPasskitWalletProvider({
    getClientId: getPasskitClientId,
    getClientSecret: getPasskitClientSecret,
    getProgramId: getPasskitProgramId,
    fetchFn,
    now: nowFn,
  });

  const rateLimitBuckets = new Map<string, { count: number; resetAt: number }>();
  const responseCache = new Map<string, { expiresAt: number; payload: Record<string, unknown> }>();

  function checkRateLimit(clientIp: string): number | null {
    const now = nowFn();
    let bucket = rateLimitBuckets.get(clientIp);
    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + RATE_LIMIT_WINDOW_MS };
      rateLimitBuckets.set(clientIp, bucket);
    }
    bucket.count += 1;

    if (rateLimitBuckets.size > MAX_RATE_LIMIT_BUCKETS) {
      for (const [key, value] of rateLimitBuckets) {
        if (value.resetAt <= now) rateLimitBuckets.delete(key);
        if (rateLimitBuckets.size <= MAX_RATE_LIMIT_BUCKETS) break;
      }
      if (rateLimitBuckets.size > MAX_RATE_LIMIT_BUCKETS) {
        const oldestKey = rateLimitBuckets.keys().next().value;
        if (oldestKey) rateLimitBuckets.delete(oldestKey);
      }
    }

    if (bucket.count <= rateLimitMax) return null;
    return Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
  }

  function getCachedResponse(cacheKey: string): Record<string, unknown> | null {
    const now = nowFn();
    const entry = responseCache.get(cacheKey);
    if (!entry) return null;
    if (entry.expiresAt <= now) {
      responseCache.delete(cacheKey);
      return null;
    }
    return entry.payload;
  }

  function setCachedResponse(cacheKey: string, payload: Record<string, unknown>, ttlMs: number): void {
    const now = nowFn();
    if (responseCache.size >= MAX_CACHE_ENTRIES) {
      for (const [key, entry] of responseCache) {
        if (entry.expiresAt <= now) responseCache.delete(key);
        if (responseCache.size < MAX_CACHE_ENTRIES) break;
      }
      if (responseCache.size >= MAX_CACHE_ENTRIES) {
        const oldestKey = responseCache.keys().next().value;
        if (oldestKey) responseCache.delete(oldestKey);
      }
    }
    responseCache.set(cacheKey, { expiresAt: now + ttlMs, payload });
  }

  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), payment=()');
    // FIXED: Allow connections to all major ticketing/payment APIs (Ticketmaster, SeatGeek, Stripe, etc.)
    res.setHeader(
      'Content-Security-Policy',
      [
        "default-src 'self'",
        "script-src 'self' 'unsafe-inline' https://api.mapbox.com",
        "style-src 'self' 'unsafe-inline' https://api.mapbox.com https://fonts.googleapis.com",
        "font-src 'self' https://fonts.gstatic.com data:",
        "img-src 'self' https: data: blob:",
        // Allow connections to all major ticketing/payment APIs (Ticketmaster, SeatGeek, Stripe, PassKit)
        "connect-src 'self' https: data:",
        "worker-src 'self' blob:",
        "frame-ancestors 'none'",
      ].join('; '),
    );
    next();
  });

  // Stripe webhooks require raw body bytes for HMAC signature verification before express.json().
  app.post('/api/webhooks/stripe', express.raw({ type: 'application/json' }), (req: Request, res: Response) => {
    if (!getStripeWebhookSecret()) {
      return res.status(503).json({
        success: false,
        configured: false,
        message: 'Stripe webhook verification is not configured.',
      });
    }

    const signature = req.header('stripe-signature') || '';
    const rawBody = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : '';
    if (!stripeProvider.verifyWebhookSignature(rawBody, signature)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid Stripe webhook signature.',
      });
    }

    try {
      const event = JSON.parse(rawBody) as { id?: string; type?: string };
      return res.json({
        received: true,
        eventId: event.id || null,
        type: event.type || null,
      });
    } catch {
      return res.status(400).json({ success: false, message: 'Malformed webhook JSON.' });
    }
  });

  app.use(express.json({ limit: '64kb' }));

  // Provider capabilities overview (booleans only, never secrets)
  app.get('/api/capabilities', (_req: Request, res: Response) => {
    res.json({
      events: {
        ticketmaster: ticketmasterProvider.isConfigured(),
        eventbrite: eventbriteProvider.isConfigured(),
        seatgeek: seatGeekProvider.isConfigured(),
      },
      enrichment: {
        weather: true,
        places: true,
      },
      commerce: {
        stripe: stripeProvider.isConfigured(),
        wallet: walletProvider.isConfigured(),
      },
    });
  });

  // Status endpoint (backward compatible)
  app.get('/api/ticketmaster/status', (_req: Request, res: Response) => {
    const hasKey = ticketmasterProvider.isConfigured();
    res.json({
      connected: hasKey,
      hasKey,
      message: hasKey
        ? 'Ticketmaster Discovery API v2 connected with configured API key'
        : 'Ticketmaster API key not detected in environment. Operating in hybrid aggregator mode.',
    });
  });

  // Allowlisted partner redirect endpoint to avoid open redirects
  app.get('/api/go', (req: Request, res: Response) => {
    const target = firstString(req.query.u);
    if (!target || !isAllowedPartnerUrl(target)) {
      return res.status(400).json({
        success: false,
        message: 'Disallowed or invalid ticket partner URL.',
      });
    }
    return res.redirect(302, target);
  });

  // Ticketmaster live autocomplete suggestions proxy
  app.get('/api/ticketmaster/suggest', async (req: Request, res: Response) => {
    const retryAfter = checkRateLimit(req.ip || req.socket.remoteAddress || 'unknown');
    if (retryAfter !== null) {
      res.setHeader('Retry-After', String(retryAfter));
      return res.status(429).json({
        success: false,
        error: { code: 'rate_limited', message: 'Too many requests. Please try again shortly.' },
        suggestions: [],
      });
    }

    const q = sanitizeQueryText(req.query.q, 120);
    if (q.length < 2) {
      return res.json({ success: true, suggestions: [] });
    }

    if (!ticketmasterProvider.isConfigured() || !ticketmasterProvider.suggest) {
      return res.json({
        success: false,
        connected: false,
        error: {
          code: 'not-configured',
          provider: 'ticketmaster',
          message: 'Ticketmaster suggestions are not configured.',
        },
        suggestions: [],
      });
    }

    const cacheKey = `suggest:${q.toLowerCase()}`;
    const cached = getCachedResponse(cacheKey);
    if (cached) {
      return res.json({ ...cached, cached: true });
    }

    try {
      const suggestions = await ticketmasterProvider.suggest(q);
      const payload = { success: true, suggestions };
      setCachedResponse(cacheKey, payload, EVENTS_CACHE_TTL_MS);
      return res.json(payload);
    } catch (err) {
      console.warn('[Ticketmaster Suggest Error]', err instanceof Error ? err.message : err);
      if (isProviderError(err)) {
        return res.json({
          success: false,
          connected: err.code !== 'not-configured',
          error: {
            code: err.code,
            provider: err.provider,
            upstreamStatus: err.upstreamStatus,
            message: err.message,
          },
          suggestions: [],
        });
      }
      return res.status(500).json({
        success: false,
        error: {
          code: 'internal',
          provider: 'ticketmaster',
          message: 'Unable to fetch Ticketmaster suggestions right now.',
        },
        suggestions: [],
      });
    }
  });

  // Unified multi-provider events search proxy
  app.get('/api/ticketmaster/events', async (req: Request, res: Response) => {
    const retryAfter = checkRateLimit(req.ip || req.socket.remoteAddress || 'unknown');
    if (retryAfter !== null) {
      res.setHeader('Retry-After', String(retryAfter));
      return res.status(429).json({
        success: false,
        message: 'Too many requests. Please try again shortly.',
        events: [],
      });
    }

    const keyword = sanitizeQueryText(req.query.keyword, 200);
    const postalCode = sanitizeQueryText(req.query.postalCode, 12);
    const city = sanitizeQueryText(req.query.city, 120);
    const stateCode = sanitizeQueryText(req.query.stateCode, 2).toUpperCase();
    const category = sanitizeQueryText(req.query.category, 40);
    const fromDate = sanitizeQueryText(req.query.from, 10);
    const toDate = sanitizeQueryText(req.query.to, 10);
    const latRaw = firstString(req.query.lat);
    const lonRaw = firstString(req.query.lon);
    const radiusRaw = firstString(req.query.radius);
    const latitude = latRaw ? Number(latRaw) : undefined;
    const longitude = lonRaw ? Number(lonRaw) : undefined;
    const radiusMiles = radiusRaw ? Number(radiusRaw) : undefined;
    const size = Number(clampPageSize(req.query.size));
    const requestedPage = Number.parseInt(firstString(req.query.page), 10);
    const page = Number.isFinite(requestedPage) ? Math.max(0, Math.min(requestedPage, 1000)) : 0;

    if (postalCode && !/^[A-Za-z0-9 -]{2,12}$/.test(postalCode)) {
      return res.status(400).json({ success: false, message: 'Invalid postalCode format.', events: [] });
    }
    if (stateCode && !/^[A-Z]{2}$/.test(stateCode)) {
      return res.status(400).json({ success: false, message: 'Invalid stateCode format.', events: [] });
    }
    if ((fromDate && !isValidIsoDate(fromDate)) || (toDate && !isValidIsoDate(toDate))) {
      return res.status(400).json({ success: false, message: 'Invalid date format. Use YYYY-MM-DD.', events: [] });
    }
    if (fromDate && toDate && fromDate > toDate) {
      return res.status(400).json({ success: false, message: 'Start date must be on or before end date.', events: [] });
    }
    if ((latRaw || lonRaw) && (!isValidCoordinates(latitude ?? NaN, longitude ?? NaN))) {
      return res.status(400).json({ success: false, message: 'Invalid coordinates.', events: [] });
    }

    const anyConfigured = eventProviders.some((provider) => provider.isConfigured());
    if (!anyConfigured) {
      return res.status(200).json({
        success: false,
        connected: false,
        message: 'No Ticketmaster API key configured. Use environment variable TICKETMASTER_API_KEY.',
        events: [],
      });
    }

    const cacheKey = JSON.stringify({
      keyword: keyword.toLowerCase(),
      postalCode: postalCode.toUpperCase(),
      city: city.toLowerCase(),
      stateCode,
      category,
      fromDate,
      toDate,
      latitude: latitude !== undefined ? Number(latitude.toFixed(3)) : undefined,
      longitude: longitude !== undefined ? Number(longitude.toFixed(3)) : undefined,
      radiusMiles,
      size,
      page,
    });
    const cached = getCachedResponse(cacheKey);
    if (cached) {
      return res.json({ ...cached, cached: true });
    }

    try {
      const result = await searchAllEventProviders(eventProviders, {
        keyword: keyword || undefined,
        postalCode: postalCode || undefined,
        city: city || undefined,
        stateCode: stateCode || undefined,
        category: category || undefined,
        from: fromDate || undefined,
        to: toDate || undefined,
        latitude,
        longitude,
        radiusMiles: Number.isFinite(radiusMiles) ? radiusMiles : undefined,
        size,
        page,
      });

      const payload = {
        success: true,
        connected: true,
        count: result.events.length,
        page: result.page,
        totalPages: result.totalPages,
        providersQueried: result.providersQueried,
        providerErrors: result.providerErrors,
        events: result.events,
      };
      setCachedResponse(cacheKey, payload, EVENTS_CACHE_TTL_MS);
      return res.json(payload);
    } catch (err) {
      if (isProviderError(err) && err.code === 'upstream' && err.upstreamStatus) {
        return res.status(200).json({
          success: false,
          connected: true,
          status: err.upstreamStatus,
          message: err.message,
          events: [],
        });
      }
      console.error('[Events Proxy Error]', err instanceof Error ? err.message : err);
      return res.status(500).json({
        success: false,
        message: 'Unable to fetch Ticketmaster events right now.',
        events: [],
      });
    }
  });

  // Milestone 3: NWS Event-Night Weather endpoint (free, no key required)
  app.get('/api/weather', async (req: Request, res: Response) => {
    const retryAfter = checkRateLimit(req.ip || req.socket.remoteAddress || 'unknown');
    if (retryAfter !== null) {
      res.setHeader('Retry-After', String(retryAfter));
      return res.status(429).json({ available: false, reason: 'Too many requests.' });
    }

    const latitude = Number(firstString(req.query.lat));
    const longitude = Number(firstString(req.query.lon));
    const date = sanitizeQueryText(req.query.date, 10);

    if (!isValidCoordinates(latitude, longitude) || !isValidIsoDate(date)) {
      return res.status(400).json({
        available: false,
        reason: 'Provide valid lat, lon, and YYYY-MM-DD date.',
      });
    }

    const cacheKey = `weather:${latitude.toFixed(3)}:${longitude.toFixed(3)}:${date}`;
    const cached = getCachedResponse(cacheKey);
    if (cached) {
      return res.json({ ...cached, cached: true });
    }

    const forecast = await weatherProvider.getForecast({ latitude, longitude, date });
    const payload = { ...forecast } as Record<string, unknown>;
    setCachedResponse(cacheKey, payload, WEATHER_CACHE_TTL_MS);
    return res.json(payload);
  });

  // Milestone 3: OpenStreetMap Overpass nearby restaurants, bars, and attractions
  app.get('/api/places/nearby', async (req: Request, res: Response) => {
    const retryAfter = checkRateLimit(req.ip || req.socket.remoteAddress || 'unknown');
    if (retryAfter !== null) {
      res.setHeader('Retry-After', String(retryAfter));
      return res.status(429).json({ success: false, places: [] });
    }

    const latitude = Number(firstString(req.query.lat));
    const longitude = Number(firstString(req.query.lon));
    const kindRaw = sanitizeQueryText(req.query.kind, 20);
    const kind: NearbyPoiKind =
      kindRaw === 'food' || kindRaw === 'drinks' || kindRaw === 'attractions' ? kindRaw : 'all';
    const radiusRaw = Number(firstString(req.query.radius) || '1500');
    const radiusMeters = Number.isFinite(radiusRaw) ? Math.min(2500, Math.max(300, Math.round(radiusRaw))) : 1500;

    if (!isValidCoordinates(latitude, longitude)) {
      return res.status(400).json({ success: false, message: 'Provide valid lat and lon.', places: [] });
    }

    const cacheKey = `poi:${latitude.toFixed(3)}:${longitude.toFixed(3)}:${kind}:${radiusMeters}`;
    const cached = getCachedResponse(cacheKey);
    if (cached) {
      return res.json({ ...cached, cached: true });
    }

    try {
      const places = await poiProvider.searchNearby({ latitude, longitude, kind, radiusMeters });
      const payload = { success: true, source: 'OpenStreetMap', places };
      setCachedResponse(cacheKey, payload, POI_CACHE_TTL_MS);
      return res.json(payload);
    } catch (err) {
      console.warn('[Nearby Places Error]', err instanceof Error ? err.message : err);
      if (isProviderError(err)) {
        return res.status(err.code === 'timeout' ? 504 : 502).json({
          success: false,
          error: {
            code: err.code,
            provider: err.provider,
            upstreamStatus: err.upstreamStatus,
            message: err.message,
          },
          places: [],
        });
      }
      return res.status(502).json({
        success: false,
        message: 'Nearby places lookup temporarily unavailable.',
        places: [],
      });
    }
  });

  // Milestone 5: Stripe Checkout session creation (guarded by configuration)
  app.post('/api/checkout/session', async (req: Request, res: Response) => {
    if (!stripeProvider.isConfigured()) {
      return res.status(503).json({
        success: false,
        configured: false,
        message: 'Stripe checkout is not configured yet.',
      });
    }

    const body = req.body as Record<string, unknown> | undefined;
    const amountCents = Number(body?.amountCents);
    const currency = typeof body?.currency === 'string' ? body.currency.trim().toLowerCase() : 'usd';
    const description = typeof body?.description === 'string' ? body.description.trim() : '';
    const referenceId = typeof body?.referenceId === 'string' ? body.referenceId.trim() : '';
    const successUrl = sanitizeHttpUrl(typeof body?.successUrl === 'string' ? body.successUrl : '', '');
    const cancelUrl = sanitizeHttpUrl(typeof body?.cancelUrl === 'string' ? body.cancelUrl : '', '');

    if (
      !Number.isFinite(amountCents) ||
      amountCents < 100 ||
      !/^[a-z]{3}$/.test(currency) ||
      !description ||
      !referenceId ||
      !successUrl ||
      !cancelUrl
    ) {
      return res.status(400).json({
        success: false,
        message: 'Invalid checkout session parameters.',
      });
    }

    try {
      const session = await stripeProvider.createCheckout({
        amountCents,
        currency,
        description,
        referenceId,
        successUrl,
        cancelUrl,
      });
      return res.json({ success: true, ...session });
    } catch (err) {
      console.error('[Stripe Checkout Error]', err instanceof Error ? err.message : err);
      return res.status(502).json({
        success: false,
        message: 'Payment session creation failed.',
      });
    }
  });

  // Milestone 5: PassKit mobile wallet issuance endpoint (guarded by PASSKIT_PROGRAM_ID)
  app.post('/api/passes/wallet', async (req: Request, res: Response) => {
    if (!walletProvider.isConfigured()) {
      return res.status(503).json({
        issued: false,
        configured: false,
        message: 'PassKit live wallet issuance is not configured (requires PASSKIT_PROGRAM_ID).',
      });
    }

    const body = req.body as Record<string, unknown> | undefined;
    const eventId = typeof body?.eventId === 'string' ? body.eventId.trim() : '';
    const eventTitle = typeof body?.eventTitle === 'string' ? body.eventTitle.trim() : '';
    const venue = typeof body?.venue === 'string' ? body.venue.trim() : '';
    const date = typeof body?.date === 'string' ? body.date.trim() : '';
    const holderName = typeof body?.holderName === 'string' ? body.holderName.trim() : '';
    const tier = typeof body?.tier === 'string' ? body.tier.trim() : '';
    const barcodeNumber = typeof body?.barcodeNumber === 'string' ? body.barcodeNumber.trim() : '';

    if (!eventId || !eventTitle || !holderName || !barcodeNumber) {
      return res.status(400).json({ issued: false, message: 'Missing required pass fields.' });
    }

    try {
      const result = await walletProvider.issuePass({
        eventId,
        eventTitle,
        venue,
        date,
        holderName,
        tier,
        barcodeNumber,
      });

      if (!result.issued) {
        const error = new ProviderError('passkit', result.message, 'upstream');
        return res.status(502).json({
          success: false,
          issued: false,
          error: {
            code: error.code,
            provider: error.provider,
            upstreamStatus: error.upstreamStatus,
            message: error.message,
          },
        });
      }

      return res.status(200).json({ success: true, ...result });
    } catch (cause) {
      const error = isProviderError(cause)
        ? cause
        : new ProviderError(
            'passkit',
            isTimeoutError(cause)
              ? 'PassKit issuance request timed out.'
              : 'PassKit issuance request failed.',
            isTimeoutError(cause) ? 'timeout' : 'upstream',
          );
      console.error('[PassKit Wallet Error]', error.message);
      return res.status(error.code === 'timeout' ? 504 : 502).json({
        success: false,
        issued: false,
        error: {
          code: error.code,
          provider: error.provider,
          upstreamStatus: error.upstreamStatus,
          message: error.message,
        },
      });
    }
  });

  if (serveFrontend) {
    if (!isProduction) {
      const vite = await createViteServer({
        server: { middlewareMode: true, hmr: false },
        appType: 'spa',
      });
      app.use(vite.middlewares);
    } else {
      app.use(express.static(path.resolve(__dirname, 'dist')));
      app.get('/{*splat}', (_req: Request, res: Response) => {
        res.sendFile(path.resolve(__dirname, 'dist', 'index.html'));
      });
    }
  }

  return app;
}

async function startServer() {
  const parsedPort = process.env.PORT ? Number.parseInt(process.env.PORT, 10) : 3000;
  const PORT = Number.isFinite(parsedPort) && parsedPort > 0 ? parsedPort : 3000;
  const HOST = process.env.HOST || '127.0.0.1';
  const app = await createApp();

  app.listen(PORT, HOST, () => {
    console.log(`[AfterGlow v1.0] Server listening on http://${HOST}:${PORT}`);
  });
}

const isEntryPoint = Boolean(process.argv[1]) && path.resolve(process.argv[1]) === __filename;
if (isEntryPoint) {
  startServer().catch((err) => {
    console.error('[AfterGlow v1.0] Fatal startup error:', err);
    process.exit(1);
  });
}
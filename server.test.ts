import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createApp, isAllowedPartnerUrl, isValidIsoDate } from './server.ts';
import { createOverpassPoiProvider } from './src/server/providers/overpass.ts';
import { ProviderError } from './src/server/providers/errors.ts';

async function withServer(
  options: Parameters<typeof createApp>[0],
  run: (baseUrl: string) => Promise<void>,
) {
  const app = await createApp({ serveFrontend: false, ...options });
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const baseUrl = `http://127.0.0.1:${address.port}`;
  try {
    await run(baseUrl);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  }
}

test('isValidIsoDate validates calendar dates', () => {
  assert.equal(isValidIsoDate('2026-06-20'), true);
  assert.equal(isValidIsoDate('2026-02-30'), false);
  assert.equal(isValidIsoDate('2026-6-2'), false);
});

test('isAllowedPartnerUrl prevents open redirects', () => {
  assert.equal(isAllowedPartnerUrl('https://www.ticketmaster.com/event/123'), true);
  assert.equal(isAllowedPartnerUrl('https://seatgeek.com/tickets'), true);
  assert.equal(isAllowedPartnerUrl('http://ticketmaster.com/event/123'), false);
  assert.equal(isAllowedPartnerUrl('https://evil.example.com/?next=ticketmaster.com'), false);
  assert.equal(isAllowedPartnerUrl('javascript:alert(1)'), false);
});

test('GET /api/ticketmaster/status sets security headers and reports key presence', async () => {
  await withServer({ getApiKey: () => '' }, async (baseUrl) => {
    const res = await fetch(`${baseUrl}/api/ticketmaster/status`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(res.headers.get('x-frame-options'), 'DENY');
    assert.equal(res.headers.get('x-powered-by'), null);
    assert.ok(res.headers.get('content-security-policy')?.includes("default-src 'self'"));

    const body = await res.json();
    assert.equal(body.connected, false);
    assert.equal(body.hasKey, false);
  });
});

test('GET /api/go redirects allowlisted partners and rejects unknown hosts', async () => {
  await withServer({ getApiKey: () => '' }, async (baseUrl) => {
    const ok = await fetch(`${baseUrl}/api/go?u=${encodeURIComponent('https://www.ticketmaster.com/show')}`, {
      redirect: 'manual',
    });
    assert.equal(ok.status, 302);
    assert.equal(ok.headers.get('location'), 'https://www.ticketmaster.com/show');

    const bad = await fetch(`${baseUrl}/api/go?u=${encodeURIComponent('https://evil.example.com')}`, {
      redirect: 'manual',
    });
    assert.equal(bad.status, 400);
  });
});

test('GET /api/ticketmaster/events validates params, forwards category/dates, and caches responses', async () => {
  let upstreamCalls = 0;
  let capturedUrl = '';
  const mockFetch: typeof fetch = async (input) => {
    upstreamCalls += 1;
    capturedUrl = String(input);
    return new Response(
      JSON.stringify({
        _embedded: {
          events: [
            {
              id: 'ev1',
              name: 'Midnight Synth',
              url: 'https://www.ticketmaster.com/midnight-synth',
              dates: { start: { localDate: '2026-08-15', localTime: '21:00:00' } },
              priceRanges: [{ min: 50, max: 120 }],
              classifications: [{ segment: { name: 'Music' }, genre: { name: 'Electronic' } }],
              _embedded: {
                venues: [{ name: 'Warehouse 9', city: { name: 'Austin' }, state: { stateCode: 'TX' }, postalCode: '78701' }],
                attractions: [{ name: 'Synth Duo' }],
              },
            },
          ],
        },
        page: { number: 0, totalPages: 1 },
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  };

  await withServer({ getApiKey: () => 'test-key', fetchImpl: mockFetch }, async (baseUrl) => {
    const badZip = await fetch(`${baseUrl}/api/ticketmaster/events?postalCode=bad!`);
    assert.equal(badZip.status, 400);

    const badDates = await fetch(`${baseUrl}/api/ticketmaster/events?from=2026-09-01&to=2026-08-01`);
    assert.equal(badDates.status, 400);

    const first = await fetch(
      `${baseUrl}/api/ticketmaster/events?city=Austin&stateCode=tx&category=${encodeURIComponent('EDM / Festival')}&from=2026-08-01&to=2026-08-31`,
    );
    assert.equal(first.status, 200);
    const firstJson = await first.json();
    assert.equal(firstJson.success, true);
    assert.equal(firstJson.events.length, 1);
    assert.equal(firstJson.events[0].category, 'EDM / Festival');
    assert.equal(firstJson.events[0].ticketPlatforms.length, 1);
    assert.equal(firstJson.events[0].ticketPlatforms[0].platformName, 'Ticketmaster');
    assert.ok(capturedUrl.includes('classificationName=Music'));
    assert.ok(capturedUrl.includes('startDateTime=2026-07-31T00%3A00%3A00Z'));
    assert.ok(capturedUrl.includes('endDateTime=2026-09-02T00%3A00%3A00Z'));
    assert.equal(upstreamCalls, 1);

    const second = await fetch(
      `${baseUrl}/api/ticketmaster/events?city=Austin&stateCode=tx&category=${encodeURIComponent('EDM / Festival')}&from=2026-08-01&to=2026-08-31`,
    );
    const secondJson = await second.json();
    assert.equal(secondJson.cached, true);
    assert.equal(upstreamCalls, 1);
  });
});

test('GET /api/ticketmaster/events enforces per-IP rate limiting', async () => {
  await withServer({ getApiKey: () => '', rateLimitMax: 2 }, async (baseUrl) => {
    const r1 = await fetch(`${baseUrl}/api/ticketmaster/events`);
    const r2 = await fetch(`${baseUrl}/api/ticketmaster/events`);
    const r3 = await fetch(`${baseUrl}/api/ticketmaster/events`);
    assert.equal(r1.status, 200);
    assert.equal(r2.status, 200);
    assert.equal(r3.status, 429);
    assert.ok(r3.headers.get('retry-after'));
  });
});

test('GET /api/ticketmaster/suggest returns mapped live suggestions and caches them', async () => {
  let suggestCalls = 0;
  const mockFetch: typeof fetch = async () => {
    suggestCalls += 1;
    return new Response(
      JSON.stringify({
        _embedded: {
          attractions: [
            { name: 'Rufus Du Sol', classifications: [{ segment: { name: 'Music' }, genre: { name: 'Electronic' } }] },
          ],
          venues: [
            { name: 'Red Rocks Amphitheatre', city: { name: 'Morrison' }, state: { stateCode: 'CO' }, postalCode: '80465' },
          ],
          events: [
            {
              name: 'Rufus Du Sol Live',
              dates: { start: { localDate: '2026-08-20' } },
              _embedded: { venues: [{ name: 'Red Rocks', city: { name: 'Morrison' } }] },
            },
          ],
        },
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  };

  await withServer({ getApiKey: () => 'test-key', fetchImpl: mockFetch }, async (baseUrl) => {
    const short = await fetch(`${baseUrl}/api/ticketmaster/suggest?q=a`);
    assert.equal((await short.json()).suggestions.length, 0);
    assert.equal(suggestCalls, 0);

    const first = await fetch(`${baseUrl}/api/ticketmaster/suggest?q=rufus`);
    const firstBody = await first.json();
    assert.equal(firstBody.success, true);
    assert.equal(firstBody.suggestions.length, 3);
    assert.equal(firstBody.suggestions[0].type, 'artist');
    assert.equal(firstBody.suggestions[1].type, 'venue');
    assert.equal(firstBody.suggestions[2].type, 'event');
    assert.equal(suggestCalls, 1);

    const second = await fetch(`${baseUrl}/api/ticketmaster/suggest?q=RUFUS`);
    const secondBody = await second.json();
    assert.equal(secondBody.cached, true);
    assert.equal(suggestCalls, 1);
  });
});

test('GET /api/ticketmaster/suggest reports upstream 429 as a failure and does not retry it', async () => {
  let upstreamCalls = 0;
  const mockFetch: typeof fetch = async () => {
    upstreamCalls += 1;
    return new Response('rate limited', { status: 429 });
  };

  await withServer({ getApiKey: () => 'test-key', fetchImpl: mockFetch }, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/ticketmaster/suggest?q=concert`);
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.success, false);
    assert.equal(body.error.code, 'upstream');
    assert.equal(body.error.provider, 'ticketmaster');
    assert.equal(body.error.upstreamStatus, 429);
    assert.deepEqual(body.suggestions, []);
    assert.equal(upstreamCalls, 1);
  });
});

test('GET /api/ticketmaster/suggest retries network errors and returns a structured failure', async () => {
  let upstreamCalls = 0;
  const mockFetch: typeof fetch = async () => {
    upstreamCalls += 1;
    throw new TypeError('socket disconnected');
  };

  await withServer({ getApiKey: () => 'test-key', fetchImpl: mockFetch }, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/ticketmaster/suggest?q=concert`);
    const body = await response.json();

    assert.equal(body.success, false);
    assert.equal(body.error.code, 'upstream');
    assert.equal(body.error.provider, 'ticketmaster');
    assert.equal(body.error.message, 'Ticketmaster suggestions request failed.');
    assert.deepEqual(body.suggestions, []);
    assert.equal(upstreamCalls, 2);
  });
});

test('Overpass provider throws a structured ProviderError for non-success HTTP responses', async () => {
  const provider = createOverpassPoiProvider(async () => new Response('forbidden', { status: 403 }));

  await assert.rejects(
    provider.searchNearby({ latitude: 40.7, longitude: -74 }),
    (error: unknown) => {
      assert.ok(error instanceof ProviderError);
      assert.equal(error.provider, 'openstreetmap-overpass');
      assert.equal(error.code, 'upstream');
      assert.equal(error.upstreamStatus, 403);
      return true;
    },
  );
});

test('GET /api/places/nearby returns Overpass success and structured upstream failures', async () => {
  let status = 200;
  const mockFetch: typeof fetch = async () =>
    status === 200
      ? new Response(JSON.stringify({ elements: [] }), { status: 200 })
      : new Response('forbidden', { status });

  await withServer({ getApiKey: () => '', fetchImpl: mockFetch }, async (baseUrl) => {
    const success = await fetch(`${baseUrl}/api/places/nearby?lat=40.7&lon=-74`);
    const successBody = await success.json();
    assert.equal(success.status, 200);
    assert.equal(successBody.success, true);
    assert.deepEqual(successBody.places, []);

    status = 403;
    const failure = await fetch(`${baseUrl}/api/places/nearby?lat=40.8&lon=-74`);
    const failureBody = await failure.json();
    assert.equal(failure.status, 502);
    assert.equal(failureBody.success, false);
    assert.equal(failureBody.error.code, 'upstream');
    assert.equal(failureBody.error.provider, 'openstreetmap-overpass');
    assert.equal(failureBody.error.upstreamStatus, 403);
    assert.deepEqual(failureBody.places, []);
  });
});

test('POST /api/passes/wallet returns success when PassKit issues a pass', async () => {
  const mockFetch: typeof fetch = async () =>
    new Response(JSON.stringify({ url: 'https://passes.example/pass/123' }), { status: 201 });

  await withServer({
    getApiKey: () => '',
    getPasskitClientId: () => 'client',
    getPasskitClientSecret: () => 'secret',
    getPasskitProgramId: () => 'program',
    fetchImpl: mockFetch,
  }, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/passes/wallet`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ eventId: 'event-1', eventTitle: 'Show', holderName: 'Alex', barcodeNumber: '123' }),
    });
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.success, true);
    assert.equal(body.issued, true);
    assert.equal(body.passUrl, 'https://passes.example/pass/123');
  });
});

test('POST /api/passes/wallet returns structured failures for network and timeout errors', async () => {
  let failure: Error = new TypeError('socket disconnected');
  const mockFetch: typeof fetch = async () => {
    throw failure;
  };
  const options = {
    getApiKey: () => '',
    getPasskitClientId: () => 'client',
    getPasskitClientSecret: () => 'secret',
    getPasskitProgramId: () => 'program',
    fetchImpl: mockFetch,
  };

  await withServer(options, async (baseUrl) => {
    const request = () => fetch(`${baseUrl}/api/passes/wallet`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ eventId: 'event-1', eventTitle: 'Show', holderName: 'Alex', barcodeNumber: '123' }),
    });

    const networkResponse = await request();
    const networkBody = await networkResponse.json();
    assert.equal(networkResponse.status, 502);
    assert.equal(networkBody.success, false);
    assert.equal(networkBody.issued, false);
    assert.equal(networkBody.error.code, 'upstream');
    assert.equal(networkBody.error.provider, 'passkit');

    failure = new DOMException('request timed out', 'TimeoutError');
    const timeoutResponse = await request();
    const timeoutBody = await timeoutResponse.json();
    assert.equal(timeoutResponse.status, 504);
    assert.equal(timeoutBody.success, false);
    assert.equal(timeoutBody.issued, false);
    assert.equal(timeoutBody.error.code, 'timeout');
    assert.equal(timeoutBody.error.provider, 'passkit');
  });
});

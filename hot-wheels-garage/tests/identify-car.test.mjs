import { afterEach, beforeEach, expect, test, vi } from 'vitest';

const photo = { mimeType: 'image/jpeg', data: 'A'.repeat(400) };
const car = { name: 'Twin Mill', year: 1969, series: 'Original', rarity: 'premium', colorHex: '2fae4a', funFact: 'Two engines!', stats: { speed: 140, style: '88', stunt: null }, aiVideoPrompt: 'Zoom.' };
const reply = (text) => Response.json({ candidates: [{ content: { parts: [{ text: 'hmm', thought: true }, { text }] } }] });
const post = (body, headers = {}) =>
  new Request('https://x.test/.netlify/functions/identify-car', { method: 'POST', body: JSON.stringify(body), headers });

let handler;
let gemini;
beforeEach(async () => {
  vi.resetModules(); // fresh rate-limit window
  handler = (await import('../netlify/functions/identify-car.mjs')).default;
  gemini = vi.fn(async () => reply(JSON.stringify(car)));
  vi.stubGlobal('fetch', gemini);
  vi.stubEnv('GEMINI_API_KEY', 'secret-key');
  vi.stubEnv('GEMINI_MODEL', '');
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});
const modelsCalled = () => gemini.mock.calls.map(([url]) => /models\/(.+):generateContent/.exec(url)[1]);

test('returns cleaned details and keeps the key out of the URL', async () => {
  const res = await handler(post({ carPhoto: photo, basePhoto: photo }));
  expect(res.status).toBe(200);
  expect((await res.json()).car).toMatchObject({ name: 'Twin Mill', year: '1969', rarity: 'Premium', colorHex: '#2fae4a', stats: { speed: 100, style: 88, stunt: 50 } });
  const [url, init] = gemini.mock.calls[0];
  expect(url).not.toContain('secret-key');
  expect(init.headers['x-goog-api-key']).toBe('secret-key');
  const sent = JSON.parse(init.body);
  expect(sent.generationConfig.responseMimeType).toBe('application/json');
  expect(sent.contents[0].parts.filter((p) => p.inlineData)).toHaveLength(2);
  expect(modelsCalled()).toEqual(['gemini-helium']);
});

test('falls back to the lite model when the main one is overloaded', async () => {
  gemini.mockImplementationOnce(async () => new Response('busy', { status: 503 }));
  expect((await handler(post({ carPhoto: photo }))).status).toBe(200);
  expect(modelsCalled()).toEqual(['gemini-helium', 'gemini-3.5-flash-lite']);
});

test('steps down through simpler settings when a model rejects them', async () => {
  const reject = async () => new Response('unknown field', { status: 400 });
  gemini.mockImplementationOnce(reject).mockImplementationOnce(reject);
  expect((await handler(post({ carPhoto: photo }))).status).toBe(200);
  expect(modelsCalled()).toEqual(['gemini-helium', 'gemini-helium', 'gemini-helium']);
  expect(JSON.parse(gemini.mock.calls[2][1].body).generationConfig).toEqual({ responseMimeType: 'application/json' });
});

test('stops at once on a bad key', async () => {
  gemini.mockImplementation(async () => new Response('API key not valid', { status: 400 }));
  const res = await handler(post({ carPhoto: photo }));
  expect(res.status).toBe(502);
  expect((await res.json()).error).toBe('bad_key');
  expect(gemini).toHaveBeenCalledTimes(1);
});

test('reads JSON inside code fences and reports unusable answers', async () => {
  gemini.mockImplementationOnce(async () => reply('```json\n' + JSON.stringify(car) + '\n```'));
  expect((await handler(post({ carPhoto: photo }))).status).toBe(200);
  gemini.mockImplementation(async () => reply('sorry'));
  expect((await handler(post({ carPhoto: photo }))).status).toBe(502);
});

test('rejects bad requests without calling Gemini', async () => {
  expect((await handler(new Request('https://x.test/'))).status).toBe(405);
  expect((await handler(post({}))).status).toBe(400);
  expect((await handler(post({ carPhoto: { mimeType: 'text/html', data: photo.data } }))).status).toBe(400);
  expect((await handler(post({ carPhoto: photo }, { 'sec-fetch-site': 'cross-site' }))).status).toBe(403);
  vi.stubEnv('GEMINI_API_KEY', '');
  expect((await handler(post({ carPhoto: photo }))).status).toBe(503);
  expect(gemini).not.toHaveBeenCalled();
});

test('slows down a runaway client', async () => {
  const codes = [];
  for (let i = 0; i < 14; i++) codes.push((await handler(post({ carPhoto: photo }))).status);
  expect(codes.slice(0, 12).every((c) => c === 200)).toBe(true);
  expect(codes.slice(12)).toEqual([429, 429]);
});

const hang = (_url, { signal }) => new Promise((_ok, no) => signal.addEventListener('abort', () => no(signal.reason)));

test('starts the fallback alongside a slow main model and uses its answer', async () => {
  vi.useFakeTimers();
  gemini.mockImplementationOnce(hang);
  const pending = handler(post({ carPhoto: photo }));
  await vi.advanceTimersByTimeAsync(7_000);
  const res = await pending;
  vi.useRealTimers();
  expect(res.status).toBe(200);
  expect(modelsCalled()).toEqual(['gemini-helium', 'gemini-3.5-flash-lite']);
  expect(gemini.mock.calls[0][1].signal.aborted).toBe(true);
});

test('gives up before Netlify would cut it off', async () => {
  vi.useFakeTimers();
  gemini.mockImplementation(hang);
  const pending = handler(post({ carPhoto: photo }));
  await vi.advanceTimersByTimeAsync(25_000);
  const res = await pending;
  vi.useRealTimers();
  expect(res.status).toBe(502);
});

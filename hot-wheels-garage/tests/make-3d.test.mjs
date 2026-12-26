import { afterEach, beforeEach, expect, test, vi } from 'vitest';

const ID = '6ffdb041-55c6-4a0e-9f0e-0123456789ab';
const photo = { mimeType: 'image/jpeg', data: 'A'.repeat(400) };
const car = { name: 'Honda Prelude', year: '1998', colorHex: '#128a86', bodyType: 'street' };
const url = 'https://x.test/.netlify/functions/make-3d';
const post = (body, headers = {}) => new Request(url, { method: 'POST', body: JSON.stringify(body), headers });
const ok = (data) => Response.json({ code: 0, data });

let handler;
let replies;
let tripo;
beforeEach(async () => {
  vi.resetModules();
  handler = (await import('../netlify/functions/make-3d.mjs')).default;
  replies = {
    '/account/usage': () => ok({ items: [] }),
    '/files': () => ok({ file_token: 'file_1' }),
    '/generation/image-to-image': () => ok({ task_id: ID }),
    '/generation/image-to-model': () => ok({ task_id: ID }),
  };
  tripo = vi.fn(async (u, init) => replies[String(u).replace('https://openapi.tripo3d.ai/v3', '').split('?')[0]](init));
  vi.stubGlobal('fetch', tripo);
  vi.stubEnv('TRIPO_API_KEY', 'tsk_secret');
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});
const called = (path) => tripo.mock.calls.filter(([u]) => String(u).includes(path));

test('cleans the photo first, then builds the model from that picture', async () => {
  const first = await handler(post({ step: 'picture', photo, car }));
  expect(await first.json()).toEqual({ task: ID });
  const sent = JSON.parse(called('image-to-image')[0][1].body);
  expect(sent.input).toBe('file_1');
  expect(sent.prompt).toContain('Honda Prelude');
  expect(sent.prompt).toContain('Remove any hand');
  await handler(post({ step: 'model', from: ID }));
  expect(JSON.parse(called('image-to-model')[0][1].body)).toMatchObject({ input: ID, texture: true, face_limit: 20000 });
  await handler(post({ step: 'model', photo }));
  expect(JSON.parse(called('image-to-model')[1][1].body)).toMatchObject({ input: 'file_1', enable_image_autofix: true });
});

test('stops at the monthly limit without starting anything', async () => {
  vi.stubEnv('MAX_3D_MODELS_PER_MONTH', '2');
  const now = new Date().toISOString();
  replies['/account/usage'] = () => ok({ items: [{ type: 'image_to_model', created_at: now }, { type: 'image_to_image', created_at: now }, { type: 'image_to_model', created_at: now }, { type: 'image_to_model', created_at: '2020-01-01T00:00:00Z' }] });
  const res = await handler(post({ step: 'picture', photo, car }));
  expect((await res.json()).error).toBe('month_full');
  expect(called('/generation')).toHaveLength(0);
});

test('spends nothing when the monthly count cannot be read', async () => {
  replies['/account/usage'] = () => new Response('oops', { status: 500 });
  expect((await handler(post({ step: 'model', from: ID }))).status).toBe(502);
  expect(called('/generation')).toHaveLength(0);
});

test('a retired image model falls back to the default one', async () => {
  replies['/generation/image-to-image'] = (init) => (JSON.parse(init.body).model ? Response.json({ code: 2015, message: 'retired' }, { status: 400 }) : ok({ task_id: ID }));
  expect((await handler(post({ step: 'picture', photo, car }))).status).toBe(200);
});

test('reports progress and never sends the key to the result host', async () => {
  replies[`/tasks/${ID}`] = () => ok({ status: 'running', progress: 42 });
  expect(await (await handler(new Request(`${url}?task=${ID}`))).json()).toEqual({ state: 'building', progress: 42 });
  expect((await handler(new Request(`${url}?task=${ID}&file=1`))).status).toBe(409);
  replies[`/tasks/${ID}`] = () => ok({ status: 'success', output: { model_url: 'https://cdn.test/car.glb' } });
  replies['https://cdn.test/car.glb'] = () => new Response('glTF');
  const file = await handler(new Request(`${url}?task=${ID}&file=1`));
  expect(await file.text()).toBe('glTF');
  expect(JSON.stringify(called('cdn.test')[0][1] ?? {})).not.toContain('tsk_secret');
});

test('explains empty credit, a missing key and bad requests', async () => {
  replies['/generation/image-to-model'] = () => Response.json({ code: 2010, message: 'Insufficient credits' }, { status: 403 });
  expect((await (await handler(post({ step: 'model', from: ID }))).json()).error).toBe('no_credit');
  expect((await handler(new Request(`${url}?task=../account/balance`))).status).toBe(400);
  expect((await handler(post({ step: 'model', from: ID }, { 'sec-fetch-site': 'cross-site' }))).status).toBe(403);
  expect((await handler(post({ step: 'picture', photo: { mimeType: 'image/jpeg', data: '<x>' } }))).status).toBe(400);
  vi.stubEnv('TRIPO_API_KEY', '');
  expect((await (await handler(post({ step: 'model', from: ID }))).json()).error).toBe('not_configured');
  expect(await (await handler(new Request(url))).json()).toEqual({ on: false });
});

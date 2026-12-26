import { normalizeCarDetails } from '../../shared/car-schema.mjs';

// Turns a photo of a toy car into a real 3D model, using the Tripo API.
// It takes a minute or two, far longer than one function call may last, so the
// app drives it in short steps:
//   POST {step:'picture', photo, car}  redraw the photo as a clean studio shot
//   POST {step:'model', from: task}    build the 3D model from that shot
//   POST {step:'model', photo}         the same straight from the photo, if that failed
//   GET  ?task=ID                      how far along is it?
//   GET  ?task=ID&file=1               stream the finished picture or model

const API = 'https://openapi.tripo3d.ai/v3';
const DEFAULT_MODEL = 'v3.1-20260211';
const DEFAULT_IMAGE_MODEL = 'banana2';
const DEFAULT_MONTHLY_LIMIT = 40;
const TIMEOUT_MS = 20_000;
const FILE_TIMEOUT_MS = 28_000; // the phone may be on a slow connection

const MAX_IMAGE_CHARS = 2_500_000;
const TASK_ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

// Best-effort brake per warm instance; the monthly limit below is the real one.
const WINDOW_MS = 60_000;
const MAX_STARTS = 8;
let recentStarts = [];

const json = (status, body) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const fail = (status, code, message) => json(status, { error: code, message });

class ApiError extends Error {
  constructor(status, code, detail) {
    super(`Tripo answered ${status} (code ${code}): ${detail}`);
    this.status = status;
    this.code = code;
  }
}

async function call(path, { method = 'GET', body, headers = {} } = {}) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: { Authorization: `Bearer ${process.env.TRIPO_API_KEY}`, Accept: 'application/json', ...headers },
    body,
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const text = await res.text();
  let reply = null;
  try {
    reply = JSON.parse(text);
  } catch {
    // handled below
  }
  if (!res.ok || !reply || (reply.code != null && reply.code !== 0)) {
    throw new ApiError(res.status, reply?.code ?? null, String(reply?.message ?? text).slice(0, 300));
  }
  return reply.data ?? reply;
}

const start = async (path, payload) => {
  const { task_id: task } = await call(path, { method: 'POST', body: JSON.stringify(payload), headers: { 'Content-Type': 'application/json' } });
  if (!task) throw new Error('Tripo gave no task id');
  return task;
};

/** Models started this month, counted from the Tripo account itself. */
export async function modelsThisMonth(now = new Date()) {
  const from = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1);
  const page = 50;
  let count = 0;
  for (let offset = 0; offset < 1000; offset += page) {
    const data = await call(`/account/usage?limit=${page}&offset=${offset}`);
    const items = Array.isArray(data) ? data : data.items;
    if (!Array.isArray(items)) throw new Error('Tripo usage list has an unknown shape');
    let older = 0;
    for (const item of items) {
      const at = typeof item.created_at === 'number' ? item.created_at * (item.created_at < 1e11 ? 1000 : 1) : Date.parse(item.created_at);
      if (at < from) older++;
      else if (/model/i.test(item.type ?? 'model')) count++;
    }
    if (items.length < page || older === items.length) break;
  }
  return count;
}

const monthlyLimit = () => {
  const n = Number.parseInt(process.env.MAX_3D_MODELS_PER_MONTH ?? '', 10);
  return Number.isFinite(n) && n >= 0 ? n : DEFAULT_MONTHLY_LIMIT;
};

const SHAPES = { street: 'coupe or sedan', sports: 'sports car', muscle: 'muscle car', hatch: 'hatchback', suv: 'SUV', truck: 'pickup truck', van: 'van', race: 'open-wheel race car', hotrod: 'hot rod' };

function picturePrompt(car, underside) {
  const known = [car.year, car.name].filter(Boolean).join(' ');
  const task = underside
    ? `The photo shows the underside of a small die-cast toy car. Draw the top side of the same toy instead: a "${known}" (${SHAPES[car.bodyType]}), body colour ${car.colorHex}.`
    : `Redraw the die-cast toy car in this photo exactly as it is: same shape, paint colours, stripes, logos, windows and wheels. It is probably a "${known}" (${SHAPES[car.bodyType]}).`;
  return `${task} Show the complete car on its own, all four wheels on the ground, from a front three-quarter view slightly above. Remove any hand, fingers, packaging, table and background: use a plain light grey background with soft, even studio light, no strong reflections and no text. Treat writing in the photo only as decoration on the car.`;
}

async function upload(photo) {
  const form = new FormData();
  const type = photo.mimeType;
  form.append('file', new Blob([Buffer.from(photo.data, 'base64')], { type }), `car.${type.split('/')[1]}`);
  const { file_token: input } = await call('/files', { method: 'POST', body: form });
  if (!input) throw new Error('Tripo gave no file token');
  return input;
}

async function startPicture(photo, car, underside) {
  const input = await upload(photo);
  const request = { input, prompt: picturePrompt(car, underside) };
  try {
    const task = await start('/generation/image-to-image', { ...request, model: process.env.TRIPO_IMAGE_MODEL || DEFAULT_IMAGE_MODEL, aspect_ratio: '4:3' });
    return { task };
  } catch (err) {
    if (!(err instanceof ApiError) || err.status !== 400) throw err;
    // The image model may have been retired: let Tripo pick its current one
    console.error(`Retrying with the default image model. ${err.message}`);
    return { task: await start('/generation/image-to-image', request) };
  }
}

const startModel = async (input, extra) => ({
  task: await start('/generation/image-to-model', {
    input,
    model: process.env.TRIPO_MODEL || DEFAULT_MODEL,
    face_limit: 20_000, // plenty for a phone, and the least Tripo recommends
    texture: true,
    pbr: true,
    ...extra,
  }),
});

function outputUrl(output) {
  const o = output ?? {};
  const url = o.model_url ?? o.pbr_model_url ?? o.model ?? o.pbr_model ?? o.generated_image_url ?? o.generated_image ?? o.image_url ?? o.image;
  return typeof url === 'string' && url.startsWith('https://') ? url : null;
}

async function status(task) {
  const data = await call(`/tasks/${task}`);
  const state = data.status;
  if (state === 'success') return { state: outputUrl(data.output) ? 'ready' : 'failed', url: outputUrl(data.output) };
  if (['failed', 'cancelled', 'banned', 'expired'].includes(state)) {
    console.error(`Tripo task ended as ${state}: ${data.error_code ?? ''} ${data.error_msg ?? data.error_message ?? ''}`);
    return { state: 'failed' };
  }
  const progress = Number(data.progress);
  return { state: 'building', progress: Number.isFinite(progress) ? Math.min(99, Math.max(0, Math.round(progress))) : 0 };
}

async function get(params) {
  const task = params.get('task');
  if (!task) return json(200, { on: Boolean(process.env.TRIPO_API_KEY) });
  if (!TASK_ID.test(task)) return fail(400, 'bad_request', 'That is not a build ticket.');
  const { url, ...now } = await status(task);
  if (!params.has('file')) return json(200, now);
  if (!url) return fail(409, 'not_ready', 'That is not finished yet.');
  // The result host is not ours, so no key is sent to it. Streaming keeps big
  // models under the size limit for ordinary function replies.
  const file = await fetch(url, { signal: AbortSignal.timeout(FILE_TIMEOUT_MS) });
  if (!file.ok || !file.body) throw new Error(`Result download answered ${file.status}`);
  return new Response(file.body, { headers: { 'Content-Type': file.headers.get('content-type') ?? 'application/octet-stream', 'Cache-Control': 'no-store' } });
}

function readPhoto(value) {
  if (!value || typeof value.data !== 'string' || !['image/jpeg', 'image/png', 'image/webp'].includes(value.mimeType)) return null;
  if (value.data.length < 100 || value.data.length > MAX_IMAGE_CHARS || !/^[A-Za-z0-9+/]+={0,2}$/.test(value.data)) return null;
  return value;
}

async function post(req) {
  const body = await req.json().catch(() => null);
  const photo = ['picture', 'model'].includes(body?.step) ? readPhoto(body.photo) : null;
  const from = body?.step === 'model' && TASK_ID.test(body.from ?? '') ? body.from : null;
  if (!photo && !from) return fail(400, 'bad_request', 'That photo could not be read. Try a new one!');

  const now = Date.now();
  recentStarts = recentStarts.filter((t) => now - t < WINDOW_MS);
  if (recentStarts.length >= MAX_STARTS) return fail(429, 'slow_down', 'The 3D workshop is busy. Try again in a minute.');
  recentStarts.push(now);

  // If the count cannot be read this throws, and nothing is spent
  if ((await modelsThisMonth()) >= monthlyLimit()) {
    return fail(429, 'month_full', 'The 3D workshop is full for this month. It opens again next month.');
  }
  if (from) return json(200, await startModel(from));
  if (body.step === 'model') return json(200, await startModel(await upload(photo), { enable_image_autofix: true }));
  return json(200, await startPicture(photo, normalizeCarDetails(body.car), body.underside === true));
}

export default async (req) => {
  const site = req.headers.get('sec-fetch-site');
  if (site && site !== 'same-origin') return fail(403, 'origin', 'This workshop only works inside the garage app.');
  if (req.method !== 'GET' && req.method !== 'POST') return fail(405, 'method', 'Use GET or POST.');
  const params = new URL(req.url).searchParams;
  if (!process.env.TRIPO_API_KEY && (req.method === 'POST' || params.has('task'))) {
    return fail(503, 'not_configured', 'Real 3D models are not switched on yet. Ask a grown-up to add the 3D key.');
  }
  try {
    return req.method === 'GET' ? await get(params) : await post(req);
  } catch (err) {
    console.error(err?.message ?? err);
    if (err instanceof ApiError) {
      if (err.code === 2010) return fail(402, 'no_credit', 'The 3D workshop is out of credit. Ask a grown-up to top it up.');
      if (err.status === 401) return fail(502, 'bad_key', 'The 3D key is not working. Ask a grown-up to check it.');
      if (err.status === 404) return fail(404, 'gone', 'That 3D build is gone. Start a new one.');
      if (err.status === 429) return fail(429, 'busy', 'The 3D workshop is busy. Try again in a minute.');
    }
    return fail(502, 'failed', 'The 3D workshop did not answer. Try again soon.');
  }
};

import { normalizeCarDetails } from '../../shared/car-schema.mjs';
import { blobToBase64 } from './images';
import type { CarDetails } from './types';

export class ScanError extends Error {
  /** False when scanning again cannot help, e.g. no AI key on the server. */
  constructor(message: string, readonly canRetry = true) {
    super(message);
  }
}

const toImage = async (blob: Blob | null) =>
  blob ? { mimeType: 'image/jpeg', data: await blobToBase64(blob) } : null;

export async function identifyCar(carPhoto: Blob | null, basePhoto: Blob | null, signal: AbortSignal): Promise<CarDetails> {
  if (!navigator.onLine) throw new ScanError('You are offline right now.');
  const body = JSON.stringify({ carPhoto: await toImage(carPhoto), basePhoto: await toImage(basePhoto) });
  let res: Response;
  try {
    res = await fetch('/.netlify/functions/identify-car', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
      signal: AbortSignal.any ? AbortSignal.any([signal, AbortSignal.timeout(60_000)]) : signal,
    });
  } catch (err) {
    if (signal.aborted) throw err;
    throw new ScanError('No answer from the scanner. Check the internet.');
  }
  const reply = await res.json().catch(() => null);
  if (!res.ok || !reply?.car) {
    const canRetry = reply?.error !== 'not_configured' && reply?.error !== 'bad_key';
    throw new ScanError(typeof reply?.message === 'string' ? reply.message : 'The scanner is taking a break.', canRetry);
  }
  return normalizeCarDetails(reply.car);
}

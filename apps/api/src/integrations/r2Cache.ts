import { createHash, createHmac } from 'node:crypto';
import { env } from '../config/env.js';
import type { AccentTarget } from '../domain/phonetics.js';

function sha256Hex(data: Buffer | string): string {
  return createHash('sha256').update(data).digest('hex');
}

function hmacSha256(key: Buffer | string, data: string): Buffer {
  return createHmac('sha256', key).update(data).digest();
}

export function isR2Configured(): boolean {
  return Boolean(
    env.CLOUDFLARE_R2_ENDPOINT.trim() &&
      env.CLOUDFLARE_R2_BUCKET.trim() &&
      env.CLOUDFLARE_R2_ACCESS_KEY_ID.trim() &&
      env.CLOUDFLARE_R2_SECRET_ACCESS_KEY.trim(),
  );
}

/**
 * Computes deterministic cache object key for static lesson/drill audio on Cloudflare R2.
 */
export function buildR2AudioObjectKey(params: {
  text: string;
  targetAccent: AccentTarget;
  voice?: string;
}): string {
  const normalized = params.text.trim().replace(/\s+/g, ' ').toLowerCase();
  const hash = sha256Hex(`${params.targetAccent}:${params.voice ?? 'default'}:${normalized}`);
  return `tts-cache/${params.targetAccent.toLowerCase()}/${hash}`;
}

function signR2Request(params: {
  method: 'GET' | 'PUT';
  objectKey: string;
  payloadHash: string;
  contentType?: string;
}): { url: string; headers: Record<string, string> } {
  const endpoint = new URL(env.CLOUDFLARE_R2_ENDPOINT);
  const path = `/${env.CLOUDFLARE_R2_BUCKET}/${params.objectKey}`;
  const url = `${endpoint.origin}${path}`;

  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const region = 'auto';
  const service = 's3';

  const headersToSign: Record<string, string> = {
    host: endpoint.host,
    'x-amz-content-sha256': params.payloadHash,
    'x-amz-date': amzDate,
  };
  if (params.contentType) {
    headersToSign['content-type'] = params.contentType;
  }

  const sortedKeys = Object.keys(headersToSign).sort();
  const canonicalHeaders = sortedKeys.map((k) => `${k}:${headersToSign[k]}\n`).join('');
  const signedHeaders = sortedKeys.join(';');

  const canonicalRequest = [
    params.method,
    path,
    '',
    canonicalHeaders,
    signedHeaders,
    params.payloadHash,
  ].join('\n');

  const scope = `${dateStamp}/${region}/${service}/aws4_request`;
  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, scope, sha256Hex(canonicalRequest)].join('\n');

  const kDate = hmacSha256(`AWS4${env.CLOUDFLARE_R2_SECRET_ACCESS_KEY}`, dateStamp);
  const kRegion = hmacSha256(kDate, region);
  const kService = hmacSha256(kRegion, service);
  const kSigning = hmacSha256(kService, 'aws4_request');
  const signature = createHmac('sha256', kSigning).update(stringToSign).digest('hex');

  return {
    url,
    headers: {
      ...headersToSign,
      Authorization: `AWS4-HMAC-SHA256 Credential=${env.CLOUDFLARE_R2_ACCESS_KEY_ID}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
    },
  };
}

/**
 * Reads cached static TTS audio from Cloudflare R2 ($0 egress). Returns null on miss or unconfigured.
 */
export async function getCachedAudioFromR2(
  objectKey: string,
): Promise<{ buffer: Buffer; mimeType: string } | null> {
  if (!isR2Configured()) return null;

  try {
    const signed = signR2Request({
      method: 'GET',
      objectKey,
      payloadHash: sha256Hex(''),
    });
    const res = await fetch(signed.url, { method: 'GET', headers: signed.headers });
    if (!res.ok) return null;
    const mimeType = res.headers.get('content-type')?.split(';')[0]?.trim() || 'audio/wav';
    return { buffer: Buffer.from(await res.arrayBuffer()), mimeType };
  } catch {
    return null;
  }
}

/**
 * Stores static TTS audio in Cloudflare R2 (10 GB free). Fails silently so TTS never breaks.
 */
export async function putCachedAudioToR2(
  objectKey: string,
  audioBuffer: Buffer,
  mimeType = 'audio/wav',
): Promise<boolean> {
  if (!isR2Configured()) return false;

  try {
    const signed = signR2Request({
      method: 'PUT',
      objectKey,
      payloadHash: sha256Hex(audioBuffer),
      contentType: mimeType,
    });
    const res = await fetch(signed.url, {
      method: 'PUT',
      headers: signed.headers,
      body: new Uint8Array(audioBuffer),
    });
    return res.ok;
  } catch {
    return false;
  }
}

import { env } from '../config/env.js';

/** One of the two ways to Azure Speech: a paid service without a key, or the free one with it. */
export interface AzureDoor {
  tts: string;
  stt: string;
  headers: Record<string, string>;
  isPaid: boolean;
}

/** The server's own identity, which only a machine inside Azure can ask for. */
const IDENTITY_URL =
  'http://169.254.169.254/metadata/identity/oauth2/token?api-version=2018-02-01&resource=https%3A%2F%2Fcognitiveservices.azure.com';
const IDENTITY_MS = 3_000;
const RENEW_BEFORE_MS = 5 * 60_000;
/** The paid service is not asked for so long after it could not be entered. */
const LOCKED_MS = 5 * 60_000;

let token: { value: string; until: number } | null = null;
let asking: Promise<string> | null = null;
let lockedUntil = 0;

async function askForToken(): Promise<string> {
  const res = await fetch(IDENTITY_URL, {
    headers: { Metadata: 'true' },
    signal: AbortSignal.timeout(IDENTITY_MS),
  });
  const { access_token: value, expires_in: seconds } = (await res.json()) as {
    access_token?: string;
    expires_in?: string;
  };
  if (!res.ok || !value) throw new Error(`Azure identity HTTP ${res.status}`);
  token = { value, until: Date.now() + Number(seconds ?? 0) * 1_000 - RENEW_BEFORE_MS };
  return value;
}

/** The pass of the server for the AI services of Azure it may use. */
export function tokenOfServer(): Promise<string> {
  if (token && Date.now() < token.until) return Promise.resolve(token.value);
  asking ??= askForToken().finally(() => {
    asking = null;
  });
  return asking;
}

const paidEndpoint = () => env.AZURE_SPEECH_ENDPOINT.trim().replace(/\/+$/, '');
const hasFreeKey = () => Boolean(env.AZURE_SPEECH_KEY.trim() && env.AZURE_SPEECH_REGION.trim());

/** Whether the limits of the free service do not matter at the moment. */
export const isAzurePaid = (now = Date.now()): boolean =>
  paidEndpoint() !== '' && now >= lockedUntil;

export const isAzureSpeechConfigured = (): boolean => paidEndpoint() !== '' || hasFreeKey();

function freeDoor(): AzureDoor | null {
  if (!hasFreeKey()) return null;
  const host = `https://${env.AZURE_SPEECH_REGION}`;
  return {
    tts: `${host}.tts.speech.microsoft.com/cognitiveservices/v1`,
    stt: `${host}.stt.speech.microsoft.com/speech/recognition/conversation/cognitiveservices/v1`,
    headers: { 'Ocp-Apim-Subscription-Key': env.AZURE_SPEECH_KEY },
    isPaid: false,
  };
}

const isShut = (status: number) => [401, 403, 429].includes(status) || status >= 500;

/**
 * Sends something to Azure Speech: to the paid service, and to the free one when that cannot be
 * entered. `inTurn` holds back what the free one takes only one by one.
 */
export async function throughAzure<T extends { status: number }>(
  send: (door: AzureDoor) => Promise<T>,
  inTurn: (send: () => Promise<T>) => Promise<T> = (now) => now(),
): Promise<T> {
  const free = freeDoor();
  if (isAzurePaid()) {
    try {
      const endpoint = paidEndpoint();
      const answer = await send({
        tts: `${endpoint}/tts/cognitiveservices/v1`,
        stt: `${endpoint}/stt/speech/recognition/conversation/cognitiveservices/v1`,
        headers: { Authorization: `Bearer ${await tokenOfServer()}` },
        isPaid: true,
      });
      if (!isShut(answer.status) || !free) return answer;
      // A moment that is too busy passes; a closed door stays closed for a while
      if (answer.status === 401 || answer.status === 403) lockedUntil = Date.now() + LOCKED_MS;
      console.warn(`[AzureDoor] pullik xizmat HTTP ${answer.status}`);
    } catch (err) {
      if (!free) throw err;
      if (!token) lockedUntil = Date.now() + LOCKED_MS;
      console.warn('[AzureDoor]', err instanceof Error ? err.message : err);
    }
  }
  if (!free) throw new Error('Azure Speech is not configured');
  return inTurn(() => send(free));
}

/** For tests. */
export function forgetAzureDoor(): void {
  token = null;
  asking = null;
  lockedUntil = 0;
}

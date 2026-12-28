import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { env } from '../src/config/env.js';
import {
  forgetAzureDoor,
  isAzurePaid,
  throughAzure,
  type AzureDoor,
} from '../src/integrations/azureDoor.js';
import { isAzureListeningUsedUp, AzureF0QuotaTracker } from '../src/integrations/azureF0.js';

const names = ['AZURE_SPEECH_KEY', 'AZURE_SPEECH_REGION', 'AZURE_SPEECH_ENDPOINT'] as const;
const before = Object.fromEntries(names.map((name) => [name, env[name]]));

describe('The way to Azure Speech', () => {
  const identity = vi.fn(async () => Response.json({ access_token: 'pass', expires_in: '86400' }));
  beforeEach(() => {
    forgetAzureDoor();
    identity.mockClear();
    vi.stubGlobal('fetch', identity);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    Object.assign(env, {
      AZURE_SPEECH_KEY: 'free-key',
      AZURE_SPEECH_REGION: 'swedencentral',
      AZURE_SPEECH_ENDPOINT: 'https://voice.example/',
    });
  });
  afterEach(() => {
    Object.assign(env, before);
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    forgetAzureDoor();
  });

  /** Goes through and tells which doors were tried. */
  const go = async (statusOf: (door: AzureDoor) => number) => {
    const doors: AzureDoor[] = [];
    const inTurn = vi.fn((send: () => Promise<{ status: number }>) => send());
    const answer = await throughAzure(async (door) => {
      doors.push(door);
      return { status: statusOf(door) };
    }, inTurn);
    return { doors, answer, inTurn };
  };

  it('is the paid service, entered with the identity of the server and without waiting', async () => {
    const { doors, inTurn } = await go(() => 200);
    await go(() => 200);
    expect(doors).toEqual([
      {
        tts: 'https://voice.example/tts/cognitiveservices/v1',
        stt: 'https://voice.example/stt/speech/recognition/conversation/cognitiveservices/v1',
        headers: { Authorization: 'Bearer pass' },
        isPaid: true,
      },
    ]);
    expect(inTurn).not.toHaveBeenCalled();
    expect(identity).toHaveBeenCalledTimes(1); // the pass is good for a day
    const tracker = new AzureF0QuotaTracker(10, 0.5);
    tracker.recordUsage(10);
    expect(isAzureListeningUsedUp(tracker)).toBe(false);
  });

  it('is the free one when the paid one is shut, and stays that for a while', async () => {
    const { doors, answer, inTurn } = await go((door) => (door.isPaid ? 403 : 200));
    expect(doors.map((door) => door.isPaid)).toEqual([true, false]);
    expect(doors[1].headers).toEqual({ 'Ocp-Apim-Subscription-Key': 'free-key' });
    expect(answer.status).toBe(200);
    expect(inTurn).toHaveBeenCalledTimes(1);
    expect(isAzurePaid()).toBe(false);
    expect((await go(() => 200)).doors.map((door) => door.isPaid)).toEqual([false]);
    expect(isAzurePaid(Date.now() + 6 * 60_000)).toBe(true);
  });

  it('is the free one outside Azure, where nobody knows the server', async () => {
    identity.mockRejectedValueOnce(new Error('no route'));
    expect((await go(() => 200)).doors.map((door) => door.isPaid)).toEqual([false]);
  });

  it('gives a mistake in the request back instead of asking twice', async () => {
    const { doors, answer } = await go(() => 400);
    expect(answer.status).toBe(400);
    expect(doors).toHaveLength(1);
  });

  it('asks the free one for one busy moment only', async () => {
    await go((door) => (door.isPaid ? 429 : 200));
    expect(isAzurePaid()).toBe(true);
  });
});

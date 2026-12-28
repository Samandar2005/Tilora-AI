import { GoogleGenAI, Modality, type LiveServerMessage } from '@google/genai';
import { env, getActiveGeminiKey } from '../config/env.js';
import type { AccentTarget } from '../domain/phonetics.js';
import { castOf, type Speaker } from '../domain/voices.js';
import type { OpenEars } from '../services/readingCall.js';
import { ProviderNotConfiguredError, withDeadline } from './zeroBudgetRouter.js';

/** What a live voice does, as it happens. Audio is 16-bit mono PCM: 16 kHz to it, 24 kHz from it. */
export interface LiveVoiceEvents {
  onAudio: (pcm: Buffer) => void;
  /** The learner spoke over the voice: what is still to be played must be thrown away. */
  onInterrupted: () => void;
  /** Pieces of what the learner and the voice say, as they are recognised. */
  onHeard: (text: string) => void;
  onSaid: (text: string) => void;
  onTurnEnd: () => void;
  /** The learner begins (`true`) or stops to speak. */
  onActivity?: (isSpeaking: boolean) => void;
  onClosed: (reason: string) => void;
}

export interface LiveVoice {
  sendAudio: (pcm: Buffer) => void;
  /** Tells the voice something that the learner does not hear. */
  sendText: (text: string) => void;
  close: () => void;
}

export type OpenLiveVoice = (
  /** An English speaker, or by the name of its voice somebody who speaks Uzbek. */
  params: { system: string } & (
    | { targetAccent: AccentTarget; speaker: Speaker }
    | {
        uzbekVoice: string;
        /** Asks the other model first: this is said because the first one went astray. */
        isSecondTry?: boolean;
      }
  ),
  events: LiveVoiceEvents,
) => Promise<LiveVoice>;

const CONNECT_MS = 10_000;
/** Learners stop to look for an English word; in one's own language a pause is shorter. */
const PAUSE_MS = { en: 1_000, uz: 700 };

/** It comes as `type`, whatever the library calls it. */
function activityOf({ voiceActivity }: LiveServerMessage): string | undefined {
  const { type, voiceActivityType } = (voiceActivity ?? {}) as {
    type?: string;
    voiceActivityType?: string;
  };
  return type ?? voiceActivityType;
}

function pass(message: LiveServerMessage, events: LiveVoiceEvents): void {
  const activity = activityOf(message);
  if (activity === 'ACTIVITY_START') events.onActivity?.(true);
  passContent(message, events);
  if (activity === 'ACTIVITY_END') events.onActivity?.(false); // after the words that go with it
}

function passContent({ serverContent: content }: LiveServerMessage, events: LiveVoiceEvents): void {
  if (!content) return;
  if (content.interrupted) events.onInterrupted();
  if (content.inputTranscription?.text) events.onHeard(content.inputTranscription.text);
  if (content.outputTranscription?.text) events.onSaid(content.outputTranscription.text);
  for (const part of content.modelTurn?.parts ?? []) {
    if (part.inlineData?.data) events.onAudio(Buffer.from(part.inlineData.data, 'base64'));
  }
  if (content.turnComplete) events.onTurnEnd();
}

/** Opens a talk by voice with Google's live model, in which either side may interrupt the other. */
export const openGeminiLive: OpenLiveVoice = async (params, events) => {
  if (!('uzbekVoice' in params)) return openWith(env.GEMINI_LIVE_MODEL, params, events);
  const models = [env.GEMINI_UZBEK_LIVE_MODEL, env.GEMINI_LIVE_MODEL];
  const [first, second] = params.isSecondTry ? models.reverse() : models;
  try {
    return await openWith(first, params, events);
  } catch (err) {
    if (err instanceof ProviderNotConfiguredError) throw err;
    // Every model has limits of its own on the same key
    console.warn('[GeminiLive]', err instanceof Error ? err.message.slice(0, 160) : err);
    return openWith(second, params, events);
  }
};

/** Only listens. The model has to answer something, and nobody hears it. */
export const openGeminiEars: OpenEars = ({ onHeard, onActivity, onClosed }) =>
  openWith(
    env.GEMINI_UZBEK_LIVE_MODEL,
    {
      system:
        'You only listen. Somebody speaks Uzbek on the phone. Whatever is said, answer with the single word "ha" and nothing else.',
      uzbekVoice: 'Aoede',
    },
    {
      onAudio: () => undefined,
      onInterrupted: () => undefined,
      onHeard,
      onSaid: () => undefined,
      onTurnEnd: () => undefined,
      onActivity,
      onClosed,
    },
  );

async function openWith(
  model: string,
  params: Parameters<OpenLiveVoice>[0],
  events: LiveVoiceEvents,
): Promise<LiveVoice> {
  const { key } = getActiveGeminiKey(env);
  if (!key) throw new ProviderNotConfiguredError('gemini-live');
  const ai = new GoogleGenAI({ apiKey: key, httpOptions: { apiVersion: 'v1beta' } });
  const isUzbek = 'uzbekVoice' in params;
  let isOpen = true;
  let isReady = false;
  let refuse: (err: Error) => void = () => undefined;
  const refused = new Promise<never>((_resolve, reject) => {
    refuse = reject;
  });
  const opening = ai.live.connect({
    model,
    config: {
      responseModalities: [Modality.AUDIO],
      systemInstruction: params.system,
      speechConfig: {
        languageCode: isUzbek ? 'uz-UZ' : params.targetAccent === 'UK' ? 'en-GB' : 'en-US',
        voiceConfig: {
          prebuiltVoiceConfig: {
            voiceName: isUzbek
              ? params.uzbekVoice
              : castOf(params.targetAccent, params.speaker).gemini,
          },
        },
      },
      inputAudioTranscription: {},
      outputAudioTranscription: {},
      realtimeInputConfig: {
        automaticActivityDetection: { silenceDurationMs: isUzbek ? PAUSE_MS.uz : PAUSE_MS.en },
      },
      contextWindowCompression: { slidingWindow: {} },
    },
    callbacks: {
      onmessage: (message) => pass(message, events),
      onerror: (err) => console.warn('[GeminiLive]', err.message || 'connection error'),
      onclose: (event) => {
        if (!isOpen) return;
        isOpen = false;
        const reason = event.reason || `code ${event.code}`;
        // Closed before it was open: the library would go on waiting for it
        if (isReady) events.onClosed(reason);
        else refuse(new Error(reason));
      },
    },
  });
  // A session that opens after nobody waits for it any more would go on costing money
  const session = await withDeadline(
    Promise.race([opening, refused]),
    CONNECT_MS,
    'gemini-live',
  ).catch((err: unknown) => {
    isOpen = false;
    void opening.then((late) => late.close()).catch(() => undefined);
    throw err;
  });
  isReady = true;
  return {
    sendAudio: (pcm) => {
      if (!isOpen) return;
      session.sendRealtimeInput({
        audio: { data: pcm.toString('base64'), mimeType: 'audio/pcm;rate=16000' },
      });
    },
    sendText: (text) => {
      if (isOpen) session.sendRealtimeInput({ text });
    },
    close: () => {
      isOpen = false;
      session.close();
    },
  };
}

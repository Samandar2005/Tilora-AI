import type {
  AccentAnalysisResult,
  AccentTarget,
  ChatTurnResponse,
  DailyQuota,
  DiagnosticSentence,
  LiveVoiceCoachResponse,
  PhonemeStat,
  PhoneticRule,
  ScenarioItem,
  UiLang,
  UserProfile,
  WaitlistResult,
} from '../types.ts';

interface TelegramWebApp {
  initData?: string;
  ready?: () => void;
  expand?: () => void;
  HapticFeedback?: {
    impactOccurred?: (style: 'light' | 'medium' | 'heavy') => void;
    notificationOccurred?: (type: 'error' | 'success' | 'warning') => void;
  };
}

declare global {
  interface Window {
    Telegram?: { WebApp?: TelegramWebApp };
  }
}

const API_BASE = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/$/, '') ?? '';

export class ApiError extends Error {
  public readonly status: number;
  public readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function getTelegramWebApp(): TelegramWebApp | undefined {
  return typeof window !== 'undefined' ? window.Telegram?.WebApp : undefined;
}

export function triggerHaptic(type: 'success' | 'warning' | 'light' = 'light'): void {
  const tg = getTelegramWebApp();
  if (!tg?.HapticFeedback) return;
  if (type === 'light') {
    tg.HapticFeedback.impactOccurred?.('light');
  } else {
    tg.HapticFeedback.notificationOccurred?.(type);
  }
}

async function apiRequest<T>(
  path: string,
  options: RequestInit = {},
  token?: string | null,
): Promise<T> {
  const headers = new Headers(options.headers);
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (!(options.body instanceof FormData) && options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
  });

  if (!res.ok) {
    let errBody: { error?: string; message?: string } = {};
    try {
      errBody = (await res.json()) as { error?: string; message?: string };
    } catch {
      // Non-JSON response
    }
    throw new ApiError(
      res.status,
      errBody.error ?? 'HTTP_ERROR',
      errBody.message ?? `Request failed (${res.status})`,
    );
  }

  return (await res.json()) as T;
}

export function readDevTierPreference(): boolean {
  if (typeof window === 'undefined') return true;
  const params = new URLSearchParams(window.location.search);
  const tier = params.get('tier')?.toLowerCase();
  const pro = params.get('pro')?.toLowerCase();
  if (tier === 'free' || pro === '0' || pro === 'false') return false;
  return true;
}

export async function authenticateDevAccount(
  preferredLang: UiLang,
  isPro: boolean,
): Promise<{
  token: string;
  user: UserProfile;
  quota: DailyQuota;
  mode: 'dev_preview';
}> {
  const demoUserNumber = isPro ? 7777 : 1001;
  const devRes = await apiRequest<{ token: string; user: UserProfile; quota: DailyQuota }>(
    '/api/v1/auth/dev',
    {
      method: 'POST',
      body: JSON.stringify({ uiLang: preferredLang, demoUserNumber, isPro }),
    },
  );
  return { ...devRes, mode: 'dev_preview' };
}

export async function authenticateSession(preferredLang: UiLang): Promise<{
  token: string;
  user: UserProfile;
  quota: DailyQuota;
  mode: 'telegram' | 'dev_preview';
}> {
  const tg = getTelegramWebApp();
  tg?.ready?.();
  tg?.expand?.();

  if (tg?.initData && tg.initData.length > 10) {
    const res = await apiRequest<{ token: string; user: UserProfile; quota: DailyQuota }>(
      '/api/v1/auth/telegram',
      {
        method: 'POST',
        body: JSON.stringify({ initData: tg.initData }),
      },
    );
    return { ...res, mode: 'telegram' };
  }

  return authenticateDevAccount(preferredLang, readDevTierPreference());
}

export async function fetchPhoneticsAndRules(token?: string | null): Promise<{
  rules: PhoneticRule[];
  diagnosticSentences: DiagnosticSentence[];
  stats: PhonemeStat[];
}> {
  return apiRequest('/api/v1/phonetics/rules', { method: 'GET' }, token);
}

export async function fetchScenarios(token?: string | null): Promise<ScenarioItem[]> {
  const data = await apiRequest<{ scenarios: ScenarioItem[] }>(
    '/api/v1/scenarios',
    { method: 'GET' },
    token,
  );
  return data.scenarios;
}

export async function analyzeAccentAudio(params: {
  token: string;
  audioBlob: Blob;
  expectedText: string;
  targetAccent: AccentTarget;
  uiLang: UiLang;
}): Promise<{ result: AccentAnalysisResult; quota: DailyQuota }> {
  const form = new FormData();
  form.append('audio', params.audioBlob, 'xray.wav');
  form.append('expectedText', params.expectedText);
  form.append('targetAccent', params.targetAccent);
  form.append('uiLang', params.uiLang);

  return apiRequest('/api/v1/accent/analyze', { method: 'POST', body: form }, params.token);
}

export async function sendRoleplayTurn(params: {
  token: string;
  scenarioSlug: string;
  userUtterance: string;
  activeSpeechSec: number;
  targetAccent: AccentTarget;
  uiLang: UiLang;
}): Promise<ChatTurnResponse> {
  return apiRequest(
    '/api/v1/chat/turn',
    {
      method: 'POST',
      body: JSON.stringify({
        scenarioSlug: params.scenarioSlug,
        userUtterance: params.userUtterance,
        activeSpeechSec: params.activeSpeechSec,
        targetAccent: params.targetAccent,
        uiLang: params.uiLang,
      }),
    },
    params.token,
  );
}

export async function sendRoleplayVoiceTurn(params: {
  token: string;
  scenarioSlug: string;
  audioBlob: Blob;
  activeSpeechSec: number;
  targetAccent: AccentTarget;
  uiLang: UiLang;
}): Promise<ChatTurnResponse & { transcript: string; sttProvider: string }> {
  const form = new FormData();
  form.append('audio', params.audioBlob, 'roleplay.wav');
  form.append('scenarioSlug', params.scenarioSlug);
  form.append('activeSpeechSec', String(params.activeSpeechSec));
  form.append('targetAccent', params.targetAccent);
  form.append('uiLang', params.uiLang);

  return apiRequest('/api/v1/chat/voice-turn', { method: 'POST', body: form }, params.token);
}

export async function sendLiveVoiceCoachTurn(params: {
  token: string;
  audioBlob: Blob;
  expectedText?: string;
  conversationContext?: string;
  repairTarget?: string;
  history?: Array<{ role: 'user' | 'ai'; text: string }>;
  activeSpeechSec: number;
  targetAccent: AccentTarget;
  uiLang: UiLang;
  optInDataset: boolean;
  skipTts?: boolean;
}): Promise<LiveVoiceCoachResponse> {
  const form = new FormData();
  form.append('audio', params.audioBlob, 'coach.wav');
  if (params.expectedText) form.append('expectedText', params.expectedText);
  if (params.conversationContext) form.append('conversationContext', params.conversationContext);
  if (params.repairTarget) form.append('repairTarget', params.repairTarget);
  if (params.history && params.history.length > 0) {
    form.append('historyJson', JSON.stringify(params.history.slice(-6)));
  }
  form.append('activeSpeechSec', String(params.activeSpeechSec));
  form.append('targetAccent', params.targetAccent);
  form.append('uiLang', params.uiLang);
  form.append('optInDataset', String(params.optInDataset));
  if (params.skipTts) form.append('skipTts', 'true');

  return apiRequest('/api/v1/coach/live-voice-turn', { method: 'POST', body: form }, params.token);
}

export async function synthesizeUzbekCoachSpeech(params: {
  token: string;
  text: string;
  uiLang: UiLang;
}): Promise<{ audioBase64: string; mimeType: string; provider: string }> {
  return apiRequest(
    '/api/v1/coach/speak-uz',
    {
      method: 'POST',
      body: JSON.stringify({ text: params.text, uiLang: params.uiLang }),
    },
    params.token,
  );
}

export async function synthesizeSpeechBlob(params: {
  token: string;
  text: string;
  targetAccent: AccentTarget;
}): Promise<Blob> {
  const res = await fetch(`${API_BASE}/api/v1/tts/speak`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${params.token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      text: params.text,
      targetAccent: params.targetAccent,
      cacheStatic: true,
    }),
  });
  if (!res.ok) {
    throw new ApiError(res.status, 'TTS_ERROR', 'Audio yaratib bo‘lmadi');
  }
  return res.blob();
}

export async function joinProWaitlist(params: {
  token: string;
  desiredPlan: 'UZ_WEEKLY' | 'UZ_MONTHLY' | 'UZ_3M' | 'UZ_YEARLY';
  note?: string;
}): Promise<WaitlistResult> {
  return apiRequest(
    '/api/v1/waitlist',
    {
      method: 'POST',
      body: JSON.stringify({
        desiredPlan: params.desiredPlan,
        note: params.note,
      }),
    },
    params.token,
  );
}

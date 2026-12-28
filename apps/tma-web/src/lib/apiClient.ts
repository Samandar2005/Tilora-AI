import { ClipUpload, type SentClip, type SpokenClip } from './clipUpload.ts';
import type {
  AccentAnalyzeResponse,
  AccentTarget,
  ChatThreadDetail,
  ChatThreadSummary,
  ChatTurnItem,
  ChatTurnResponse,
  ChosenVoices,
  CourseProgress,
  CourseStep,
  CourseTry,
  DailyQuota,
  DailyVocabPayload,
  DayPlan,
  DiagnosticSentence,
  ExamAttempt,
  ExamKind,
  ExamSummary,
  Explanation,
  GivenHomework,
  GroupDetail,
  HomeworkAnswer,
  HomeworkItem,
  HomeworkTaskInput,
  HomeworkTry,
  HowToSay,
  LearnerMemoryProfile,
  LearningGroup,
  MateFact,
  MateHome,
  MateLine,
  MateRecap,
  MateSetting,
  MateTone,
  MistakeFix,
  MistakeNotebook,
  Partner,
  PhonemeStat,
  PhoneticRule,
  ScenarioItem,
  SentenceTry,
  SimplerLine,
  SoundCourseContent,
  Speaker,
  TalkEvent,
  TalkOpening,
  TalkSummary,
  TeachingGroup,
  UiLang,
  UserProfile,
  UserProgressSnapshot,
  UserVocabWord,
  VocabReviewGrade,
  VocabReviewMeta,
  VoiceChoice,
  WaitlistResult,
  WeekReport,
} from '../types.ts';

interface TelegramWebApp {
  initData?: string;
  colorScheme?: 'light' | 'dark';
  ready?: () => void;
  expand?: () => void;
  setHeaderColor?: (color: string) => void;
  disableVerticalSwipes?: () => void;
  close?: () => void;
  HapticFeedback?: {
    impactOccurred?: (style: 'light' | 'medium' | 'heavy') => void;
    notificationOccurred?: (type: 'error' | 'success' | 'warning') => void;
  };
  isVersionAtLeast?: (version: string) => boolean;
  requestWriteAccess?: (done: (allowed: boolean) => void) => void;
}

declare global {
  interface Window {
    Telegram?: { WebApp?: TelegramWebApp };
    /** The first `/account/me`, sent by index.html before this file has arrived. */
    earlyAccount?: Promise<Response>;
  }
}

const API_BASE =
  (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/$/, '') ?? '';
/** Where live talks are held. */
export const liveAddress = (): string =>
  `${new URL(API_BASE || '/', window.location.href).origin.replace(/^http/, 'ws')}/api/v1/live`;
const SAVED_TOKEN_KEY = 'tilora_auth_token_v1';

export function saveAuthToken(token: string | null): void {
  if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') return;
  if (!token) {
    window.localStorage.removeItem(SAVED_TOKEN_KEY);
    return;
  }
  window.localStorage.setItem(SAVED_TOKEN_KEY, token);
}

export function readSavedAuthToken(): string | null {
  if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') return null;
  return window.localStorage.getItem(SAVED_TOKEN_KEY);
}

export function readSavedThreadId(userId: string): string | null {
  if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') return null;
  return window.localStorage.getItem(`tilora_active_thread_${userId}`);
}

export function saveActiveThreadId(userId: string, threadId: string | null): void {
  if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') return;
  const key = `tilora_active_thread_${userId}`;
  if (!threadId) {
    window.localStorage.removeItem(key);
    return;
  }
  window.localStorage.setItem(key, threadId);
}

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

/** Asks Telegram whether the bot may write to the learner; somebody may have never opened its chat. */
export function askToWrite(): Promise<boolean> {
  const telegram = getTelegramWebApp();
  const ask = telegram?.isVersionAtLeast?.('6.9') && telegram.requestWriteAccess;
  return ask ? new Promise((resolve) => ask(resolve)) : Promise.resolve(true);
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

let sessionEndedListener: (() => void) | null = null;

/** Calls `listener` once when the API stops accepting the saved session (e.g. changed password). */
export function onSessionEnded(listener: () => void): () => void {
  sessionEndedListener = listener;
  return () => {
    if (sessionEndedListener === listener) sessionEndedListener = null;
  };
}

/** Sends a request and turns a refusal into an `ApiError`. */
async function send(
  path: string,
  options: RequestInit = {},
  token?: string | null,
  /** An answer that is already on its way; used instead of sending the request. */
  early?: Promise<Response>,
): Promise<Response> {
  const headers = new Headers(options.headers);
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (!(options.body instanceof FormData) && options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const request = () => fetch(`${API_BASE}${path}`, { ...options, headers });
  const res = early ? await early.catch(request) : await request();
  if (res.ok) return res;

  let errBody: { error?: string; message?: string } = {};
  try {
    errBody = (await res.json()) as { error?: string; message?: string };
  } catch {
    // Non-JSON response
  }
  // Several requests may fail together; only the first still finds the token saved
  if (res.status === 401 && token && token === readSavedAuthToken()) {
    saveAuthToken(null);
    sessionEndedListener?.();
  }
  throw new ApiError(
    res.status,
    errBody.error ?? 'HTTP_ERROR',
    errBody.message ?? `Request failed (${res.status})`,
  );
}

async function apiRequest<T>(
  path: string,
  options: RequestInit = {},
  token?: string | null,
  early?: Promise<Response>,
): Promise<T> {
  return (await (await send(path, options, token, early)).json()) as T;
}

export function readDevTierPreference(): boolean {
  if (typeof window === 'undefined') return true;
  const params = new URLSearchParams(window.location.search);
  const tier = params.get('tier')?.toLowerCase();
  const pro = params.get('pro')?.toLowerCase();
  if (tier === 'free' || pro === '0' || pro === 'false') return false;
  return true;
}

export async function fetchCurrentAccount(token: string): Promise<{
  user: UserProfile;
  quota: DailyQuota;
  phonemeStats: PhonemeStat[];
  threadsCount: number;
}> {
  const early = window.earlyAccount;
  window.earlyAccount = undefined; // good for one answer
  return apiRequest('/api/v1/account/me', { method: 'GET' }, token, early);
}

export async function registerAccount(payload: {
  username: string;
  email?: string;
  displayName: string;
  password: string;
  uiLang: UiLang;
  enablePro?: boolean;
}): Promise<{ token: string; user: UserProfile; quota: DailyQuota }> {
  const res = await apiRequest<{ token: string; user: UserProfile; quota: DailyQuota }>(
    '/api/v1/auth/register',
    { method: 'POST', body: JSON.stringify(payload) },
  );
  saveAuthToken(res.token);
  return res;
}

export async function loginAccount(
  identifier: string,
  password: string,
): Promise<{ token: string; user: UserProfile; quota: DailyQuota }> {
  const res = await apiRequest<{ token: string; user: UserProfile; quota: DailyQuota }>(
    '/api/v1/auth/login',
    { method: 'POST', body: JSON.stringify({ identifier, password }) },
  );
  saveAuthToken(res.token);
  return res;
}

export interface SessionResponse {
  token: string;
  user: UserProfile;
  quota: DailyQuota;
}

/** What is begun here and agreed to in the bot; see `TelegramDoor`. */
export interface TelegramDoorOffer {
  url: string;
  number: number;
  secret: string;
}

/** Begins a sign-in with Telegram, or gives the signed-in account its Telegram. */
export const openTelegramDoor = (token?: string): Promise<TelegramDoorOffer> =>
  apiRequest<TelegramDoorOffer>(
    token ? '/api/v1/account/telegram/door' : '/api/v1/auth/telegram/door',
    { method: 'POST', body: '{}' },
    token,
  );

/** The session behind the door once somebody has agreed in Telegram, and `null` until then. */
export async function lookAtDoor(secret: string): Promise<SessionResponse | null> {
  const res = await apiRequest<{ status: 'waiting' } | ({ status: 'open' } & SessionResponse)>(
    '/api/v1/auth/telegram/door/wait',
    { method: 'POST', body: JSON.stringify({ secret }) },
  );
  if (res.status !== 'open') return null;
  saveAuthToken(res.token);
  return { token: res.token, user: res.user, quota: res.quota };
}

/** Asks for a reset letter. Succeeds whether or not the address belongs to an account. */
export async function requestPasswordReset(email: string): Promise<void> {
  await apiRequest('/api/v1/auth/password/forgot', {
    method: 'POST',
    body: JSON.stringify({ email }),
  });
}

export async function resetPassword(
  resetToken: string,
  password: string,
): Promise<SessionResponse> {
  const res = await apiRequest<SessionResponse>('/api/v1/auth/password/reset', {
    method: 'POST',
    body: JSON.stringify({ token: resetToken, password }),
  });
  saveAuthToken(res.token);
  return res;
}

/** Ends every other session; the returned one continues on this device. */
export async function changePassword(
  token: string,
  currentPassword: string,
  newPassword: string,
): Promise<SessionResponse> {
  const res = await apiRequest<SessionResponse>(
    '/api/v1/account/password',
    { method: 'POST', body: JSON.stringify({ currentPassword, newPassword }) },
    token,
  );
  saveAuthToken(res.token);
  return res;
}

export async function changeEmail(
  token: string,
  email: string,
  password: string,
): Promise<{ user: UserProfile; quota: DailyQuota }> {
  return apiRequest(
    '/api/v1/account/email',
    { method: 'POST', body: JSON.stringify({ email, password }) },
    token,
  );
}

export async function deleteAccount(token: string, password?: string): Promise<void> {
  await apiRequest(
    '/api/v1/account',
    { method: 'DELETE', body: JSON.stringify({ password }) },
    token,
  );
}

export async function updateAccountProfile(
  token: string,
  patch: {
    displayName?: string;
    avatarUrl?: string | null;
    uiLang?: UiLang;
    targetAccent?: AccentTarget;
    learningGoal?: string;
    examDate?: string | null;
    reminderHour?: number | null;
    voices?: ChosenVoices;
  },
): Promise<{ user: UserProfile; quota: DailyQuota }> {
  return apiRequest(
    '/api/v1/account/profile',
    { method: 'PATCH', body: JSON.stringify(patch) },
    token,
  );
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
  saveAuthToken(devRes.token);
  return { ...devRes, mode: 'dev_preview' };
}

/**
 * Restores the visitor's own session (Telegram `initData`, then a saved token).
 * Returns `null` when they still have to sign in: a visitor must never be put into a shared account.
 * Only the local Vite dev server may fall back to the API's development-only preview user.
 */
export async function authenticateSession(
  preferredLang: UiLang,
  allowDevPreview: boolean = import.meta.env.DEV,
): Promise<{
  token: string;
  user: UserProfile;
  quota: DailyQuota;
  mode: 'telegram' | 'dev_preview' | 'local';
} | null> {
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
    saveAuthToken(res.token);
    return { ...res, mode: 'telegram' };
  }

  const savedToken = readSavedAuthToken();
  if (savedToken) {
    try {
      const me = await fetchCurrentAccount(savedToken);
      return {
        token: savedToken,
        user: me.user,
        quota: me.quota,
        mode: me.user.username || !allowDevPreview ? 'local' : 'dev_preview',
      };
    } catch (err) {
      // Only a rejected token ends the session; an outage must not sign the user out.
      if (!(err instanceof ApiError) || err.status !== 401) throw err;
      saveAuthToken(null);
    }
  }

  if (!allowDevPreview) return null;
  return authenticateDevAccount(preferredLang, readDevTierPreference());
}

export async function fetchPhoneticsAndRules(token?: string | null): Promise<{
  rules: PhoneticRule[];
  diagnosticSentences: DiagnosticSentence[];
  stats: PhonemeStat[];
  courses: Array<{ ruleId: number; passed: CourseStep[] }>;
}> {
  return apiRequest('/api/v1/phonetics/rules', { method: 'GET' }, token);
}

export async function fetchScenarios(
  token?: string | null,
): Promise<{ scenarios: ScenarioItem[]; own: ScenarioItem[] }> {
  return apiRequest('/api/v1/scenarios', { method: 'GET' }, token);
}

/** Makes a role-play out of a conversation the learner is going to have. */
export async function createScene(token: string, request: string): Promise<ScenarioItem> {
  const { scene } = await apiRequest<{ scene: ScenarioItem }>(
    '/api/v1/scenes',
    { method: 'POST', body: JSON.stringify({ request }) },
    token,
  );
  return scene;
}

/** Deletes a scene the learner made, and its conversation. */
export async function deleteScene(token: string, slug: string): Promise<void> {
  const id = encodeURIComponent(slug.replace(/^own:/, ''));
  await apiRequest(`/api/v1/scenes/${id}`, { method: 'DELETE' }, token);
}

export async function analyzeAccentAudio(params: {
  token: string;
  audioBlob: Blob;
  expectedText: string;
  targetAccent: AccentTarget;
  uiLang: UiLang;
}): Promise<AccentAnalyzeResponse> {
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
  history: Array<{ role: 'user' | 'ai'; text: string }>;
  goalsDone: string[];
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
        history: params.history,
        goalsDone: params.goalsDone,
        userUtterance: params.userUtterance,
        activeSpeechSec: params.activeSpeechSec,
        targetAccent: params.targetAccent,
        uiLang: params.uiLang,
      }),
    },
    params.token,
  );
}

/**
 * The way of a clip to the server while it is being spoken. With `inUzbek` the server begins to write
 * it down in a pause already.
 */
export const newClipUpload = (token: string, inUzbek = false): ClipUpload =>
  new ClipUpload(async (id, index, sound, isPause) => {
    await send(
      '/api/v1/clips',
      {
        method: 'POST',
        body: sound,
        headers: {
          'Content-Type': 'application/octet-stream',
          'X-Clip-Id': id,
          'X-Clip-Piece': String(index),
          ...(inUzbek && isPause ? { 'X-Clip-Pause': 'uz' } : {}),
        },
      },
      token,
    );
  });

/**
 * Sends a request about a clip. A clip that was sent while it was spoken is only named; if the
 * server does not have all of it after all, the sound itself follows.
 */
async function sendWithClip(
  path: string,
  { blob, sent }: SpokenClip,
  fields: Record<string, string | undefined>,
  token: string,
): Promise<Response> {
  const post = (sound: SentClip | Blob) => {
    const form = new FormData();
    if (sound instanceof Blob) form.append('audio', sound, 'clip.wav');
    else {
      form.append('clipId', sound.id);
      form.append('clipPieces', String(sound.pieces));
    }
    for (const [name, value] of Object.entries(fields)) if (value) form.append(name, value);
    return send(path, { method: 'POST', body: form }, token);
  };
  const there = await sent;
  if (!there) return post(blob);
  return post(there).catch((err: unknown) => {
    if (err instanceof ApiError && err.code === 'CLIP_INCOMPLETE') return post(blob);
    throw err;
  });
}

export async function sendRoleplayVoiceTurn(params: {
  token: string;
  scenarioSlug: string;
  history: Array<{ role: 'user' | 'ai'; text: string }>;
  goalsDone: string[];
  clip: SpokenClip;
  activeSpeechSec: number;
  targetAccent: AccentTarget;
  uiLang: UiLang;
}): Promise<ChatTurnResponse & { transcript: string; sttProvider: string }> {
  const res = await sendWithClip(
    '/api/v1/chat/voice-turn',
    params.clip,
    {
      scenarioSlug: params.scenarioSlug,
      historyJson: JSON.stringify(params.history),
      goalsDone: params.goalsDone.join(','),
      activeSpeechSec: String(params.activeSpeechSec),
      targetAccent: params.targetAccent,
      uiLang: params.uiLang,
    },
    params.token,
  );
  return (await res.json()) as ChatTurnResponse & { transcript: string; sttProvider: string };
}

export async function fetchChatThreads(
  token: string,
  kind?: 'live_coach' | 'roleplay',
): Promise<ChatThreadSummary[]> {
  const q = kind ? `?kind=${kind}` : '';
  const data = await apiRequest<{ threads: ChatThreadSummary[] }>(
    `/api/v1/coach/conversations${q}`,
    { method: 'GET' },
    token,
  );
  return data.threads;
}

/** `whenRated` waits until the voice of a call that has just ended has been listened to. */
export async function fetchChatThreadDetail(
  token: string,
  threadId: string,
  whenRated = false,
): Promise<ChatThreadDetail> {
  const data = await apiRequest<{ thread: ChatThreadDetail }>(
    `/api/v1/coach/conversations/${encodeURIComponent(threadId)}${whenRated ? '?rated=1' : ''}`,
    { method: 'GET' },
    token,
  );
  return data.thread;
}

/** Puts what was measured of the voice into the turns that are on the screen. */
export function withRatings(turns: ChatTurnItem[], rated: ChatTurnItem[]): ChatTurnItem[] {
  return turns.map((turn) => {
    const found = rated.find((item) => item.id === turn.id);
    if (!found || found.intelligibilityPct === null) return turn;
    const { intelligibilityPct, words, pinpointFixes } = found;
    return { ...turn, intelligibilityPct, words, pinpointFixes };
  });
}

export async function saveChatThread(
  token: string,
  payload: {
    id?: string;
    kind: 'live_coach' | 'roleplay';
    title: string;
    contextPreset: string;
    customContext: string;
    targetAccent: AccentTarget;
    pendingRepair?: string;
    upgradesCount?: number;
    repairsFixedCount?: number;
    avgIntelligibility?: number;
    latestCefr?: string;
    turnsJson: ChatTurnItem[];
    historyJson: Array<{ role: 'user' | 'ai'; text: string }>;
  },
): Promise<ChatThreadDetail> {
  const data = await apiRequest<{ thread: ChatThreadDetail }>(
    '/api/v1/coach/conversations',
    { method: 'POST', body: JSON.stringify(payload) },
    token,
  );
  return data.thread;
}

export async function deleteChatThread(token: string, threadId: string): Promise<void> {
  await apiRequest<{ deleted: boolean }>(
    `/api/v1/coach/conversations/${encodeURIComponent(threadId)}`,
    { method: 'DELETE' },
    token,
  );
}

/** Splits what has arrived into whole lines; the last piece may still be growing. */
export async function readLines(res: Response, onLine: (line: string) => void): Promise<void> {
  const reader = res.body?.getReader();
  if (!reader) {
    for (const line of (await res.text()).split('\n')) if (line.trim()) onLine(line);
    return;
  }
  const decoder = new TextDecoder();
  let rest = '';
  for (;;) {
    const { done, value } = await reader.read();
    rest += done ? decoder.decode() : decoder.decode(value, { stream: true });
    const lines = rest.split('\n');
    rest = done ? '' : (lines.pop() ?? '');
    for (const line of lines) if (line.trim()) onLine(line);
    if (done) return;
  }
}

/**
 * Sends one message of a talk. The answer comes in pieces, see `TalkEvent`: the partner's words
 * arrive long before the corrections. Resolves when the last piece is here.
 */
export async function sendTalkTurn(
  params: {
    token: string;
    clip?: SpokenClip;
    textInput?: string;
    threadId?: string;
    /** Who a new talk is with. */
    partner?: string;
    expectedText?: string;
    conversationContext?: string;
    repairTarget?: string;
    history: Array<{ role: 'user' | 'ai'; text: string }>;
    activeSpeechSec: number;
    targetAccent: AccentTarget;
    uiLang: UiLang;
    optInDataset: boolean;
  },
  onEvent: (event: TalkEvent) => void,
): Promise<void> {
  const fields = {
    threadId: params.threadId,
    partner: params.partner,
    expectedText: params.expectedText,
    conversationContext: params.conversationContext,
    repairTarget: params.repairTarget,
    historyJson: params.history.length > 0 ? JSON.stringify(params.history) : undefined,
    activeSpeechSec: String(params.activeSpeechSec),
    targetAccent: params.targetAccent,
    uiLang: params.uiLang,
    optInDataset: String(params.optInDataset),
  };
  const path = '/api/v1/coach/turn';
  let res: Response;
  if (params.clip) res = await sendWithClip(path, params.clip, fields, params.token);
  else {
    const form = new FormData();
    form.append('textInput', params.textInput?.trim() ?? '');
    for (const [name, value] of Object.entries(fields)) if (value) form.append(name, value);
    res = await send(path, { method: 'POST', body: form }, params.token);
  }
  await readLines(res, (line) => {
    const event = JSON.parse(line) as TalkEvent;
    if (event.type === 'error') throw new ApiError(event.status, event.error, event.message);
    onEvent(event);
  });
}

/** Answers that stay the same for a session, by what was asked. */
const settled = new Map<string, Promise<unknown>>();
function askOnce<T>(path: string, token: string): Promise<T> {
  const key = `${token} ${path}`;
  const known = settled.get(key) as Promise<T> | undefined;
  if (known) return known;
  const answer = apiRequest<T>(path, { method: 'GET' }, token);
  settled.set(key, answer);
  answer.catch(() => settled.delete(key));
  return answer;
}

/** The people to talk to. */
export const fetchPartners = (token: string): Promise<Partner[]> =>
  askOnce<{ partners: Partner[] }>('/api/v1/partners', token).then((data) => data.partners);

/** The voices to choose from. */
export const fetchVoices = (token: string, accent: AccentTarget): Promise<VoiceChoice[]> =>
  askOnce<{ voices: VoiceChoice[] }>(`/api/v1/voices?accent=${accent}`, token).then(
    (data) => data.voices,
  );

/** Lets the partner begin a new talk. */
export async function openTalk(params: {
  token: string;
  partner?: string;
  conversationContext: string;
  targetAccent: AccentTarget;
  uiLang: UiLang;
}): Promise<TalkOpening> {
  const { token, ...body } = params;
  return apiRequest('/api/v1/coach/open', { method: 'POST', body: JSON.stringify(body) }, token);
}

/** Asks in the learner's own language how to say something in English. */
export async function askHowToSay(params: {
  token: string;
  clip?: SpokenClip;
  text?: string;
  threadId?: string;
  targetAccent: AccentTarget;
  uiLang: UiLang;
}): Promise<HowToSay> {
  const { token, clip, ...body } = params;
  const path = '/api/v1/coach/how-to-say';
  if (!clip) return apiRequest(path, { method: 'POST', body: JSON.stringify(body) }, token);
  return (await sendWithClip(path, clip, body, token)).json();
}

/** A try to put the mistake of a turn right, aloud or in writing, or the wish to see the answer. */
export async function fixMistake(params: {
  token: string;
  clip?: SpokenClip;
  text?: string;
  giveUp?: boolean;
  threadId: string;
  turnId: string;
  uiLang: UiLang;
}): Promise<MistakeFix & { heard: string; hint: string }> {
  const { token, clip, giveUp, ...body } = params;
  const path = '/api/v1/coach/fix';
  if (clip) return (await sendWithClip(path, clip, body, token)).json();
  return apiRequest(path, { method: 'POST', body: JSON.stringify({ ...body, giveUp }) }, token);
}

/** The partner's line in easier words. */
export async function saySimpler(params: {
  token: string;
  threadId: string;
  turnId: string;
  targetAccent: AccentTarget;
  uiLang: UiLang;
}): Promise<SimplerLine> {
  const { token, ...body } = params;
  return apiRequest('/api/v1/coach/simpler', { method: 'POST', body: JSON.stringify(body) }, token);
}

export async function explainCorrection(
  token: string,
  body: { said: string; better: string; question: string },
): Promise<Explanation> {
  return apiRequest('/api/v1/coach/explain', { method: 'POST', body: JSON.stringify(body) }, token);
}

export async function fetchTalkSummary(token: string, threadId: string): Promise<TalkSummary> {
  const data = await apiRequest<{ summary: TalkSummary }>(
    `/api/v1/coach/conversations/${encodeURIComponent(threadId)}/summary`,
    { method: 'POST', body: JSON.stringify({}) },
    token,
  );
  return data.summary;
}

/** Adds a word or phrase to the learner's own. Its meaning is looked up unless it is known. */
export async function keepPhrase(
  token: string,
  body: { text: string; meaning?: string; context?: string },
): Promise<{ word: UserVocabWord; added: boolean }> {
  return apiRequest('/api/v1/vocab/words', { method: 'POST', body: JSON.stringify(body) }, token);
}

/** Checks a sentence made with a word of one's own. */
export async function checkWordSentence(
  token: string,
  wordId: string,
  input: { text: string } | { audio: Blob },
): Promise<SentenceTry> {
  const path = `/api/v1/vocab/words/${encodeURIComponent(wordId)}/sentence`;
  let body: FormData | string;
  if ('audio' in input) {
    body = new FormData();
    body.append('audio', input.audio, 'sentence.wav');
  } else body = JSON.stringify(input);
  return apiRequest(path, { method: 'POST', body }, token);
}

export async function fetchSoundCourse(
  token: string,
  ruleId: number,
): Promise<{ course: SoundCourseContent; progress: CourseProgress }> {
  return apiRequest(`/api/v1/sounds/${ruleId}/course`, { method: 'GET' }, token);
}

/** Saves the result of a step that the app marks itself. */
export async function saveCourseStep(
  token: string,
  ruleId: number,
  step: 'listen' | 'tell',
  score: number,
): Promise<CourseProgress> {
  const { progress } = await apiRequest<{ progress: CourseProgress }>(
    `/api/v1/sounds/${ruleId}/steps`,
    { method: 'POST', body: JSON.stringify({ step, score }) },
    token,
  );
  return progress;
}

export async function sayInCourse(
  token: string,
  ruleId: number,
  input: { step: 'word' | 'sentence' | 'talk'; items: number[]; audio: Blob },
): Promise<CourseTry> {
  const form = new FormData();
  form.append('step', input.step);
  form.append('items', input.items.join(','));
  form.append('audio', input.audio, 'sound.wav');
  return apiRequest(`/api/v1/sounds/${ruleId}/say`, { method: 'POST', body: form }, token);
}

export async function synthesizeUzbekCoachSpeech(params: {
  token: string;
  text: string;
  uiLang: UiLang;
  /** Who of the companions says it, and how. */
  person?: string;
  tone?: MateTone;
}): Promise<{ audioBase64: string; mimeType: string; provider: string }> {
  return apiRequest(
    '/api/v1/coach/speak-uz',
    {
      method: 'POST',
      body: JSON.stringify({
        text: params.text,
        uiLang: params.uiLang,
        person: params.person,
        tone: params.tone,
        isNatural: Boolean(params.person),
      }),
    },
    params.token,
  );
}

// --- The companion: talks in Uzbek ---

export const fetchMate = (token: string, uiLang: UiLang): Promise<MateHome> =>
  apiRequest(`/api/v1/mate?all=1&uiLang=${uiLang}`, { method: 'GET' }, token);

interface MateAnswer {
  /** Empty when the talk is private: nothing of it is kept. */
  threadId: string;
  reply: string;
  tone: MateTone;
  ideas: string[];
  quota: DailyQuota;
}

/** On the site no subject is closed. */
const OPEN = { isOpen: true };

export const openMate = (
  token: string,
  body: MateSetting & { isPrivate: boolean; uiLang: UiLang },
): Promise<MateAnswer> =>
  apiRequest(
    '/api/v1/mate/open',
    { method: 'POST', body: JSON.stringify({ ...body, ...OPEN }) },
    token,
  );

export async function sendMateTurn(
  token: string,
  params: MateSetting & {
    threadId: string;
    isPrivate: boolean;
    uiLang: UiLang;
    /** Sent only with a private talk, which the server does not know. */
    history: MateLine[];
    clip?: SpokenClip;
    text?: string;
  },
): Promise<MateAnswer & { heard: string; learned: MateFact[] }> {
  const { clip, isPrivate, history, ...body } = params;
  const path = '/api/v1/mate/turn';
  const past = isPrivate ? history.slice(-40) : [];
  if (clip) {
    const fields = {
      ...body,
      isOpen: 'true',
      isPrivate: isPrivate ? 'true' : undefined,
      history: past.length > 0 ? JSON.stringify(past) : undefined,
    };
    return (await sendWithClip(path, clip, fields, token)).json();
  }
  return apiRequest(
    path,
    { method: 'POST', body: JSON.stringify({ ...body, ...OPEN, isPrivate, history: past }) },
    token,
  );
}

export const fetchMateThread = (
  token: string,
  id: string,
): Promise<{ thread: MateSetting & { id: string; title: string; lines: MateLine[] } }> =>
  apiRequest(`/api/v1/mate/threads/${id}`, { method: 'GET' }, token);

export async function deleteMateThread(token: string, id: string): Promise<void> {
  await apiRequest(`/api/v1/mate/threads/${id}`, { method: 'DELETE' }, token);
}

export const recapMate = (
  token: string,
  id: string,
  uiLang: UiLang,
): Promise<{ recap: MateRecap }> =>
  apiRequest(
    `/api/v1/mate/threads/${id}/recap`,
    { method: 'POST', body: JSON.stringify({ uiLang }) },
    token,
  );

/** A line of a companion while it is being spoken: 16-bit samples at 24 kHz. */
export const sayAsTalking = (
  token: string,
  line: { text: string; person: string; tone?: MateTone },
  signal: AbortSignal,
): Promise<Response> =>
  send('/api/v1/mate/say', { method: 'POST', body: JSON.stringify(line), signal }, token);

/** Forgets one thing, or with `all` everything. */
export const forgetMateFact = (token: string, id: string): Promise<{ facts: MateFact[] }> =>
  apiRequest(`/api/v1/mate/facts/${id}`, { method: 'DELETE' }, token);

interface SpeechRequest {
  token: string;
  text: string;
  targetAccent: AccentTarget;
  speed?: number;
  /** Who says it; by default the reader the learner has chosen. */
  speaker?: Speaker;
}
type SpeechClip = { blob: Blob; speedApplied: boolean };

/** Clips of this visit. The same word is played again and again, and the next ones are fetched ahead. */
const spoken = new Map<string, Promise<SpeechClip>>();
const CLIPS_KEPT = 60;

/** Somebody else reads words and sentences from now on. */
export const forgetClips = (): void => spoken.clear();

export function synthesizeSpeechWithMeta(params: SpeechRequest): Promise<SpeechClip> {
  const { text, targetAccent, speaker } = params;
  const speed =
    typeof params.speed === 'number' && Number.isFinite(params.speed)
      ? Math.max(0.6, Math.min(1.6, params.speed))
      : 1;
  const key = JSON.stringify([text, targetAccent, speed, speaker]);
  const known = spoken.get(key);
  if (known) return known;
  const clip = (async () => {
    const res = await fetch(`${API_BASE}/api/v1/tts/speak`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${params.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ text, targetAccent, speaker, speed, cacheStatic: true }),
    });
    if (!res.ok) throw new ApiError(res.status, 'TTS_ERROR', 'Audio yaratib bo‘lmadi');
    const speedApplied = res.headers.get('X-TTS-Speed-Applied') !== 'false';
    return { blob: await res.blob(), speedApplied };
  })();
  spoken.set(key, clip);
  clip.catch(() => spoken.delete(key));
  if (spoken.size > CLIPS_KEPT) spoken.delete(spoken.keys().next().value ?? '');
  return clip;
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

export async function fetchDailyVocab(token: string, topic?: string): Promise<DailyVocabPayload> {
  const q = topic?.trim() ? `?topic=${encodeURIComponent(topic.trim())}` : '';
  return apiRequest(`/api/v1/vocab/daily${q}`, { method: 'GET' }, token);
}

export async function generateMoreDailyVocab(
  token: string,
  topic?: string,
  count = 10,
): Promise<DailyVocabPayload> {
  return apiRequest(
    '/api/v1/vocab/daily/generate',
    {
      method: 'POST',
      body: JSON.stringify({ topic: topic?.trim() || undefined, count }),
    },
    token,
  );
}

export async function fetchTenWordSentences(
  token: string,
  wordId: string,
): Promise<{ word: UserVocabWord }> {
  return apiRequest(
    `/api/v1/vocab/words/${encodeURIComponent(wordId)}/examples`,
    { method: 'POST', body: JSON.stringify({}) },
    token,
  );
}

export async function updateVocabWordStatus(
  token: string,
  wordId: string,
  status: 'new' | 'learning' | 'mastered',
): Promise<{ word: UserVocabWord }> {
  return apiRequest(
    `/api/v1/vocab/words/${encodeURIComponent(wordId)}`,
    { method: 'PATCH', body: JSON.stringify({ status }) },
    token,
  );
}

export async function reviewVocabWordSm2(
  token: string,
  wordId: string,
  grade: VocabReviewGrade,
): Promise<{ word: UserVocabWord; review: VocabReviewMeta }> {
  return apiRequest(
    `/api/v1/vocab/words/${encodeURIComponent(wordId)}/review`,
    { method: 'POST', body: JSON.stringify({ grade }) },
    token,
  );
}

export async function fetchLearnerMemory(
  token: string,
): Promise<{ memory: LearnerMemoryProfile | null }> {
  return apiRequest('/api/v1/memory/profile', { method: 'GET' }, token);
}

export async function refreshLearnerMemory(
  token: string,
): Promise<{ memory: LearnerMemoryProfile | null }> {
  return apiRequest('/api/v1/memory/analyze', { method: 'POST', body: JSON.stringify({}) }, token);
}

export async function fetchExams(
  token: string,
): Promise<{ results: ExamSummary[]; unfinished: ExamSummary[] }> {
  return apiRequest('/api/v1/exams', { method: 'GET' }, token);
}

export async function fetchExam(token: string, id: string): Promise<ExamAttempt> {
  const data = await apiRequest<{ exam: ExamAttempt }>(
    `/api/v1/exams/${encodeURIComponent(id)}`,
    { method: 'GET' },
    token,
  );
  return data.exam;
}

/** Opens a new exam, or the interrupted one of the same kind. */
export async function startExam(
  token: string,
  kind: ExamKind,
): Promise<{ exam: ExamAttempt; quota: DailyQuota }> {
  return apiRequest('/api/v1/exams', { method: 'POST', body: JSON.stringify({ kind }) }, token);
}

export async function sendExamAnswer(
  token: string,
  examId: string,
  taskId: string,
  clip: Blob,
): Promise<{ heard: boolean }> {
  const form = new FormData();
  form.append('taskId', taskId);
  form.append('audio', clip, 'answer.wav');
  return apiRequest(
    `/api/v1/exams/${encodeURIComponent(examId)}/answers`,
    { method: 'POST', body: form },
    token,
  );
}

export async function finishExam(
  token: string,
  examId: string,
): Promise<{ exam: ExamAttempt; userProgress: UserProgressSnapshot | null }> {
  return apiRequest(
    `/api/v1/exams/${encodeURIComponent(examId)}/finish`,
    { method: 'POST', body: JSON.stringify({}) },
    token,
  );
}

export async function fetchDayPlan(token: string): Promise<DayPlan> {
  return apiRequest('/api/v1/plan/today', { method: 'GET' }, token);
}

export async function fetchWeekReport(token: string): Promise<WeekReport> {
  return (await apiRequest<{ week: WeekReport }>('/api/v1/report/week', { method: 'GET' }, token))
    .week;
}

export async function fetchMistakes(token: string): Promise<MistakeNotebook> {
  return apiRequest('/api/v1/mistakes', { method: 'GET' }, token);
}

export async function reviewMistake(
  token: string,
  id: string,
  grade: VocabReviewGrade,
): Promise<void> {
  await apiRequest(
    `/api/v1/mistakes/${encodeURIComponent(id)}/review`,
    { method: 'POST', body: JSON.stringify({ grade }) },
    token,
  );
}

export async function deleteMistake(token: string, id: string): Promise<void> {
  await apiRequest(`/api/v1/mistakes/${encodeURIComponent(id)}`, { method: 'DELETE' }, token);
}

export type MemoryCorrection =
  | { forget: string }
  | { replace: string; by: string }
  | { forgetEvent: { what: string; date: string } }
  | { clear: true };

/** Tells the AI what it got wrong about the learner. It does not write that again. */
export async function correctMemory(
  token: string,
  change: MemoryCorrection,
): Promise<{ memory: LearnerMemoryProfile | null }> {
  return apiRequest(
    '/api/v1/memory/profile',
    { method: 'PATCH', body: JSON.stringify(change) },
    token,
  );
}

const groupPath = (id: string, rest = '') => `/api/v1/groups/${encodeURIComponent(id)}${rest}`;

export async function fetchGroups(
  token: string,
): Promise<{ teaching: TeachingGroup[]; learning: LearningGroup[] }> {
  return apiRequest('/api/v1/groups', { method: 'GET' }, token);
}

export async function createGroup(token: string, name: string): Promise<TeachingGroup> {
  const body = JSON.stringify({ name });
  const res = await apiRequest<{ group: TeachingGroup }>(
    '/api/v1/groups',
    { method: 'POST', body },
    token,
  );
  return res.group;
}

/** A new code: the old one stops working, and those who have joined stay. */
export async function renewGroupCode(token: string, id: string): Promise<TeachingGroup> {
  const body = JSON.stringify({ newCode: true });
  const res = await apiRequest<{ group: TeachingGroup }>(
    groupPath(id),
    { method: 'PATCH', body },
    token,
  );
  return res.group;
}

export async function deleteGroup(token: string, id: string): Promise<void> {
  await apiRequest(groupPath(id), { method: 'DELETE' }, token);
}

export async function fetchGroup(token: string, id: string): Promise<GroupDetail> {
  return apiRequest(groupPath(id), { method: 'GET' }, token);
}

export async function removeStudent(token: string, id: string, userId: string): Promise<void> {
  const path = groupPath(id, `/students/${encodeURIComponent(userId)}`);
  await apiRequest(path, { method: 'DELETE' }, token);
}

export async function giveHomework(
  token: string,
  groupId: string,
  input: { task: HomeworkTaskInput; note: string; dueDate: string },
): Promise<GivenHomework> {
  const res = await apiRequest<{ homework: GivenHomework }>(
    groupPath(groupId, '/homework'),
    { method: 'POST', body: JSON.stringify(input) },
    token,
  );
  return res.homework;
}

export async function deleteHomework(token: string, groupId: string, id: string): Promise<void> {
  const path = groupPath(groupId, `/homework/${encodeURIComponent(id)}`);
  await apiRequest(path, { method: 'DELETE' }, token);
}

export async function fetchHomeworkAnswers(
  token: string,
  groupId: string,
  id: string,
): Promise<HomeworkAnswer[]> {
  const path = groupPath(groupId, `/homework/${encodeURIComponent(id)}`);
  return (await apiRequest<{ answers: HomeworkAnswer[] }>(path, { method: 'GET' }, token)).answers;
}

/** The whole group as an Excel file. */
export async function loadReport(
  token: string,
  groupId: string,
): Promise<{ file: Blob; name: string }> {
  const res = await send(groupPath(groupId, '/report.xlsx'), { method: 'GET' }, token);
  const name = /filename\*=UTF-8''([^;]+)/.exec(res.headers.get('Content-Disposition') ?? '')?.[1];
  return { file: await res.blob(), name: name ? decodeURIComponent(name) : '' };
}

/** Whose group a code belongs to. Nobody joins by looking. */
export async function findGroup(token: string, code: string): Promise<LearningGroup> {
  const path = `/api/v1/groups/by-code/${encodeURIComponent(code.trim())}`;
  return (await apiRequest<{ group: LearningGroup }>(path, { method: 'GET' }, token)).group;
}

export async function joinGroup(token: string, code: string): Promise<void> {
  const body = JSON.stringify({ code: code.trim() });
  await apiRequest('/api/v1/groups/join', { method: 'POST', body }, token);
}

export async function leaveGroup(token: string, id: string): Promise<void> {
  await apiRequest(groupPath(id, '/membership'), { method: 'DELETE' }, token);
}

export async function fetchHomework(token: string): Promise<HomeworkItem[]> {
  const res = await apiRequest<{ homework: HomeworkItem[] }>(
    '/api/v1/homework',
    { method: 'GET' },
    token,
  );
  return res.homework;
}

export async function sendHomeworkAnswer(
  token: string,
  id: string,
  audio: Blob,
): Promise<HomeworkTry> {
  const form = new FormData();
  form.append('audio', audio, 'homework.wav');
  return apiRequest(
    `/api/v1/homework/${encodeURIComponent(id)}/answer`,
    { method: 'POST', body: form },
    token,
  );
}

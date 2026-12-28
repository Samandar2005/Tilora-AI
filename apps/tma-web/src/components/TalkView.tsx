import { Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { TRANSLATIONS, type TranslationPack } from '../i18n/translations.ts';
import {
  ApiError,
  askHowToSay,
  deleteChatThread,
  fetchChatThreadDetail,
  fetchChatThreads,
  fetchPartners,
  fixMistake,
  openTalk,
  readSavedThreadId,
  saveActiveThreadId,
  saySimpler,
  newClipUpload,
  sendTalkTurn,
  synthesizeUzbekCoachSpeech,
  triggerHaptic,
  withRatings,
} from '../lib/apiClient.ts';
import { averageClarity, clarityOf } from '../lib/clarity.ts';
import type { SpokenClip } from '../lib/clipUpload.ts';
import { errorText, micText } from '../lib/errorText.ts';
import { startHandsFreeVadCapture, type HandsFreeVadController } from '../lib/audioRecorder.ts';
import { celebrate } from '../lib/motion.ts';
import {
  playAudioUrl,
  playBase64Audio,
  playSpeech,
  stopActiveAudioPlayback,
} from '../lib/speechFallback.ts';
import { readStored, writeStored } from '../lib/storage.ts';
import { openMistake, wrongWords } from '../lib/ownMistake.ts';
import { split } from '../lib/split.tsx';
import { isRunning } from '../lib/talkAge.ts';
import { useFollowEnd } from '../lib/useFollowEnd.ts';
import { useSay, type Say } from '../lib/useSay.ts';
import { aboutVoice, isWoman, useVoices } from '../lib/useVoices.ts';
import { pauseFor } from '../lib/utterance.ts';
import type {
  AccentTarget,
  ChatThreadDetail,
  ChatThreadSummary,
  ChatTurnItem,
  ChosenVoices,
  DailyQuota,
  DiagnosticSentence,
  HowToSay,
  LiveCallEnd,
  Partner,
  Speaker,
  TalkEvent,
  UiLang,
  UserProfile,
  UserProgressSnapshot,
  UserVocabWord,
} from '../types.ts';
import { Feedback, SpokenLine } from './Feedback.tsx';
import { FindMistake, FixingStrip, SettledMistake } from './OwnMistake.tsx';
import { AskingStrip, GivenPhrases, SimplerLines } from './TalkHelp.tsx';
import { LiveInvite } from './LiveInvite.tsx';
import { Icon } from './Icon.tsx';
import { Model } from './Model.tsx';
import { useSilkSignal } from './Silk.tsx';
import { TalkStart } from './TalkStart.tsx';
import { TalkSummarySheet } from './TalkSummarySheet.tsx';
import { Arriving, ListenButton, Sheet } from './ui.tsx';
import { VoiceDock } from './VoiceDock.tsx';
import { VoicePicker, VoiceRow } from './VoicePicker.tsx';

const LiveCallView = split(() => import('./LiveCallView.tsx').then((m) => m.LiveCallView));

interface TalkViewProps {
  token: string;
  user: UserProfile;
  uiLang: UiLang;
  targetAccent: AccentTarget;
  sentences: DiagnosticSentence[];
  quota: DailyQuota | null;
  targetVocab: UserVocabWord[];
  practicePrompt: { sentence: string; word: string } | null;
  onClearPracticePrompt: () => void;
  /** Opens a new talk about this instead of going on with the last one. */
  startTopic: string | null;
  onTopicTaken: () => void;
  /** Opens the Uzbek companion. */
  onMate: () => void;
  onVocabUsedInChat: () => void;
  onQuotaUpdated: (q: DailyQuota) => void;
  onProgressUpdated: (p: UserProgressSnapshot) => void;
  /** The learner talks to somebody else from now on. */
  onPartnerChosen: (partnerId: string) => void;
  onVoiceChosen: (voices: ChosenVoices) => void;
  /** A call has been counted: the streak, the points and the sounds are other ones now. */
  onCallCounted: () => void;
  onPractiseSound: (ruleId: number) => void;
  onOpenWaitlist: () => void;
}

type CoachPhase = 'idle' | 'listening' | 'speaking' | 'thinking' | 'playing_uz' | 'playing_en';

const TOPICS = [
  'daily_life',
  'introduction',
  'work_it',
  'travel_visa',
  'dispatch',
  'ielts_dtm',
] as const;
type Topic = (typeof TOPICS)[number];
/** What the next words are for when they are not an answer: a question, or a mistake put right. */
type Aside = { kind: 'ask' } | { kind: 'fix'; turnId: string };
type OpenSheet = 'settings' | 'voice' | 'history' | 'feedback' | 'summary' | null;

const SPEAK_FEEDBACK_KEY = 'tilora_speak_feedback_v1';
const LOW_VOICE_SECONDS = 60;
/** How long spoken feedback may be waited for after the partner has finished. */
const FEEDBACK_WAIT_MS = 7000;

export function TalkView(props: TalkViewProps) {
  const t = TRANSLATIONS[props.uiLang];
  const [partners, setPartners] = useState<Partner[]>([]);
  const [partnerId, setPartnerId] = useState(props.user.partner ?? 'emma');
  const partner = partners.find((item) => item.id === partnerId);
  const voices = useVoices(props.token, props.targetAccent);
  const voiceOf = (item: Partner): Speaker => props.user.voices?.[item.id] ?? item.speaker;
  const partnerVoice = partner && voiceOf(partner);
  /** Voices that are being read aloud: one may begin before the one it interrupts has ended. */
  const readingRef = useRef(0);
  /** An open microphone must not take what the app reads aloud for an answer. */
  const besideTheMic = async (read: () => Promise<void>) => {
    vadRef.current?.pause();
    readingRef.current += 1;
    try {
      await read();
    } finally {
      readingRef.current -= 1;
      if (readingRef.current === 0 && !busyRef.current) vadRef.current?.resume();
    }
  };
  const quietly = (voice: Say): Say => ({
    ...voice,
    say: (text, speed) => besideTheMic(() => voice.say(text, speed)),
  });
  const say = quietly(useSay(props.token, props.targetAccent));
  const partnerSay = quietly(useSay(props.token, props.targetAccent, partnerVoice));

  const [phase, setPhase] = useState<CoachPhase>('idle');
  const [topic, setTopic] = useState<Topic>('daily_life');
  const [ownTopic, setOwnTopic] = useState('');
  const [drillIdx, setDrillIdx] = useState(-1); // -1 = free conversation
  const [speakFeedback, setSpeakFeedback] = useState(() => readStored(SPEAK_FEEDBACK_KEY) === 'on');
  const [optInDataset, setOptInDataset] = useState(false);

  const [loadingThread, setLoadingThread] = useState(true);
  const [threads, setThreads] = useState<ChatThreadSummary[]>([]);
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  const [history, setHistory] = useState<Array<{ role: 'user' | 'ai'; text: string }>>([]);
  const [turns, setTurns] = useState<ChatTurnItem[]>([]);
  const [pendingText, setPendingText] = useState<string | null>(null);
  const [pendingRepair, setPendingRepair] = useState('');
  const feedRef = useFollowEnd(
    `${turns.length}:${pendingText}:${loadingThread}`,
    turns.length > 0 || pendingText !== null,
  );
  const isNew = turns.length === 0 && !pendingText;
  useEffect(() => {
    if (isNew) feedRef.current?.scrollTo(0, 0);
  }, [isNew]);
  const [note, setNote] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [aside, setAside] = useState<Aside | null>(null);
  const [given, setGiven] = useState<HowToSay | null>(null);
  const [typing, setTyping] = useState(false);

  const [openSheet, setOpenSheet] = useState<OpenSheet>(null);
  /** A live talk fills the screen. */
  const [calling, setCalling] = useState(false);
  /** The voice of the last call, which is rated after it. */
  const [rating, setRating] = useState<{ threadId: string; state: 'coming' | 'failed' } | null>(
    null,
  );
  const [selectedTurnId, setSelectedTurnId] = useState<string | null>(null);

  const vadRef = useRef<HandsFreeVadController | null>(null);
  const audioUrlsRef = useRef<Set<string>>(new Set());
  const busyRef = useRef(false);
  const activeRef = useRef(false);
  const asideRef = useRef<Aside | null>(null);
  asideRef.current = aside;
  /** The microphone was opened for this only, and is closed after it. */
  const micForAsideRef = useRef(false);
  const mountedRef = useRef(true);
  const latestTurnRef = useRef('');
  const phaseRef = useRef<CoachPhase>('idle');
  phaseRef.current = phase;
  const toggleSessionRef = useRef<() => Promise<void>>(async () => {});
  const utteranceHandlerRef = useRef<(clip: SpokenClip, sec: number) => Promise<void>>(
    async () => {},
  );
  const speakFeedbackRef = useRef(speakFeedback);
  speakFeedbackRef.current = speakFeedback;

  const topicLabels: Record<Topic, string> = {
    daily_life: t.ctxDaily,
    introduction: t.ctxIntro,
    work_it: t.ctxWorkIt,
    travel_visa: t.ctxTravel,
    dispatch: t.ctxDispatch,
    ielts_dtm: t.ctxExam,
  };
  const drillText =
    props.practicePrompt?.sentence ||
    (drillIdx >= 0 ? (props.sentences[drillIdx]?.text ?? '') : '');
  const lastTurn = turns.at(-1);
  const ideas = lastTurn?.nextReplyIdeas ?? [];
  /** What the learner said themselves; the partner may have begun. */
  const answers = turns.filter((turn) => turn.heardText || turn.intendedEnglish);
  const shownTurn = turns.find((turn) => turn.id === selectedTurnId) ?? answers.at(-1);
  const context = ownTopic.trim() ? `${topic}: ${ownTopic.trim()}` : topic;
  const canCall = props.user.isPro || (props.quota?.liveSecRemaining ?? 0) > 0;
  const isPlaying = phase === 'playing_uz' || phase === 'playing_en';
  const busy = phase === 'thinking' || isPlaying;
  const signal = useSilkSignal(
    phase === 'listening' || phase === 'speaking'
      ? 'live'
      : phase === 'thinking'
        ? 'busy'
        : isPlaying
          ? 'play'
          : 'idle',
  );

  const releaseAudio = () => {
    for (const url of audioUrlsRef.current) URL.revokeObjectURL(url);
    audioUrlsRef.current.clear();
  };

  const resetConversation = () => {
    stopActiveAudioPlayback();
    releaseAudio();
    setActiveThreadId(null);
    saveActiveThreadId(props.user.id, null);
    setHistory([]);
    setTurns([]);
    setPendingRepair('');
    setSelectedTurnId(null);
    setNote(null);
    setErrorMsg(null);
    void endAside();
    setGiven(null);
  };

  const openThread = (detail: ChatThreadDetail) => {
    stopActiveAudioPlayback();
    releaseAudio();
    setActiveThreadId(detail.id);
    saveActiveThreadId(props.user.id, detail.id);
    const known = TOPICS.find((item) => item === detail.contextPreset);
    if (known) setTopic(known);
    setOwnTopic(detail.customContext || '');
    if (detail.partner) setPartnerId(detail.partner);
    setPendingRepair(detail.pendingRepair || '');
    void endAside();
    setGiven(null);
    setHistory(detail.historyJson ?? []);
    setTurns(detail.turnsJson ?? []);
    setSelectedTurnId(null);
    setNote(null);
    setErrorMsg(null);
  };

  useEffect(() => {
    let mounted = true;
    async function resumeLastThread() {
      try {
        const list = await fetchChatThreads(props.token, 'live_coach');
        if (!mounted) return;
        setThreads(list);
        if (props.startTopic) {
          resetConversation();
          setOwnTopic(props.startTopic);
          props.onTopicTaken();
          return;
        }
        const savedId = readSavedThreadId(props.user.id);
        const target = list.find((item) => item.id === savedId) ?? list[0];
        // Next day there is a new talk to begin; the old one is offered beside it
        if (!target || !isRunning(target)) return;
        const detail = await fetchChatThreadDetail(props.token, target.id);
        if (mounted && !busyRef.current) openThread(detail);
      } catch {
        // No saved conversation to resume: the topic picker is shown instead
      } finally {
        if (mounted) setLoadingThread(false);
      }
    }
    void resumeLastThread();
    fetchPartners(props.token).then(
      (list) => mounted && setPartners(list),
      () => undefined, // Everybody can talk to the first one without choosing
    );
    return () => {
      mounted = false;
    };
  }, [props.token, props.user.id]);

  useEffect(() => {
    if (canCall) void LiveCallView.preload().catch(() => undefined);
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      activeRef.current = false;
      stopActiveAudioPlayback();
      releaseAudio();
      void vadRef.current?.stop();
    };
  }, []);

  const handleSelectThread = async (threadId: string) => {
    setOpenSheet(null);
    try {
      openThread(await fetchChatThreadDetail(props.token, threadId));
    } catch (err) {
      setErrorMsg(errorText(err, t));
    }
  };

  const handleDeleteThread = async (threadId: string) => {
    try {
      await deleteChatThread(props.token, threadId);
      setThreads((list) => list.filter((item) => item.id !== threadId));
      if (activeThreadId === threadId) resetConversation();
    } catch {
      setErrorMsg(t.error);
    }
  };

  const playFeedback = async (text: string) => {
    const speech = await synthesizeUzbekCoachSpeech({
      token: props.token,
      text: text.slice(0, 400),
      uiLang: props.uiLang,
    }).catch(() => null);
    if (speech?.audioBase64) await playBase64Audio(speech.audioBase64, speech.mimeType);
  };

  /** The corrections of a turn have arrived, perhaps while the next one is already being spoken. */
  const applyAnalysis = (event: Extract<TalkEvent, { type: 'analysis' }>) => {
    const { analysis: a, userProgress, usedLearnedWords } = event;
    setTurns((prev) =>
      prev.map((turn) =>
        turn.id !== event.turnId
          ? turn
          : {
              ...turn,
              pending: false,
              ...(a && {
                heardText: turn.typed ? turn.heardText : a.heard_transcript || turn.heardText,
                intendedEnglish: a.intended_english,
                betterVariant: a.better_native_variant,
                upgradeReasonUz: a.upgrade_reason_uz,
                alternativeVariants: a.alternative_variants,
                pinpointFixes: a.pinpoint_fixes,
                mistakes: a.mistakes,
                words: a.words,
                spokenFeedbackLocalized: a.spoken_feedback_localized,
                turnStatus: a.turn_status,
                retryTarget: a.retry_target,
                intelligibilityPct:
                  a.intelligibility_pct === null ? null : Math.round(a.intelligibility_pct),
                cefr: a.estimated_cefr ?? '',
              }),
            },
      ),
    );
    if (event.turnId === latestTurnRef.current) {
      setPendingRepair(a?.turn_status === 'needs_repair' ? a.retry_target : '');
    }
    if (userProgress) props.onProgressUpdated(userProgress);
    if (usedLearnedWords.length > 0) props.onVocabUsedInChat();
    if (userProgress?.leveledUp || event.practisedRule || a?.turn_status === 'fixed_and_continue') {
      celebrate(document.querySelector('.stage, .composer'));
    }
    if (userProgress?.leveledUp) {
      setNote(t.levelUp(userProgress.previousCefr, userProgress.currentCefr));
    } else if (event.practisedRule) {
      setNote(t.practised(event.practisedRule));
    } else if (a?.turn_status === 'fixed_and_continue') {
      setNote(t.fixedNote);
    } else if (usedLearnedWords.length > 0) {
      setNote(t.wordsUsed(usedLearnedWords.map((w) => w.word).join(', ')));
    }
  };

  /** Resolves to whether the learner's message got its answer. */
  const runTurn = async (input: {
    clip?: SpokenClip;
    durationSec: number;
    textInput?: string;
  }): Promise<boolean> => {
    if (busyRef.current) return false;
    busyRef.current = true;
    vadRef.current?.pause();
    stopActiveAudioPlayback();
    setPhase('thinking');
    setErrorMsg(null);
    setNote(null);
    setPendingText(input.textInput ?? null);

    let heard = input.textInput ?? '';
    let answer: string | null = null;
    let feedback = '';
    let onAnswer: (err?: unknown) => void = () => undefined;
    const answered = new Promise<void>((resolve, reject) => {
      onAnswer = (err) => (err === undefined ? resolve() : reject(err));
    });
    const stream = sendTalkTurn(
      {
        token: props.token,
        clip: input.clip,
        textInput: input.textInput,
        threadId: activeThreadId ?? undefined,
        partner: partnerId,
        expectedText: drillText || undefined,
        conversationContext: context,
        repairTarget: pendingRepair || undefined,
        history,
        activeSpeechSec: input.durationSec,
        targetAccent: props.targetAccent,
        uiLang: props.uiLang,
        optInDataset: Boolean(input.clip) && optInDataset,
      },
      (event) => {
        if (!mountedRef.current) return;
        if (event.type === 'heard') {
          heard = event.text;
          setPendingText(event.text);
        } else if (event.type === 'reply') {
          answer = event.text;
          latestTurnRef.current = event.turnId;
          let userAudioUrl: string | undefined;
          if (input.clip) {
            userAudioUrl = URL.createObjectURL(input.clip.blob);
            audioUrlsRef.current.add(userAudioUrl);
          }
          const turn: ChatTurnItem = {
            id: event.turnId,
            heardText: heard,
            intendedEnglish: heard,
            betterVariant: '',
            upgradeReasonUz: '',
            aiReply: event.text,
            nextReplyIdeas: event.ideas,
            turnStatus: 'continue_chat',
            retryTarget: '',
            intelligibilityPct: null,
            cefr: '',
            typed: !input.clip,
            pending: true,
            userAudioUrl,
          };
          setPendingText(null);
          setGiven(null);
          setPendingRepair('');
          setSelectedTurnId(null);
          setTurns((prev) => [...prev.slice(-39), turn]);
          setHistory((prev) =>
            [
              ...prev,
              { role: 'user' as const, text: heard },
              { role: 'ai' as const, text: event.text },
            ].slice(-12),
          );
          setActiveThreadId(event.thread.id);
          saveActiveThreadId(props.user.id, event.thread.id);
          props.onQuotaUpdated(event.quota);
          triggerHaptic('success');
          onAnswer();
        } else if (event.type === 'analysis') {
          // The explanation would tell what the learner is about to find
          feedback =
            event.analysis?.mistakes?.[0]?.hint ?? event.analysis?.spoken_feedback_localized ?? '';
          applyAnalysis(event);
        }
      },
    ).then(
      () => {
        void fetchChatThreads(props.token, 'live_coach').then(setThreads, () => undefined);
        onAnswer(new TypeError('the answer was cut off')); // no-op once answered
      },
      (err: unknown) => {
        onAnswer(err);
        // Cut off after the answer: the talk goes on, only the corrections are missing
        setTurns((prev) => prev.map((turn) => (turn.pending ? { ...turn, pending: false } : turn)));
      },
    );

    try {
      await answered;
      if (answer) {
        if (!mountedRef.current) return true;
        setPhase('playing_en');
        const { token, targetAccent } = props;
        await playSpeech({ token, text: answer, targetAccent, speaker: partnerVoice });
      }
      if (speakFeedbackRef.current) {
        await Promise.race([
          stream,
          new Promise((resolve) => setTimeout(resolve, FEEDBACK_WAIT_MS)),
        ]);
        if (feedback && mountedRef.current) {
          setPhase('playing_uz');
          await playFeedback(feedback);
        }
      }
      return true;
    } catch (err) {
      if (answer) return true; // Only the voice failed, and it can be played again by hand
      setPendingText(null);
      triggerHaptic('warning');
      if (err instanceof ApiError && err.status === 429) {
        setErrorMsg(t.quotaReached);
        activeRef.current = false;
        await vadRef.current?.stop();
        vadRef.current = null;
        props.onOpenWaitlist();
      } else {
        setErrorMsg(errorText(err, t));
      }
      return false;
    } finally {
      busyRef.current = false;
      if (activeRef.current && vadRef.current) {
        vadRef.current.resume();
        setPhase('listening');
      } else {
        setPhase('idle');
      }
    }
  };

  const choosePartner = (chosen: Partner) => {
    setPartnerId(chosen.id);
    props.onPartnerChosen(chosen.id);
    triggerHaptic('light');
    const { token, targetAccent } = props;
    void playSpeech({
      token,
      text: `Hi! I’m ${chosen.name}.`,
      targetAccent,
      speaker: voiceOf(chosen),
    });
  };

  /** Does something the learner waits for, while the microphone does not listen. */
  const whileWaiting = async (work: () => Promise<void>): Promise<boolean> => {
    if (busyRef.current) return false;
    busyRef.current = true;
    vadRef.current?.pause();
    stopActiveAudioPlayback();
    setPhase('thinking');
    setErrorMsg(null);
    setNote(null);
    try {
      await work();
      return true;
    } catch (err) {
      if (!mountedRef.current) return false;
      triggerHaptic('warning');
      setErrorMsg(
        err instanceof ApiError && err.status === 429 ? t.quotaReached : errorText(err, t),
      );
      if (err instanceof ApiError && err.code === 'WRITE_INSTEAD') setTyping(true);
      return false;
    } finally {
      busyRef.current = false;
      if (mountedRef.current) {
        if (activeRef.current && vadRef.current) {
          vadRef.current.resume();
          setPhase('listening');
        } else {
          setPhase('idle');
        }
      }
    }
  };

  /** The partner says the first word of a new talk. */
  const beginTalk = () =>
    whileWaiting(async () => {
      const { token, targetAccent, uiLang } = props;
      const opening = await openTalk({
        token,
        partner: partner?.id,
        conversationContext: context,
        targetAccent,
        uiLang,
      });
      if (!mountedRef.current) return;
      setTurns([
        {
          id: opening.turnId,
          heardText: '',
          intendedEnglish: '',
          betterVariant: '',
          upgradeReasonUz: '',
          aiReply: opening.text,
          nextReplyIdeas: opening.ideas,
          turnStatus: 'continue_chat',
          retryTarget: '',
          intelligibilityPct: null,
          cefr: '',
        },
      ]);
      setHistory([{ role: 'ai', text: opening.text }]);
      setActiveThreadId(opening.thread.id);
      saveActiveThreadId(props.user.id, opening.thread.id);
      props.onQuotaUpdated(opening.quota);
      triggerHaptic('success');
      void fetchChatThreads(token, 'live_coach').then(setThreads, () => undefined);
      setPhase('playing_en');
      await playSpeech({ token, text: opening.text, targetAccent, speaker: partnerVoice });
    });

  /** The partner's last line again, in easier words and slowly. */
  const explainLine = (turn: ChatTurnItem) =>
    whileWaiting(async () => {
      const { token, targetAccent, uiLang } = props;
      const line =
        turn.simpler ??
        (await saySimpler({
          token,
          threadId: activeThreadId ?? '',
          turnId: turn.id,
          targetAccent,
          uiLang,
        }));
      if (!mountedRef.current) return;
      setTurns((prev) => prev.map((it) => (it.id === turn.id ? { ...it, simpler: line } : it)));
      setPhase('playing_en');
      await playSpeech({
        token,
        text: line.text,
        targetAccent,
        speaker: partnerVoice,
        speed: 0.75,
      });
    });

  const closeMic = async () => {
    activeRef.current = false;
    await vadRef.current?.stop();
    vadRef.current = null;
  };

  const endAside = async () => {
    setAside(null);
    if (!micForAsideRef.current) return;
    micForAsideRef.current = false;
    await closeMic();
    if (!busyRef.current) setPhase('idle');
  };

  /** The next words are no answer to the partner. */
  const beginAside = async (next: Aside) => {
    if (busyRef.current) return;
    setGiven(null);
    setErrorMsg(null);
    setNote(null);
    setAside(next);
    if (typing || activeRef.current) return;
    await toggleSession();
    micForAsideRef.current = activeRef.current;
    if (!activeRef.current) setTyping(true); // no microphone: it can be written
  };

  const findWords = async (question: { clip?: SpokenClip; text?: string }): Promise<boolean> => {
    const { token, targetAccent, uiLang } = props;
    const threadId = activeThreadId ?? undefined;
    let needsWriting = false;
    const isFound = await whileWaiting(async () => {
      try {
        const answer = await askHowToSay({ token, ...question, threadId, targetAccent, uiLang });
        if (!mountedRef.current) return;
        setGiven(answer);
        triggerHaptic('success');
      } catch (err) {
        needsWriting = err instanceof ApiError && err.code === 'WRITE_INSTEAD';
        throw err;
      }
    });
    if (!mountedRef.current) return isFound;
    await endAside();
    if (needsWriting) setAside({ kind: 'ask' }); // the text field has been opened for it
    return isFound;
  };

  /** A try to put the mistake of a turn right, or the wish to see the answer. */
  const settleMistake = async (
    turnId: string,
    attempt: { clip?: SpokenClip; text?: string; giveUp?: boolean },
  ): Promise<boolean> => {
    const { token, uiLang } = props;
    let isOver = false;
    const isDone = await whileWaiting(async () => {
      const threadId = activeThreadId ?? '';
      const result = await fixMistake({ token, ...attempt, threadId, turnId, uiLang });
      if (!mountedRef.current) return;
      isOver = result.by !== null;
      const { by, tries, hint } = result;
      setTurns((prev) =>
        prev.map((turn) =>
          turn.id === turnId ? { ...turn, fix: { by, tries }, nextHint: hint } : turn,
        ),
      );
      triggerHaptic(by === 'self' ? 'success' : 'light');
      if (by !== 'self') return;
      celebrate(document.querySelector('.stage, .composer'));
      // Beside the sentence it stands anyway, but on a low screen that has gone up
      if (window.matchMedia('(max-height: 700px)').matches) setNote(t.fixSelf);
    });
    // A wrong try leaves the microphone open for the next one
    if (mountedRef.current && (isOver || !isDone)) await endAside();
    return isDone;
  };

  utteranceHandlerRef.current = async (clip, durationSec) => {
    const now = asideRef.current;
    if (now?.kind === 'ask') await findWords({ clip });
    else if (now?.kind === 'fix') await settleMistake(now.turnId, { clip });
    else await runTurn({ clip, durationSec });
  };

  const toggleSession = async () => {
    if (activeRef.current) {
      micForAsideRef.current = false;
      setAside(null);
      await closeMic();
      setPhase('idle');
      return;
    }
    try {
      stopActiveAudioPlayback();
      setErrorMsg(null);
      triggerHaptic('light');
      vadRef.current = await startHandsFreeVadCapture({
        onLevel: (level) => {
          signal.level = level;
        },
        onSpeechStateChange: (speaking) => {
          if (!busyRef.current && activeRef.current) setPhase(speaking ? 'speaking' : 'listening');
        },
        onUtteranceReady: (clip, sec) => void utteranceHandlerRef.current(clip, sec),
        pauseMs: pauseFor(props.user.cefrLevel),
        newUpload: () => newClipUpload(props.token),
      });
      activeRef.current = true;
      setPhase('listening');
    } catch {
      setErrorMsg(micText(t));
      setPhase('idle');
    }
  };
  toggleSessionRef.current = toggleSession;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
      if (document.querySelector('[role="dialog"]')) return;
      const target = e.target as HTMLElement | null;
      // Space on a focused control must keep working as a click on that control
      if (target?.closest('input, textarea, select, button, a, [contenteditable]')) return;

      if (e.code === 'Space') {
        e.preventDefault();
        if (phaseRef.current === 'playing_uz' || phaseRef.current === 'playing_en') {
          stopActiveAudioPlayback();
        } else if (phaseRef.current !== 'thinking' && !vadRef.current?.flushNow()) {
          void toggleSessionRef.current();
        }
      } else if (e.code === 'Escape' && activeRef.current && !busyRef.current) {
        e.preventDefault();
        void toggleSessionRef.current();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const mic = {
    idle: { icon: 'mic', label: t.micStart, onPress: () => void toggleSession() },
    listening: { icon: 'stop', label: t.micStop, onPress: () => void toggleSession() },
    speaking: { icon: 'stop', label: t.micStop, onPress: () => void toggleSession() },
    thinking: { icon: 'wait', label: t.dockThinking, onPress: () => undefined },
    playing_uz: { icon: 'skip', label: t.micSkip, onPress: stopActiveAudioPlayback },
    playing_en: { icon: 'skip', label: t.micSkip, onPress: stopActiveAudioPlayback },
  }[phase] as { icon: 'mic' | 'stop' | 'wait' | 'skip'; label: string; onPress: () => void };
  const status = {
    idle: isNew && !drillText ? t.partnerOrSelf : t.dockIdle,
    listening: t.dockListening,
    speaking: t.dockHearing,
    thinking: t.dockThinking,
    playing_uz: t.dockFeedback,
    playing_en: t.dockPartner,
  }[phase];

  const secondsLeft = props.quota && !props.quota.isPro ? props.quota.voiceSecRemaining : null;
  const wordsToUse = useMemo(() => props.targetVocab.slice(0, 5), [props.targetVocab]);
  const useWords = wordsToUse.length > 0 && (
    <div className="use-words">
      <span>{t.wordsToUse}</span>
      {wordsToUse.map((word) => (
        <button
          key={word.id}
          type="button"
          className={word.usageCountInChat > 0 ? 'used' : undefined}
          title={word.meaningLocalized}
          onClick={() => void say.say(word.word)}
        >
          {word.word}
        </button>
      ))}
    </div>
  );

  /** The mistake of a turn while the learner may still find it, or `null`. */
  const findFor = (turn: ChatTurnItem) => {
    const mistake = openMistake(turn);
    return (
      mistake && (
        <FindMistake
          t={t}
          turn={turn}
          mistake={mistake}
          disabled={busy}
          isFixing={aside?.kind === 'fix' && aside.turnId === turn.id}
          onFix={() => {
            setOpenSheet(null);
            void beginAside({ kind: 'fix', turnId: turn.id });
          }}
          onShow={() => void settleMistake(turn.id, { giveUp: true })}
        />
      )
    );
  };
  const fixing = aside?.kind === 'fix' && turns.find((turn) => turn.id === aside.turnId);
  const wrongPart = fixing ? fixing.mistakes?.[0] : undefined;

  const feedbackFor = (turn: ChatTurnItem) => (
    <Feedback
      key={turn.id}
      token={props.token}
      turn={turn}
      t={t}
      say={say}
      onReplayFeedback={playFeedback}
      onPlayMine={(url) => void playAudioUrl(url)}
      onKept={props.onVocabUsedInChat}
      find={findFor(turn)}
    />
  );

  /** After a call its words become the open conversation; how they sounded follows a little later. */
  const lookBack = (end: LiveCallEnd | null) => {
    setCalling(false);
    void fetchChatThreads(props.token, 'live_coach').then(setThreads, () => undefined);
    if (!end?.threadId) return;
    const { threadId } = end;
    const isOpen = handleSelectThread(threadId).then(() => {
      if (end.turnsCount > 1) setOpenSheet('summary');
    });
    if (!end.isRating) {
      props.onCallCounted();
      return;
    }
    setRating({ threadId, state: 'coming' });
    void Promise.all([fetchChatThreadDetail(props.token, threadId, true), isOpen])
      .then(
        ([{ turnsJson }]) => {
          setTurns((prev) => withRatings(prev, turnsJson));
          const isRated = averageClarity(turnsJson) !== null;
          setRating(isRated ? null : { threadId, state: 'failed' });
        },
        () => setRating({ threadId, state: 'failed' }),
      )
      .then(props.onCallCounted);
  };

  const call = async () => {
    if (!canCall) {
      props.onOpenWaitlist();
      return;
    }
    if (props.quota?.liveSecRemaining === 0) {
      setErrorMsg(t.liveLimit);
      return;
    }
    activeRef.current = false;
    await vadRef.current?.stop();
    vadRef.current = null;
    setPhase('idle');
    setErrorMsg(null);
    setCalling(true);
  };
  if (calling) {
    return (
      <Suspense fallback={<div className="call" />}>
        <LiveCallView
          token={props.token}
          t={t}
          targetAccent={props.targetAccent}
          isPro={props.user.isPro}
          who={[partner?.name ?? 'Tilora', ownTopic.trim() || topicLabels[topic]].join(' · ')}
          context={context}
          partner={partnerId}
          onQuotaUpdated={props.onQuotaUpdated}
          onOpenWaitlist={props.onOpenWaitlist}
          onLeave={lookBack}
        />
      </Suspense>
    );
  }

  return (
    <div className="talk-wrap">
      <section className="talk" aria-label={t.navTalk}>
        <header className="talk-head">
          <button type="button" className="talk-topic" onClick={() => setOpenSheet('settings')}>
            {!isNew && partner && (
              <span className="talk-who">
                <Model subject={{ solid: partner.thing }} />
              </span>
            )}
            <span className="talk-name">
              {!isNew && partner && <strong>{partner.name}</strong>}
              <span>{ownTopic.trim() || topicLabels[topic]}</span>
            </span>
            <Icon name="down" size={18} />
          </button>
          <button
            type="button"
            className="icon-btn brand"
            aria-label={t.liveTitle}
            title={t.liveTitle}
            disabled={busy}
            onClick={() => void call()}
          >
            <Icon name="phone" />
          </button>
          {answers.length > 1 && activeThreadId && (
            <button
              type="button"
              className="btn plain small"
              disabled={busy}
              onClick={() => setOpenSheet('summary')}
            >
              {t.talkFinish}
            </button>
          )}
          {turns.length > 0 && (
            <button
              type="button"
              className="icon-btn"
              aria-label={t.talkNew}
              title={t.talkNew}
              disabled={busy}
              onClick={resetConversation}
            >
              <Icon name="plus" />
            </button>
          )}
          <button
            type="button"
            className="icon-btn"
            aria-label={t.talkHistory}
            title={t.talkHistory}
            onClick={() => setOpenSheet('history')}
          >
            <Icon name="history" />
          </button>
        </header>

        <div className="feed" ref={feedRef}>
          {isNew ? (
            !loadingThread && (
              <TalkStart
                t={t}
                uiLang={props.uiLang}
                partners={partners}
                partnerId={partnerId}
                onPartner={choosePartner}
                onVoice={voices.length > 0 ? () => setOpenSheet('voice') : undefined}
                topics={TOPICS.map((id) => ({ id, label: topicLabels[id] }))}
                topic={ownTopic.trim() ? null : topic}
                ownTopic={ownTopic.trim()}
                onTopic={(item) => {
                  setTopic(item);
                  setOwnTopic('');
                }}
                last={threads.find((thread) => thread.turnsCount > 1)}
                onGoOn={(threadId) => void handleSelectThread(threadId)}
              >
                <LiveInvite
                  t={t}
                  isPro={props.user.isPro}
                  secondsLeft={props.quota?.liveSecRemaining ?? null}
                  onCall={() => void call()}
                />
                <div className="rows">
                  <button type="button" className="row" onClick={props.onMate}>
                    <span className="plan-thing">
                      <Model subject={{ solid: 'piyola' }} />
                    </span>
                    <span className="row-main">
                      <strong>{t.mateTitle}</strong>
                      <span>{t.mateSub}</span>
                    </span>
                    <Icon name="right" size={20} />
                  </button>
                </div>
                {useWords}
              </TalkStart>
            )
          ) : (
            <div className="feed-inner has-turns">
              {turns.map((turn, idx) => (
                <TurnView
                  key={turn.id}
                  turn={turn}
                  isLast={idx === turns.length - 1}
                  isShown={selectedTurnId === turn.id}
                  t={t}
                  say={partnerSay}
                  find={findFor(turn)}
                  help={
                    idx === turns.length - 1 && activeThreadId ? (
                      <SimplerLines
                        key={turn.id}
                        token={props.token}
                        t={t}
                        say={partnerSay}
                        turn={turn}
                        busy={busy}
                        onAsk={() => void explainLine(turn)}
                        onKept={props.onVocabUsedInChat}
                      />
                    ) : null
                  }
                  onOpen={() => {
                    setSelectedTurnId(turn.id);
                    // On wide screens the panel beside the conversation already shows it
                    if (!window.matchMedia('(min-width: 1000px)').matches) setOpenSheet('feedback');
                  }}
                />
              ))}
              {pendingText && (
                <div className="learner fresh">
                  <p className="read" lang="en">
                    {pendingText}
                  </p>
                </div>
              )}
              {note && (
                <p className="note good" role="status">
                  <Icon name="check" />
                  {note}
                </p>
              )}
            </div>
          )}
          {errorMsg && (
            <p className="note bad" role="alert" style={{ marginTop: 16 }}>
              {errorMsg}
            </p>
          )}
        </div>

        <VoiceDock
          t={t}
          signal={signal}
          status={status}
          mic={mic}
          busy={busy}
          action={
            phase === 'speaking' ? (
              <button
                type="button"
                className="btn plain small"
                onClick={() => vadRef.current?.flushNow()}
              >
                {t.sendNow}
              </button>
            ) : (
              phase === 'idle' &&
              secondsLeft !== null &&
              secondsLeft <= LOW_VOICE_SECONDS && (
                <span className="small muted num">{secondsLeft} s</span>
              )
            )
          }
          footnote={t.shortcutHint}
          typing={{ is: typing, set: setTyping }}
          placeholder={aside?.kind === 'ask' ? t.howPlaceholder : undefined}
          onSendText={(text) =>
            aside?.kind === 'ask'
              ? findWords({ text })
              : aside?.kind === 'fix'
                ? settleMistake(aside.turnId, { text })
                : runTurn({ textInput: text, durationSec: 0 })
          }
        >
          {aside?.kind === 'ask' ? (
            <AskingStrip t={t} typing={typing} onClose={() => void endAside()} />
          ) : fixing && wrongPart ? (
            <FixingStrip
              t={t}
              typing={typing}
              said={wrongPart.said}
              hint={fixing.nextHint || wrongPart.hint || ''}
              onClose={() => void endAside()}
            />
          ) : given ? (
            <GivenPhrases
              token={props.token}
              t={t}
              say={say}
              given={given}
              busy={busy}
              onSend={(text) => void runTurn({ textInput: text, durationSec: 0 })}
              onKept={props.onVocabUsedInChat}
              onClose={() => setGiven(null)}
            />
          ) : pendingRepair ? (
            <div className="dock-strip">
              <div>
                <small>{t.repairTitle}</small>
                <p className="read" lang="en">
                  {pendingRepair}
                </p>
              </div>
              <ListenButton text={pendingRepair} say={say} t={t} />
              <button
                type="button"
                className="icon-btn"
                aria-label={t.repairSkip}
                onClick={() => setPendingRepair('')}
              >
                <Icon name="close" />
              </button>
            </div>
          ) : drillText ? (
            <div className="dock-strip">
              <div>
                <small>{t.drillTitle}</small>
                <p className="read" lang="en">
                  {drillText}
                </p>
              </div>
              <ListenButton text={drillText} say={say} t={t} />
              <button
                type="button"
                className="icon-btn"
                aria-label={t.close}
                onClick={() => {
                  props.onClearPracticePrompt();
                  setDrillIdx(-1);
                }}
              >
                <Icon name="close" />
              </button>
            </div>
          ) : isNew ? (
            !loadingThread && (
              <button
                type="button"
                className="btn primary dock-begin"
                disabled={phase !== 'idle'}
                onClick={() => void beginTalk()}
              >
                {phase === 'thinking' ? <span className="spinner" /> : <Icon name="talk" />}
                {t.partnerBegin(partner?.name ?? 'Emma')}
              </button>
            )
          ) : (
            !busy &&
            lastTurn && (
              <div className="ideas">
                <div className="ideas-head">
                  {openMistake(lastTurn) && (
                    <button
                      type="button"
                      className="btn plain small low-only"
                      onClick={() => void beginAside({ kind: 'fix', turnId: lastTurn.id })}
                    >
                      {t.fixOne}
                    </button>
                  )}
                  <p>{ideas.length > 0 && t.ideasTitle}</p>
                  <button
                    type="button"
                    className="btn plain small"
                    onClick={() => void beginAside({ kind: 'ask' })}
                  >
                    <Icon name="bulb" size={17} />
                    {t.howAsk}
                  </button>
                </div>
                <div className="ideas-list">
                  {ideas.map((idea) => (
                    <div key={idea.english} className="idea">
                      <button
                        type="button"
                        lang="en"
                        aria-label={`${t.listen}: ${idea.english}`}
                        onClick={() => void say.say(idea.english)}
                      >
                        {idea.english}
                      </button>
                      <button
                        type="button"
                        className="icon-btn brand"
                        aria-label={`${t.ideaSend}: ${idea.english}`}
                        onClick={() => void runTurn({ textInput: idea.english, durationSec: 0 })}
                      >
                        <Icon name="send" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )
          )}
        </VoiceDock>
      </section>

      <aside className="aside" aria-label={t.feedbackTitle}>
        {shownTurn ? (
          <>
            <h2>{t.feedbackTitle}</h2>
            {feedbackFor(shownTurn)}
          </>
        ) : (
          useWords
        )}
      </aside>

      {openSheet === 'feedback' && shownTurn && (
        <Sheet title={t.feedbackTitle} closeLabel={t.close} onClose={() => setOpenSheet(null)}>
          {feedbackFor(shownTurn)}
        </Sheet>
      )}

      {openSheet === 'summary' && activeThreadId && (
        <TalkSummarySheet
          token={props.token}
          t={t}
          say={say}
          threadId={activeThreadId}
          turnsCount={answers.length}
          turns={turns}
          rating={rating?.threadId === activeThreadId ? rating.state : null}
          againLabel={t.talkNew}
          onPractise={props.onPractiseSound}
          onKept={props.onVocabUsedInChat}
          onNewTalk={() => {
            setOpenSheet(null);
            resetConversation();
          }}
          onClose={() => setOpenSheet(null)}
        />
      )}

      {openSheet === 'history' && (
        <Sheet title={t.talkHistory} closeLabel={t.close} onClose={() => setOpenSheet(null)}>
          {threads.length === 0 ? (
            <p className="muted">{t.talkHistoryEmpty}</p>
          ) : (
            <ul className="rows">
              {threads.map((thread) => (
                <li key={thread.id} className="row" aria-current={thread.id === activeThreadId}>
                  <button
                    type="button"
                    className="row-main"
                    onClick={() => void handleSelectThread(thread.id)}
                  >
                    <strong>{thread.title}</strong>
                    <span>{t.talkMessages(thread.turnsCount)}</span>
                  </button>
                  <button
                    type="button"
                    className="icon-btn"
                    aria-label={`${t.talkDelete}: ${thread.title}`}
                    onClick={() => void handleDeleteThread(thread.id)}
                  >
                    <Icon name="trash" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Sheet>
      )}

      {openSheet === 'voice' && partner && partnerVoice && (
        <Sheet
          title={t.voiceOf(partner.name)}
          closeLabel={t.close}
          onClose={() => setOpenSheet(null)}
        >
          <VoicePicker
            token={props.token}
            t={t}
            uiLang={props.uiLang}
            targetAccent={props.targetAccent}
            voices={voices.filter(({ speakers }) => isWoman(speakers[0]) === isWoman(partnerVoice))}
            chosen={partnerVoice}
            onChoose={(speaker) => props.onVoiceChosen({ [partner.id]: speaker })}
            beside={besideTheMic}
          />
        </Sheet>
      )}

      {openSheet === 'settings' && (
        <Sheet title={t.talkSettings} closeLabel={t.close} onClose={() => setOpenSheet(null)}>
          {partner && partnerVoice && voices.length > 0 && (
            <VoiceRow
              label={t.voiceOf(partner.name)}
              about={aboutVoice(voices, partnerVoice, props.uiLang)}
              onOpen={() => setOpenSheet('voice')}
            />
          )}
          <label className="field">
            {t.talkTopicLabel}
            <select
              value={topic}
              onChange={(e) => {
                setTopic(e.target.value as Topic);
                resetConversation();
              }}
            >
              {TOPICS.map((item) => (
                <option key={item} value={item}>
                  {topicLabels[item]}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            {t.talkOwnTopicLabel}
            <input
              type="text"
              value={ownTopic}
              maxLength={200}
              placeholder={t.talkOwnTopicPlaceholder}
              onChange={(e) => setOwnTopic(e.target.value)}
            />
          </label>
          <label className="field">
            {t.talkDrillLabel}
            <select value={drillIdx} onChange={(e) => setDrillIdx(Number(e.target.value))}>
              <option value={-1}>{t.talkFree}</option>
              {props.sentences.map((sentence, idx) => (
                <option key={sentence.id} value={idx}>
                  {sentence.text}
                </option>
              ))}
            </select>
          </label>
          <div>
            <label className="check">
              <input
                type="checkbox"
                checked={speakFeedback}
                onChange={(e) => {
                  setSpeakFeedback(e.target.checked);
                  writeStored(SPEAK_FEEDBACK_KEY, e.target.checked ? 'on' : 'off');
                }}
              />
              {t.talkSpeakFeedback}
            </label>
            <label className="check">
              <input
                type="checkbox"
                checked={optInDataset}
                onChange={(e) => setOptInDataset(e.target.checked)}
              />
              {t.talkOptIn}
            </label>
          </div>
        </Sheet>
      )}
    </div>
  );
}

function TurnView(props: {
  turn: ChatTurnItem;
  isLast: boolean;
  isShown: boolean;
  t: TranslationPack;
  say: Say;
  /** The mistake, while the learner may still find it. */
  find: ReactNode;
  /** For a line that was not understood. */
  help: ReactNode;
  onOpen: () => void;
}) {
  const { turn, t } = props;
  const clarity = clarityOf(turn);
  const fix = clarity === null ? undefined : turn.pinpointFixes?.[0];
  const mistake = turn.mistakes?.[0];

  return (
    <>
      {/* In a live talk the partner speaks first */}
      {(turn.heardText || turn.intendedEnglish) && (
        <div className="learner" aria-current={props.isShown || undefined}>
          <SpokenLine
            text={turn.heardText || turn.intendedEnglish}
            words={clarity === null ? [] : turn.words}
            marked={
              props.find && mistake
                ? wrongWords(turn.heardText || turn.intendedEnglish, mistake.said)
                : undefined
            }
          />
          {props.isLast && props.find ? (
            <div className="learner-fix">{props.find}</div>
          ) : props.isLast && mistake ? (
            <SettledMistake t={t} turn={turn} mistake={mistake} />
          ) : (
            props.isLast &&
            fix && (
              <p className="learner-fix">
                <b lang="en">{fix.word}</b>: {fix.how_to_fix_uz}
              </p>
            )
          )}
          {props.isLast &&
            !mistake &&
            !fix &&
            turn.betterVariant &&
            turn.betterVariant !== turn.heardText && (
              <p className="learner-fix">
                {t.betterTitle}: <b lang="en">{turn.betterVariant}</b>
              </p>
            )}
          {(!turn.live || clarity !== null) && (
            <div className="learner-foot">
              {turn.pending ? (
                <span className="learner-wait" role="status">
                  <span className="spinner" />
                  {t.analysing}
                </span>
              ) : (
                <span className="num">{clarity === null ? '' : t.understood(clarity)}</span>
              )}
              <button type="button" onClick={props.onOpen}>
                {t.feedbackOpen}
                <Icon name="right" size={16} />
              </button>
            </div>
          )}
        </div>
      )}
      {turn.aiReply && (
        <div className={props.isLast ? 'partner' : 'partner past'}>
          <p className="read" lang="en">
            {props.isLast ? <Arriving text={turn.aiReply} /> : turn.aiReply}
          </p>
          <ListenButton text={turn.aiReply} say={props.say} t={t} />
        </div>
      )}
      {turn.aiReply && props.help}
    </>
  );
}

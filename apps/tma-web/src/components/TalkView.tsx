import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { TRANSLATIONS, type TranslationPack } from '../i18n/translations.ts';
import {
  ApiError,
  deleteChatThread,
  fetchChatThreadDetail,
  fetchChatThreads,
  readSavedThreadId,
  saveActiveThreadId,
  sendTalkTurn,
  synthesizeSpeechBlob,
  synthesizeUzbekCoachSpeech,
  triggerHaptic,
} from '../lib/apiClient.ts';
import { averageClarity, clarityOf } from '../lib/clarity.ts';
import { errorText } from '../lib/errorText.ts';
import { startHandsFreeVadCapture, type HandsFreeVadController } from '../lib/audioRecorder.ts';
import { celebrate } from '../lib/motion.ts';
import {
  playAudioBlob,
  playAudioUrl,
  playBase64Audio,
  speakBrowserText,
  stopActiveAudioPlayback,
} from '../lib/speechFallback.ts';
import type { SolidName } from '../lib/solidNames.ts';
import { readStored, writeStored } from '../lib/storage.ts';
import { split } from '../lib/split.tsx';
import { useFollowEnd } from '../lib/useFollowEnd.ts';
import { useSay } from '../lib/useSay.ts';
import type {
  AccentTarget,
  ChatThreadDetail,
  ChatThreadSummary,
  ChatTurnItem,
  DailyQuota,
  DiagnosticSentence,
  TalkEvent,
  UiLang,
  UserProfile,
  UserProgressSnapshot,
  UserVocabWord,
} from '../types.ts';
import { Feedback, SpokenLine } from './Feedback.tsx';
import { LiveInvite } from './LiveInvite.tsx';
import { Icon } from './Icon.tsx';
import { Model } from './Model.tsx';
import { useSilkSignal } from './Silk.tsx';
import { TalkSummarySheet } from './TalkSummarySheet.tsx';
import { Arriving, ListenButton, Sheet } from './ui.tsx';
import { VoiceDock } from './VoiceDock.tsx';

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
  onVocabUsedInChat: () => void;
  onQuotaUpdated: (q: DailyQuota) => void;
  onProgressUpdated: (p: UserProgressSnapshot) => void;
  onOpenWaitlist: () => void;
}

const THINGS: Record<(typeof TOPICS)[number], SolidName> = {
  daily_life: 'piyola',
  introduction: 'bubbles',
  work_it: 'laptop',
  travel_visa: 'plane',
  dispatch: 'truck',
  ielts_dtm: 'cap',
};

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
type OpenSheet = 'settings' | 'history' | 'feedback' | 'summary' | null;

const SPEAK_FEEDBACK_KEY = 'tilora_speak_feedback_v1';
const LOW_VOICE_SECONDS = 60;
/** How long spoken feedback may be waited for after the partner has finished. */
const FEEDBACK_WAIT_MS = 7000;

export function TalkView(props: TalkViewProps) {
  const t = TRANSLATIONS[props.uiLang];
  const say = useSay(props.token, props.targetAccent);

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
  const [note, setNote] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [openSheet, setOpenSheet] = useState<OpenSheet>(null);
  /** A live talk fills the screen. */
  const [calling, setCalling] = useState(false);
  const [selectedTurnId, setSelectedTurnId] = useState<string | null>(null);

  const vadRef = useRef<HandsFreeVadController | null>(null);
  const audioUrlsRef = useRef<Set<string>>(new Set());
  const busyRef = useRef(false);
  const activeRef = useRef(false);
  const mountedRef = useRef(true);
  const latestTurnRef = useRef('');
  const phaseRef = useRef<CoachPhase>('idle');
  phaseRef.current = phase;
  const toggleSessionRef = useRef<() => Promise<void>>(async () => {});
  const utteranceHandlerRef = useRef<(blob: Blob, sec: number) => Promise<void>>(async () => {});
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
  const shownTurn = turns.find((turn) => turn.id === selectedTurnId) ?? lastTurn;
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
  };

  const openThread = (detail: ChatThreadDetail) => {
    stopActiveAudioPlayback();
    releaseAudio();
    setActiveThreadId(detail.id);
    saveActiveThreadId(props.user.id, detail.id);
    const known = TOPICS.find((item) => item === detail.contextPreset);
    if (known) setTopic(known);
    setOwnTopic(detail.customContext || '');
    setPendingRepair(detail.pendingRepair || '');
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
        if (!target) return;
        const detail = await fetchChatThreadDetail(props.token, target.id);
        if (mounted && !busyRef.current) openThread(detail);
      } catch {
        // No saved conversation to resume: the topic picker is shown instead
      } finally {
        if (mounted) setLoadingThread(false);
      }
    }
    void resumeLastThread();
    return () => {
      mounted = false;
    };
  }, [props.token, props.user.id]);

  useEffect(() => {
    if (props.user.isPro) void LiveCallView.preload().catch(() => undefined);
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
    if (userProgress?.leveledUp || a?.turn_status === 'fixed_and_continue') {
      celebrate(document.querySelector('.stage, .composer'));
    }
    if (userProgress?.leveledUp) {
      setNote(t.levelUp(userProgress.previousCefr, userProgress.currentCefr));
    } else if (a?.turn_status === 'fixed_and_continue') {
      setNote(t.fixedNote);
    } else if (usedLearnedWords.length > 0) {
      setNote(t.wordsUsed(usedLearnedWords.map((w) => w.word).join(', ')));
    }
  };

  /** Resolves to whether the learner's message got its answer. */
  const runTurn = async (input: {
    audioBlob?: Blob;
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
        audioBlob: input.audioBlob,
        textInput: input.textInput,
        threadId: activeThreadId ?? undefined,
        expectedText: drillText || undefined,
        conversationContext: ownTopic.trim() ? `${topic}: ${ownTopic.trim()}` : topic,
        repairTarget: pendingRepair || undefined,
        history,
        activeSpeechSec: input.durationSec,
        targetAccent: props.targetAccent,
        uiLang: props.uiLang,
        optInDataset: Boolean(input.audioBlob) && optInDataset,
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
          if (input.audioBlob) {
            userAudioUrl = URL.createObjectURL(input.audioBlob);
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
            typed: !input.audioBlob,
            pending: true,
            userAudioUrl,
          };
          setPendingText(null);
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
          feedback = event.analysis?.spoken_feedback_localized ?? '';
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
        const english: string = answer;
        setPhase('playing_en');
        const voice = await synthesizeSpeechBlob({
          token: props.token,
          text: english,
          targetAccent: props.targetAccent,
        }).catch(() => null);
        if (!mountedRef.current) return true;
        if (voice) await playAudioBlob(voice);
        else await speakBrowserText(english, props.targetAccent === 'UK' ? 'en-GB' : 'en-US');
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

  utteranceHandlerRef.current = async (audioBlob, durationSec) => {
    await runTurn({ audioBlob, durationSec });
  };

  const toggleSession = async () => {
    if (activeRef.current) {
      activeRef.current = false;
      await vadRef.current?.stop();
      vadRef.current = null;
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
        onUtteranceReady: (blob, sec) => void utteranceHandlerRef.current(blob, sec),
      });
      activeRef.current = true;
      setPhase('listening');
    } catch {
      setErrorMsg(t.micDenied);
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
    idle: t.dockIdle,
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
    />
  );

  const canCall = Boolean(props.user.isPro || (props.quota?.liveSecRemaining ?? 0) > 0);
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
          who={ownTopic.trim() || `Tilora · ${topicLabels[topic]}`}
          context={ownTopic.trim() ? `${topic}: ${ownTopic.trim()}` : topic}
          onQuotaUpdated={props.onQuotaUpdated}
          onLeave={(end) => {
            setCalling(false);
            void fetchChatThreads(props.token, 'live_coach').then(setThreads, () => undefined);
            if (!end?.threadId) return;
            // What was said becomes the open conversation, and can be looked back on
            void handleSelectThread(end.threadId).then(() => {
              if (end.turnsCount > 1) setOpenSheet('summary');
            });
          }}
        />
      </Suspense>
    );
  }

  return (
    <div className="talk-wrap">
      <section className="talk" aria-label={t.navTalk}>
        <header className="talk-head">
          <button type="button" className="talk-topic" onClick={() => setOpenSheet('settings')}>
            <span>{ownTopic.trim() || topicLabels[topic]}</span>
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
          {turns.length > 1 && activeThreadId && (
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
          {turns.length === 0 && !pendingText ? (
            !loadingThread && (
              <div className="feed-inner">
                <div>
                  <h1>{t.talkPickTitle}</h1>
                  <p className="muted">{t.talkPickSub}</p>
                  <LiveInvite
                    t={t}
                    isPro={canCall}
                    secondsLeft={props.quota?.liveSecRemaining ?? null}
                    onCall={() => void call()}
                  />
                  <div className="topics">
                    {TOPICS.map((item) => (
                      <button
                        key={item}
                        type="button"
                        aria-pressed={topic === item && !ownTopic.trim()}
                        onClick={() => {
                          setTopic(item);
                          setOwnTopic('');
                        }}
                      >
                        <span className="topic-thing">
                          <Model subject={{ solid: THINGS[item] }} />
                        </span>
                        {topicLabels[item]}
                      </button>
                    ))}
                  </div>
                </div>
                {useWords}
              </div>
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
                  say={say}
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
          onSendText={(text) => runTurn({ textInput: text, durationSec: 0 })}
        >
          {pendingRepair ? (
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
          ) : (
            !busy &&
            lastTurn &&
            (lastTurn.nextReplyIdeas?.length ?? 0) > 0 && (
              <div className="ideas">
                <p>{t.ideasTitle}</p>
                <div className="ideas-list">
                  {lastTurn.nextReplyIdeas?.map((idea) => (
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
          turnsCount={turns.filter((turn) => turn.heardText).length}
          clarity={averageClarity(turns)}
          againLabel={t.talkNew}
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

      {openSheet === 'settings' && (
        <Sheet title={t.talkSettings} closeLabel={t.close} onClose={() => setOpenSheet(null)}>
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
  say: ReturnType<typeof useSay>;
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
          />
          {props.isLast && mistake ? (
            <p className="learner-fix">
              <s lang="en">{mistake.said}</s> <b lang="en">{mistake.correct}</b>
            </p>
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
          {!turn.live && (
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
    </>
  );
}

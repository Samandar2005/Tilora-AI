import { useEffect, useRef, useState } from 'react';
import { TRANSLATIONS } from '../i18n/translations.ts';
import {
  ApiError,
  deleteChatThread,
  fetchChatThreadDetail,
  fetchChatThreads,
  readSavedThreadId,
  saveActiveThreadId,
  sendLiveVoiceCoachTurn,
  synthesizeSpeechBlob,
  synthesizeUzbekCoachSpeech,
  triggerHaptic,
} from '../lib/apiClient.ts';
import { startHandsFreeVadCapture, type HandsFreeVadController } from '../lib/audioRecorder.ts';
import {
  playAudioBlob,
  playAudioUrl,
  playBase64Audio,
  playServerTtsOrBrowserFallback,
  speakBrowserText,
  stopActiveAudioPlayback,
} from '../lib/speechFallback.ts';
import type {
  AccentTarget,
  ChatThreadDetail,
  ChatThreadSummary,
  ChatTurnItem,
  DailyQuota,
  DiagnosticSentence,
  LearnerMemoryProfile,
  LiveVoiceCoachResponse,
  UiLang,
  UserProfile,
  UserProgressSnapshot,
  UserVocabWord,
} from '../types.ts';

interface LiveVoiceCoachProps {
  token: string;
  user: UserProfile;
  uiLang: UiLang;
  targetAccent: AccentTarget;
  onChangeAccent: (accent: AccentTarget) => void;
  sentences: DiagnosticSentence[];
  learnerMemory: LearnerMemoryProfile | null;
  targetVocab: UserVocabWord[];
  practicePrompt: { sentence: string; word: string } | null;
  onClearPracticePrompt: () => void;
  onVocabUsedInChat: () => void;
  onOpenAccount: () => void;
  onQuotaUpdated: (q: DailyQuota) => void;
  onProgressUpdated: (p: UserProgressSnapshot) => void;
  onOpenWaitlist: () => void;
}

type CoachPhase =
  | 'idle'
  | 'listening'
  | 'speaking'
  | 'thinking'
  | 'playing_uz'
  | 'playing_en';

type ContextPreset = 'daily_life' | 'introduction' | 'work_it' | 'travel_visa' | 'dispatch' | 'ielts_dtm';

function restoreLastTurnFromThread(
  thread: ChatThreadDetail,
  quota: DailyQuota | null,
): LiveVoiceCoachResponse | null {
  const last = thread.turnsJson[thread.turnsJson.length - 1];
  if (!last) return null;
  const cefr = (['A1', 'A2', 'B1', 'B2', 'C1', 'C2'].includes(last.cefr)
    ? last.cefr
    : 'B1') as 'A1' | 'A2' | 'B1' | 'B2' | 'C1' | 'C2';
  return {
    analysis: {
      heard_transcript: last.heardText,
      intended_english: last.intendedEnglish || last.heardText,
      better_native_variant: last.betterVariant || '',
      upgrade_reason_uz: last.upgradeReasonUz || '',
      alternative_variants: last.alternativeVariants ?? [],
      pinpoint_fixes: last.pinpointFixes ?? [],
      intelligibility_pct: last.intelligibilityPct,
      accent_influence: '',
      estimated_cefr: cefr,
      words: last.words ?? [],
      turn_status: last.turnStatus,
      retry_target: last.retryTarget || '',
      ai_partner_reply: last.aiReply || '',
      next_reply_ideas: last.nextReplyIdeas ?? [],
      spoken_feedback_localized: last.spokenFeedbackLocalized || '',
      native_demo_phrase: last.nativeDemoPhrase || last.aiReply || '',
      followup_question_en: '',
    },
    uzbekFeedbackAudioBase64: '',
    uzbekFeedbackMimeType: 'audio/wav',
    englishDemoAudioBase64: '',
    englishDemoMimeType: 'audio/wav',
    providers: {
      analyzer: 'saved-history',
      feedbackTts: 'on-demand',
      englishDemoTts: 'on-demand',
    },
    quota: quota ?? {
      dateKey: '',
      accentTestsUsed: 0,
      voiceSecUsed: 0,
      accentTestsRemaining: 99,
      voiceSecRemaining: 9999,
      isPro: false,
    },
    latencyMs: last.latencyMs ?? 0,
  };
}

export function LiveVoiceCoach(props: LiveVoiceCoachProps) {
  const t = TRANSLATIONS[props.uiLang];
  const [phase, setPhase] = useState<CoachPhase>('idle');
  const [level, setLevel] = useState(0);
  const [contextPreset, setContextPreset] = useState<ContextPreset>('daily_life');
  const [customContext, setCustomContext] = useState('');
  const [selectedPromptIdx, setSelectedPromptIdx] = useState<number>(-1); // -1 = Conversational mode
  const [optInDataset, setOptInDataset] = useState(false);
  const [fastMode, setFastMode] = useState(true);

  const [pendingRepair, setPendingRepair] = useState('');
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  const [threads, setThreads] = useState<ChatThreadSummary[]>([]);
  const [showThreadsDrawer, setShowThreadsDrawer] = useState(false);
  const [chatHistory, setChatHistory] = useState<Array<{ role: 'user' | 'ai'; text: string }>>([]);
  const [turnCards, setTurnCards] = useState<ChatTurnItem[]>([]);
  const [lastTurn, setLastTurn] = useState<LiveVoiceCoachResponse | null>(null);
  const [lastUserAudioUrl, setLastUserAudioUrl] = useState<string | null>(null);
  const [englishReplayBlob, setEnglishReplayBlob] = useState<Blob | null>(null);
  const [upgradesCount, setUpgradesCount] = useState(0);
  const [repairsFixedCount, setRepairsFixedCount] = useState(0);
  const [levelUpNotice, setLevelUpNotice] = useState<{ prev: string; next: string } | null>(null);
  const [playingSampleKey, setPlayingSampleKey] = useState<string | null>(null);
  const [textDraft, setTextDraft] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const vadRef = useRef<HandsFreeVadController | null>(null);
  const sessionAudioUrlsRef = useRef<Set<string>>(new Set());
  const busyRef = useRef(false);
  const activeRef = useRef(false);
  const phaseRef = useRef<CoachPhase>('idle');
  phaseRef.current = phase;
  const toggleSessionRef = useRef<() => Promise<void>>(async () => {});
  const utteranceHandlerRef = useRef<(blob: Blob, sec: number) => Promise<void>>(async () => {});

  const expectedText =
    props.practicePrompt?.sentence ||
    (selectedPromptIdx >= 0 ? props.sentences[selectedPromptIdx]?.text ?? '' : '');

  const contextOptions: Array<{ id: ContextPreset; label: string }> = [
    { id: 'daily_life', label: t.ctxDaily },
    { id: 'introduction', label: t.ctxIntro },
    { id: 'work_it', label: t.ctxWorkIt },
    { id: 'travel_visa', label: t.ctxTravel },
    { id: 'dispatch', label: t.ctxDispatch },
    { id: 'ielts_dtm', label: t.ctxExam },
  ];

  const revokeSessionAudioUrls = () => {
    for (const url of sessionAudioUrlsRef.current) {
      URL.revokeObjectURL(url);
    }
    sessionAudioUrlsRef.current.clear();
    setLastUserAudioUrl(null);
  };

  const hydrateThread = (detail: ChatThreadDetail) => {
    stopActiveAudioPlayback();
    revokeSessionAudioUrls();
    setActiveThreadId(detail.id);
    saveActiveThreadId(props.user.id, detail.id);
    const validPresets: ContextPreset[] = [
      'daily_life',
      'introduction',
      'work_it',
      'travel_visa',
      'dispatch',
      'ielts_dtm',
    ];
    if (validPresets.includes(detail.contextPreset as ContextPreset)) {
      setContextPreset(detail.contextPreset as ContextPreset);
    }
    setCustomContext(detail.customContext || '');
    setPendingRepair(detail.pendingRepair || '');
    setUpgradesCount(detail.upgradesCount || 0);
    setRepairsFixedCount(detail.repairsFixedCount || 0);
    setChatHistory(detail.historyJson ?? []);
    setTurnCards(detail.turnsJson ?? []);
    setLastTurn(restoreLastTurnFromThread(detail, null));
    setEnglishReplayBlob(null);
    setErrorMsg(null);
  };

  useEffect(() => {
    let mounted = true;

    async function loadSavedThreads() {
      try {
        const list = await fetchChatThreads(props.token, 'live_coach');
        if (!mounted) return;
        setThreads(list);

        if (list.length === 0) {
          setActiveThreadId(null);
          setChatHistory([]);
          setTurnCards([]);
          setPendingRepair('');
          setUpgradesCount(0);
          setRepairsFixedCount(0);
          setLastTurn(null);
          return;
        }

        const savedId = readSavedThreadId(props.user.id);
        const targetSummary = list.find((item) => item.id === savedId) ?? list[0];
        const detail = await fetchChatThreadDetail(props.token, targetSummary.id);
        if (!mounted) return;
        hydrateThread(detail);
      } catch {
        // Silent fallback if no saved history yet
      }
    }

    void loadSavedThreads();
    return () => {
      mounted = false;
    };
  }, [props.token, props.user.id]);

  useEffect(() => {
    return () => {
      activeRef.current = false;
      stopActiveAudioPlayback();
      for (const url of sessionAudioUrlsRef.current) {
        URL.revokeObjectURL(url);
      }
      sessionAudioUrlsRef.current.clear();
      void vadRef.current?.stop();
    };
  }, []);

  const listenPhrase = async (text: string, speed: 1.0 | 0.75 = 1.0) => {
    const key = `${speed}:${text.trim()}`;
    if (!text.trim() || playingSampleKey === key) return;
    setPlayingSampleKey(key);
    try {
      await playServerTtsOrBrowserFallback({
        token: props.token,
        text,
        targetAccent: props.targetAccent,
        speed,
      });
    } finally {
      setPlayingSampleKey((curr) => (curr === key ? null : curr));
    }
  };

  const playUserTurnAudio = async (audioUrl: string, key = 'my-voice') => {
    if (!audioUrl) return;
    setPlayingSampleKey(key);
    try {
      await playAudioUrl(audioUrl);
    } finally {
      setPlayingSampleKey((curr) => (curr === key ? null : curr));
    }
  };

  const playEnglishDemo = async (speed: 1.0 | 0.75 = 1.0) => {
    if (!lastTurn) return;
    const rateOpts = speed < 1 ? { playbackRate: 0.75 } : undefined;
    if (lastTurn.englishDemoAudioBase64) {
      setPlayingSampleKey(`demo-${speed}`);
      try {
        await playBase64Audio(
          lastTurn.englishDemoAudioBase64,
          lastTurn.englishDemoMimeType,
          rateOpts,
        );
      } finally {
        setPlayingSampleKey((curr) => (curr === `demo-${speed}` ? null : curr));
      }
      return;
    }
    if (englishReplayBlob) {
      setPlayingSampleKey(`demo-${speed}`);
      try {
        await playAudioBlob(englishReplayBlob, rateOpts);
      } finally {
        setPlayingSampleKey((curr) => (curr === `demo-${speed}` ? null : curr));
      }
      return;
    }
    const txt =
      lastTurn.analysis.turn_status === 'needs_repair'
        ? lastTurn.analysis.retry_target || lastTurn.analysis.native_demo_phrase
        : lastTurn.analysis.ai_partner_reply || lastTurn.analysis.native_demo_phrase;
    await listenPhrase(txt, speed);
  };

  const resetConversation = () => {
    stopActiveAudioPlayback();
    revokeSessionAudioUrls();
    setActiveThreadId(null);
    saveActiveThreadId(props.user.id, null);
    setChatHistory([]);
    setTurnCards([]);
    setPendingRepair('');
    setUpgradesCount(0);
    setRepairsFixedCount(0);
    setLastTurn(null);
    setLevelUpNotice(null);
    setErrorMsg(null);
  };

  const handleSelectThread = async (threadId: string) => {
    try {
      const detail = await fetchChatThreadDetail(props.token, threadId);
      hydrateThread(detail);
      setShowThreadsDrawer(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Suhbatni ochib bo‘lmadi');
    }
  };

  const handleDeleteThread = async (threadId: string) => {
    try {
      await deleteChatThread(props.token, threadId);
      const remaining = threads.filter((item) => item.id !== threadId);
      setThreads(remaining);
      if (activeThreadId === threadId) {
        if (remaining.length > 0) {
          const detail = await fetchChatThreadDetail(props.token, remaining[0].id);
          hydrateThread(detail);
        } else {
          resetConversation();
        }
      }
    } catch {
      // Ignore delete error
    }
  };

  const executeCoachTurn = async (input: {
    audioBlob?: Blob;
    durationSec: number;
    textInput?: string;
  }) => {
    if (busyRef.current) return;
    busyRef.current = true;
    vadRef.current?.pause();
    setPhase('thinking');
    setErrorMsg(null);

    try {
      const fullContext = customContext.trim()
        ? `${contextPreset}: ${customContext.trim()}`
        : contextPreset;

      const res = await sendLiveVoiceCoachTurn({
        token: props.token,
        audioBlob: input.audioBlob,
        textInput: input.textInput,
        threadId: activeThreadId ?? undefined,
        expectedText: expectedText || undefined,
        conversationContext: fullContext,
        repairTarget: pendingRepair || undefined,
        history: chatHistory,
        activeSpeechSec: input.durationSec,
        targetAccent: props.targetAccent,
        uiLang: props.uiLang,
        optInDataset: Boolean(input.audioBlob) && optInDataset,
        skipTts: fastMode,
      });

      const a = res.analysis;
      let turnUserAudioUrl: string | undefined;
      if (input.audioBlob) {
        turnUserAudioUrl = URL.createObjectURL(input.audioBlob);
        sessionAudioUrlsRef.current.add(turnUserAudioUrl);
      }
      setLastUserAudioUrl(turnUserAudioUrl ?? null);
      setLastTurn(res);
      setEnglishReplayBlob(null);
      props.onQuotaUpdated(res.quota);
      if (res.userProgress) {
        props.onProgressUpdated(res.userProgress);
        if (res.userProgress.leveledUp) {
          setLevelUpNotice({
            prev: res.userProgress.previousCefr,
            next: res.userProgress.currentCefr,
          });
        }
      }
      if (res.thread?.id) {
        setActiveThreadId(res.thread.id);
        saveActiveThreadId(props.user.id, res.thread.id);
        void fetchChatThreads(props.token, 'live_coach')
          .then((list) => setThreads(list))
          .catch(() => undefined);
      }
      if (res.usedLearnedWords && res.usedLearnedWords.length > 0) {
        props.onVocabUsedInChat();
      }
      triggerHaptic('success');

      if (a.better_native_variant) {
        setUpgradesCount((c) => c + 1);
      }

      if (a.turn_status === 'fixed_and_continue') {
        setRepairsFixedCount((c) => c + 1);
        setPendingRepair('');
      } else if (a.turn_status === 'needs_repair' && a.retry_target) {
        setPendingRepair(a.retry_target);
      } else {
        setPendingRepair('');
      }

      const nextHistory: Array<{ role: 'user' | 'ai'; text: string }> = [
        ...chatHistory,
        { role: 'user', text: a.intended_english || a.heard_transcript },
      ];
      if (a.turn_status !== 'needs_repair' && a.ai_partner_reply) {
        nextHistory.push({ role: 'ai', text: a.ai_partner_reply });
      }
      setChatHistory(nextHistory.slice(-12));

      setTurnCards((prev) => {
        if (prev.length >= 30 && prev[0]?.userAudioUrl) {
          URL.revokeObjectURL(prev[0].userAudioUrl);
          sessionAudioUrlsRef.current.delete(prev[0].userAudioUrl);
        }
        return [
          ...prev.slice(-29),
          {
            id: `${Date.now()}-${prev.length}`,
            heardText: a.heard_transcript,
            intendedEnglish: a.intended_english,
            betterVariant: a.better_native_variant,
            upgradeReasonUz: a.upgrade_reason_uz,
            alternativeVariants: a.alternative_variants,
            pinpointFixes: a.pinpoint_fixes,
            words: a.words,
            spokenFeedbackLocalized: a.spoken_feedback_localized,
            nativeDemoPhrase: a.native_demo_phrase,
            aiReply: a.ai_partner_reply,
            nextReplyIdeas: a.next_reply_ideas,
            turnStatus: a.turn_status,
            retryTarget: a.retry_target,
            intelligibilityPct: Math.round(a.intelligibility_pct),
            cefr: a.estimated_cefr,
            latencyMs: res.latencyMs,
            userAudioUrl: turnUserAudioUrl,
          },
        ];
      });

      const englishText =
        a.turn_status === 'needs_repair'
          ? a.native_demo_phrase || a.retry_target || a.intended_english
          : a.ai_partner_reply || a.native_demo_phrase || a.intended_english;

      // Prefetch both HD female voices in parallel so Uzbek starts fast and English follows with 0ms gap.
      const uzPromise =
        !res.uzbekFeedbackAudioBase64 && fastMode && a.spoken_feedback_localized
          ? synthesizeUzbekCoachSpeech({
              token: props.token,
              text: a.spoken_feedback_localized,
              uiLang: props.uiLang,
            }).catch(() => null)
          : Promise.resolve(null);

      const enBlobPromise =
        !res.englishDemoAudioBase64 && fastMode && englishText
          ? synthesizeSpeechBlob({
              token: props.token,
              text: englishText,
              targetAccent: props.targetAccent,
            }).catch(() => null)
          : Promise.resolve(null);

      let uzBase64 = res.uzbekFeedbackAudioBase64;
      let uzMime = res.uzbekFeedbackMimeType;

      const uzSpeech = await uzPromise;
      if (uzSpeech?.audioBase64) {
        uzBase64 = uzSpeech.audioBase64;
        uzMime = uzSpeech.mimeType;
        setLastTurn((prev) =>
          prev ? { ...prev, uzbekFeedbackAudioBase64: uzBase64, uzbekFeedbackMimeType: uzMime } : prev,
        );
      }

      if (uzBase64) {
        setPhase('playing_uz');
        await playBase64Audio(uzBase64, uzMime);
      }

      if (res.englishDemoAudioBase64) {
        setPhase('playing_en');
        await playBase64Audio(res.englishDemoAudioBase64, res.englishDemoMimeType);
      } else if (englishText) {
        const enBlob = await enBlobPromise;
        setPhase('playing_en');
        if (enBlob) {
          setEnglishReplayBlob(enBlob);
          await playAudioBlob(enBlob);
        } else {
          await speakBrowserText(englishText, props.targetAccent === 'UK' ? 'en-GB' : 'en-US');
        }
      }
    } catch (err) {
      triggerHaptic('warning');
      if (err instanceof ApiError && err.status === 429) {
        setErrorMsg(input.audioBlob ? t.quotaReachedBody : t.quotaTextReachedBody);
        props.onOpenWaitlist();
        activeRef.current = false;
        await vadRef.current?.stop();
        vadRef.current = null;
        setPhase('idle');
        busyRef.current = false;
        return;
      }
      setErrorMsg(err instanceof Error ? err.message : 'Ovozli tahlil xatosi');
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

  utteranceHandlerRef.current = async (wavBlob: Blob, durationSec: number) => {
    await executeCoachTurn({ audioBlob: wavBlob, durationSec });
  };

  const submitTextTurn = async (rawText: string) => {
    const clean = rawText.trim();
    if (!clean || busyRef.current) return;
    setTextDraft('');
    await executeCoachTurn({ textInput: clean, durationSec: 0 });
  };

  const toggleLiveSession = async () => {
    if (activeRef.current) {
      activeRef.current = false;
      await vadRef.current?.stop();
      vadRef.current = null;
      setPhase('idle');
      setLevel(0);
      return;
    }

    try {
      setErrorMsg(null);
      triggerHaptic('light');
      const vad = await startHandsFreeVadCapture({
        onLevel: (lvl) => setLevel(lvl),
        onSpeechStateChange: (speaking) => {
          if (!busyRef.current && activeRef.current) {
            setPhase(speaking ? 'speaking' : 'listening');
          }
        },
        onUtteranceReady: (blob, sec) => {
          void utteranceHandlerRef.current(blob, sec);
        },
      });
      vadRef.current = vad;
      activeRef.current = true;
      setPhase('listening');
    } catch {
      setErrorMsg(t.micPermissionErr);
      setPhase('idle');
    }
  };

  toggleSessionRef.current = toggleLiveSession;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
      if (document.querySelector('[role="dialog"]')) return;

      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        target?.isContentEditable
      ) {
        return;
      }

      if (e.code === 'Space') {
        e.preventDefault();
        const currentPhase = phaseRef.current;
        if (currentPhase === 'idle' && !busyRef.current) {
          void toggleSessionRef.current();
        } else if (currentPhase === 'listening' || currentPhase === 'speaking') {
          const flushed = vadRef.current?.flushNow() ?? false;
          if (!flushed) {
            void toggleSessionRef.current();
          }
        }
      } else if (e.code === 'Escape' && phaseRef.current !== 'idle' && !busyRef.current) {
        e.preventDefault();
        void toggleSessionRef.current();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  const phaseLabel =
    phase === 'speaking'
      ? t.liveSpeechDetected
      : phase === 'listening'
        ? t.liveListening
        : phase === 'thinking'
          ? t.liveThinking
          : phase === 'playing_uz'
            ? t.livePlayingUz
            : phase === 'playing_en'
              ? t.livePlayingEn
              : t.liveSubtitle;

  return (
    <section className="panel live-studio-grid">
      <div className="studio-controls-col">
        <div className="hero-card coach-hero">
          <div className="hero-top">
            <div>
              <h1 className="hero-title">{t.liveTitle}</h1>
              <p className="hero-sub">
                <span className={`phase-dot phase-${phase}`} /> {phaseLabel}
              </p>
            </div>
            <div className="accent-toggle" role="group" aria-label="Accent">
              <button
                type="button"
                className={props.targetAccent === 'US' ? 'pill active' : 'pill'}
                onClick={() => props.onChangeAccent('US')}
              >
                US
              </button>
              <button
                type="button"
                className={props.targetAccent === 'UK' ? 'pill active' : 'pill'}
                onClick={() => props.onChangeAccent('UK')}
              >
                UK
              </button>
            </div>
          </div>

          <div className="growth-strip">
            <span className="cefr-mini-pill">
              {props.user.cefrLevel} · {props.user.cefrScore}/100
            </span>
            <span>💬 {turnCards.length}</span>
            <span>✨ +{upgradesCount}</span>
            <span>✓ {repairsFixedCount}</span>
            <button
              type="button"
              className={fastMode ? 'pill active btn-compact' : 'pill btn-compact'}
              onClick={() => setFastMode((v) => !v)}
              title="Tezkor 2-bosqichli javob rejimi (~2s)"
            >
              {fastMode ? '⚡ ~2s' : 'HD Ovoz'}
            </button>
            <button
              type="button"
              className={showThreadsDrawer ? 'pill active btn-compact' : 'btn-reset-chat'}
              onClick={() => setShowThreadsDrawer((v) => !v)}
            >
              🗂 {t.liveSavedChats} ({threads.length})
            </button>
            {turnCards.length > 0 && (
              <button type="button" className="btn-reset-chat" onClick={resetConversation}>
                + {t.liveResetChat}
              </button>
            )}
          </div>

          {levelUpNotice && (
            <div className="fixed-banner">
              {t.liveLevelUpBanner(levelUpNotice.prev, levelUpNotice.next)}
            </div>
          )}

          {showThreadsDrawer && (
            <div className="threads-drawer">
              {threads.length === 0 ? (
                <p className="threads-empty">{t.liveNoSavedChats}</p>
              ) : (
                <div className="threads-list">
                  {threads.map((item) => {
                    const isActive = item.id === activeThreadId;
                    return (
                      <div
                        key={item.id}
                        className={isActive ? 'thread-item active' : 'thread-item'}
                      >
                        <button
                          type="button"
                          className="thread-main-btn"
                          onClick={() => void handleSelectThread(item.id)}
                        >
                          <div className="thread-top-row">
                            <strong>{item.title}</strong>
                            <span className="thread-cefr">{item.latestCefr}</span>
                          </div>
                          <div className="thread-sub-row">
                            <span>
                              {item.turnsCount} {t.liveTurnsSuffix} · {Math.round(item.avgIntelligibility)}%
                            </span>
                            <span className="thread-resume-lbl">
                              {isActive ? '● Faol' : `${t.liveContinueChat} →`}
                            </span>
                          </div>
                        </button>
                        <button
                          type="button"
                          className="thread-del-btn"
                          title="O‘chirish"
                          onClick={() => void handleDeleteThread(item.id)}
                        >
                          ×
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          <div className="filter-pills context-pills">
            {contextOptions.map((opt) => (
              <button
                key={opt.id}
                type="button"
                className={contextPreset === opt.id ? 'pill active' : 'pill'}
                onClick={() => {
                  setContextPreset(opt.id);
                  resetConversation();
                }}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <input
            type="text"
            className="context-input"
            value={customContext}
            onChange={(e) => setCustomContext(e.target.value)}
            placeholder={t.liveCustomContextPlaceholder}
          />

          <div className="prompt-picker">
            <select
              value={selectedPromptIdx}
              disabled={phase !== 'idle'}
              onChange={(e) => setSelectedPromptIdx(Number(e.target.value))}
            >
              <option value={-1}>{t.liveFreeSpeechOpt}</option>
              {props.sentences.map((s, idx) => (
                <option key={s.id} value={idx}>
                  #{s.id}: {s.text}
                </option>
              ))}
            </select>
          </div>

          <div className="orb-stage">
            <button
              type="button"
              className={`voice-orb phase-${phase}`}
              style={{
                transform:
                  phase === 'listening' || phase === 'speaking'
                    ? `scale(${1 + Math.min(0.22, level * 0.25)})`
                    : undefined,
              }}
              onClick={() => void toggleLiveSession()}
            >
              <span className="orb-inner">
                {phase === 'idle' ? '🎙️' : phase === 'thinking' ? '⏳' : phase.startsWith('playing') ? '🔊' : '●'}
              </span>
            </button>

            <div className="orb-controls">
              <button
                type="button"
                className={phase === 'idle' ? 'btn-primary btn-big' : 'btn-danger btn-big'}
                onClick={() => void toggleLiveSession()}
              >
                {phase === 'idle' ? t.liveStartOrb : t.liveStopOrb}
              </button>
              {(phase === 'listening' || phase === 'speaking') && (
                <button
                  type="button"
                  className="btn-teal btn-big"
                  onClick={() => vadRef.current?.flushNow()}
                >
                  {t.liveSendNow}
                </button>
              )}
            </div>

            <span className="pc-shortcut-hint">⌨️ {t.liveSpaceHint}</span>
          </div>

          <div className="live-text-composer">
            <input
              type="text"
              value={textDraft}
              disabled={phase === 'thinking' || phase.startsWith('playing')}
              placeholder={t.liveTextPlaceholder}
              onChange={(e) => setTextDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void submitTextTurn(textDraft);
                }
              }}
            />
            <button
              type="button"
              className="btn-primary btn-compact"
              disabled={!textDraft.trim() || phase === 'thinking' || phase.startsWith('playing')}
              onClick={() => void submitTextTurn(textDraft)}
            >
              {phase === 'thinking' ? '...' : t.sendMessage}
            </button>
          </div>

          <label className="optin-row">
            <input
              type="checkbox"
              checked={optInDataset}
              onChange={(e) => setOptInDataset(e.target.checked)}
            />
            <span>{t.liveOptInDataset}</span>
          </label>

          {errorMsg && <div className="error-banner">{errorMsg}</div>}
        </div>
      </div>

      <div className="studio-results-col">
        {props.learnerMemory && (
          <button
            type="button"
            className="memory-strip-btn"
            onClick={props.onOpenAccount}
            title={t.memoryTitle}
          >
            <strong>🧠 {t.liveMemoryActiveLabel}</strong>{' '}
            <span>{props.learnerMemory.personaSummary}</span>
          </button>
        )}

        {props.targetVocab.length > 0 && (
          <div className="target-vocab-strip">
            <span className="target-vocab-lbl">🎯 {t.liveTargetVocabTitle}</span>
            <div className="target-vocab-chips">
              {props.targetVocab.map((w) => (
                <button
                  key={w.id}
                  type="button"
                  className={w.usageCountInChat > 0 ? 'vocab-chip used' : 'vocab-chip'}
                  onClick={() => void listenPhrase(w.word)}
                  title={w.meaningLocalized}
                >
                  {w.word} <small>{w.usageCountInChat}/{w.targetUseCount}</small>
                </button>
              ))}
            </div>
          </div>
        )}

        {pendingRepair && (
          <div className="repair-banner">
            <div className="repair-top">
              <strong>🎯 {t.liveRepairTitle}</strong>
              <button
                type="button"
                className="btn-skip-repair"
                onClick={() => setPendingRepair('')}
              >
                {t.liveSkipRepair}
              </button>
            </div>
            <p className="repair-phrase">“{pendingRepair}”</p>
            <button
              type="button"
              className="btn-secondary btn-compact"
              onClick={() => void listenPhrase(pendingRepair)}
            >
              🔊 {pendingRepair}
            </button>
          </div>
        )}

        {expectedText && (
          <div className="sentence-box studio-prompt-card">
            {props.practicePrompt && (
              <div className="repair-top">
                <strong>📚 {props.practicePrompt.word}</strong>
                <button
                  type="button"
                  className="btn-skip-repair"
                  onClick={props.onClearPracticePrompt}
                >
                  ×
                </button>
              </div>
            )}
            <p className="sentence-text">“{expectedText}”</p>
          </div>
        )}

        {!lastTurn && (
          <div className="result-card studio-empty-card">
            <div className="studio-empty-badge">Dual-Voice Studio</div>
            <h3>{t.liveTitle}</h3>
            <p className="hero-sub">{t.liveSubtitle}</p>
            <div className="studio-steps-grid">
              <div className="studio-step-pill">
                <span>01</span>
                <strong>🎙️ {t.liveStartOrb}</strong>
              </div>
              <div className="studio-step-pill">
                <span>02</span>
                <strong>🇺🇿 {t.liveReplayUz}</strong>
              </div>
              <div className="studio-step-pill">
                <span>03</span>
                <strong>🇺🇸 {t.liveReplayEn}</strong>
              </div>
            </div>
          </div>
        )}

      {lastTurn && (
        <div className="result-card">
          {lastTurn.analysis.turn_status === 'fixed_and_continue' && (
            <div className="fixed-banner">{t.liveFixedBanner}</div>
          )}

          {lastTurn.usedLearnedWords && lastTurn.usedLearnedWords.length > 0 && (
            <div className="vocab-used-banner">
              🎯 {t.liveVocabUsedBanner}{' '}
              {lastTurn.usedLearnedWords.map((w) => `${w.word} (${w.usageCountInChat})`).join(', ')}
            </div>
          )}

          <div className="metrics-grid">
            <div className="metric-box highlight">
              <span className="metric-val">{Math.round(lastTurn.analysis.intelligibility_pct)}%</span>
              <span className="metric-lbl">{t.resultIntelligibility}</span>
            </div>
            <div className="metric-box">
              <span className="metric-val">{lastTurn.analysis.estimated_cefr}</span>
              <span className="metric-lbl">{t.resultCefr}</span>
            </div>
            <div className="metric-box">
              <span className="metric-val">{lastTurn.latencyMs}ms</span>
              <span className="metric-lbl">Dual-Voice</span>
            </div>
          </div>

          <p className="summary-text">
            <strong>{t.liveHeardLabel}</strong> “{lastTurn.analysis.heard_transcript}”
          </p>

          {(lastUserAudioUrl ||
            lastTurn.analysis.better_native_variant ||
            lastTurn.analysis.intended_english ||
            lastTurn.analysis.native_demo_phrase) && (
            <div className="voice-compare-bar">
              <span className="voice-compare-title">🎧 {t.compareVoiceTitle}</span>
              <div className="voice-compare-actions">
                {lastUserAudioUrl && (
                  <button
                    type="button"
                    className={
                      playingSampleKey === 'my-voice'
                        ? 'btn-compare btn-compare-my is-playing'
                        : 'btn-compare btn-compare-my'
                    }
                    onClick={() => void playUserTurnAudio(lastUserAudioUrl, 'my-voice')}
                  >
                    ▶ {t.playMyVoice}
                  </button>
                )}
                <button
                  type="button"
                  className={
                    playingSampleKey?.startsWith('1:')
                      ? 'btn-compare is-playing'
                      : 'btn-compare'
                  }
                  onClick={() =>
                    void listenPhrase(
                      lastTurn.analysis.better_native_variant ||
                        lastTurn.analysis.intended_english ||
                        lastTurn.analysis.native_demo_phrase ||
                        lastTurn.analysis.ai_partner_reply,
                      1.0,
                    )
                  }
                >
                  🔊 {t.nativeNormalBtn}
                </button>
                <button
                  type="button"
                  className={
                    playingSampleKey?.startsWith('0.75:')
                      ? 'btn-compare is-playing'
                      : 'btn-compare'
                  }
                  onClick={() =>
                    void listenPhrase(
                      lastTurn.analysis.better_native_variant ||
                        lastTurn.analysis.intended_english ||
                        lastTurn.analysis.native_demo_phrase ||
                        lastTurn.analysis.ai_partner_reply,
                      0.75,
                    )
                  }
                >
                  🐢 {t.nativeSlowBtn}
                </button>
              </div>
            </div>
          )}

          <div className="words-wrap">
            {lastTurn.analysis.words.map((w, idx) => (
              <span key={`${w.word}-${idx}`} className={`word-chip chip-${w.color}`}>
                {w.word} <small>{Math.round(w.score)}</small>
              </span>
            ))}
          </div>

          <p className="summary-text">{lastTurn.analysis.spoken_feedback_localized}</p>

          {lastTurn.analysis.pinpoint_fixes.length > 0 && (
            <div className="pinpoint-box">
              <strong className="pinpoint-title">🎯 {t.livePinpointTitle}</strong>
              <div className="pinpoint-list">
                {lastTurn.analysis.pinpoint_fixes.map((fix, idx) => (
                  <div key={`${fix.word}-${idx}`} className="pinpoint-item">
                    <div className="pinpoint-head">
                      <strong>“{fix.word}”</strong>
                      <span className="pinpoint-part">{fix.wrong_part}</span>
                      <div className="inline-listen-group">
                        <button
                          type="button"
                          className="btn-inline-listen"
                          onClick={() => void listenPhrase(fix.word, 1.0)}
                          title={t.nativeNormalBtn}
                        >
                          🔊
                        </button>
                        <button
                          type="button"
                          className="btn-inline-listen"
                          onClick={() => void listenPhrase(fix.word, 0.75)}
                          title={t.nativeSlowBtn}
                        >
                          🐢 0.75x
                        </button>
                      </div>
                    </div>
                    <p className="pinpoint-fix-text">{fix.how_to_fix_uz}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {lastTurn.analysis.better_native_variant && (
            <div className="upgrade-box">
              <div className="upgrade-head">
                <strong>✨ {t.liveBetterVariant}</strong>
                <div className="inline-listen-group">
                  <button
                    type="button"
                    className="btn-inline-listen"
                    onClick={() => void listenPhrase(lastTurn.analysis.better_native_variant, 1.0)}
                  >
                    🔊 {t.listenExample}
                  </button>
                  <button
                    type="button"
                    className="btn-inline-listen"
                    onClick={() => void listenPhrase(lastTurn.analysis.better_native_variant, 0.75)}
                    title={t.nativeSlowBtn}
                  >
                    🐢 0.75x
                  </button>
                </div>
              </div>
              <p className="upgrade-en">“{lastTurn.analysis.better_native_variant}”</p>
              {lastTurn.analysis.upgrade_reason_uz && (
                <p className="upgrade-why">{lastTurn.analysis.upgrade_reason_uz}</p>
              )}
            </div>
          )}

          {lastTurn.analysis.alternative_variants.length > 0 && (
            <div className="ideas-box">
              <strong className="ideas-title">✨ {t.liveAltVariantsTitle}</strong>
              <div className="ideas-list">
                {lastTurn.analysis.alternative_variants.map((alt, idx) => (
                  <button
                    key={`${alt.style}-${idx}`}
                    type="button"
                    className="idea-chip"
                    onClick={() => void listenPhrase(alt.english)}
                  >
                    <span className="idea-meta">{alt.style} 🔊</span>
                    <span className="idea-en">“{alt.english}”</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {lastTurn.analysis.ai_partner_reply && (
            <div className="partner-reply-box">
              <strong>💬 {t.livePartnerLabel}</strong>
              <p className="partner-reply-text">{lastTurn.analysis.ai_partner_reply}</p>
            </div>
          )}

          {lastTurn.analysis.next_reply_ideas.length > 0 && (
            <div className="ideas-box">
              <strong className="ideas-title">{t.liveNextIdeasTitle}</strong>
              <div className="ideas-list">
                {lastTurn.analysis.next_reply_ideas.map((idea, idx) => (
                  <div key={`${idea.label_localized}-${idx}`} className="idea-card-row">
                    <button
                      type="button"
                      className="idea-chip idea-listen-btn"
                      onClick={() => void listenPhrase(idea.english)}
                      title={t.listenExample}
                    >
                      <span className="idea-meta">
                        {idea.label_localized} · {idea.level} 🔊
                      </span>
                      <span className="idea-en">“{idea.english}”</span>
                    </button>
                    <button
                      type="button"
                      className="btn-teal btn-compact idea-send-btn"
                      disabled={phase === 'thinking' || phase.startsWith('playing')}
                      onClick={() => void submitTextTurn(idea.english)}
                    >
                      {t.liveIdeaSendBtn}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="sentence-actions">
            <button
              type="button"
              className="btn-primary"
              onClick={async () => {
                if (lastTurn.uzbekFeedbackAudioBase64) {
                  await playBase64Audio(
                    lastTurn.uzbekFeedbackAudioBase64,
                    lastTurn.uzbekFeedbackMimeType,
                  );
                  return;
                }
                const speech = await synthesizeUzbekCoachSpeech({
                  token: props.token,
                  text: lastTurn.analysis.spoken_feedback_localized,
                  uiLang: props.uiLang,
                });
                if (speech.audioBase64) {
                  await playBase64Audio(speech.audioBase64, speech.mimeType);
                }
              }}
            >
              🇺🇿 {t.liveReplayUz}
            </button>
            <button
              type="button"
              className="btn-teal"
              onClick={() => void playEnglishDemo(1.0)}
            >
              🇺🇸 {t.liveReplayEn}
            </button>
            <button
              type="button"
              className="btn-secondary"
              onClick={() => void playEnglishDemo(0.75)}
              title={t.nativeSlowBtn}
            >
              🐢 0.75x
            </button>
          </div>
        </div>
      )}

      {turnCards.length > 1 && (
        <div className="result-card">
          <div className="history-list">
            {turnCards.slice(0, -1).map((item) => (
              <div key={item.id} className="history-item">
                <div className="history-user">
                  <span>👤 {item.intendedEnglish || item.heardText}</span>
                  <div className="inline-listen-group">
                    {item.userAudioUrl && (
                      <button
                        type="button"
                        className="btn-inline-listen"
                        onClick={() => void playUserTurnAudio(item.userAudioUrl!, item.id)}
                        title={t.playMyVoice}
                      >
                        ▶
                      </button>
                    )}
                    <small>{item.intelligibilityPct}%</small>
                  </div>
                </div>
                {item.betterVariant && (
                  <div className="history-upgrade">✨ {item.betterVariant}</div>
                )}
                {item.turnStatus !== 'needs_repair' && item.aiReply && (
                  <div className="history-ai">💬 {item.aiReply}</div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
      </div>
    </section>
  );
}

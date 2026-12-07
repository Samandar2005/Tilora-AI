import { useEffect, useRef, useState } from 'react';
import { TRANSLATIONS } from '../i18n/translations.ts';
import {
  ApiError,
  sendLiveVoiceCoachTurn,
  synthesizeSpeechBlob,
  synthesizeUzbekCoachSpeech,
  triggerHaptic,
} from '../lib/apiClient.ts';
import { startHandsFreeVadCapture, type HandsFreeVadController } from '../lib/audioRecorder.ts';
import {
  playAudioBlob,
  playServerTtsOrBrowserFallback,
  speakBrowserText,
} from '../lib/speechFallback.ts';
import type {
  AccentTarget,
  DailyQuota,
  DiagnosticSentence,
  LiveVoiceCoachResponse,
  UiLang,
} from '../types.ts';

interface LiveVoiceCoachProps {
  token: string;
  uiLang: UiLang;
  targetAccent: AccentTarget;
  onChangeAccent: (accent: AccentTarget) => void;
  sentences: DiagnosticSentence[];
  onQuotaUpdated: (q: DailyQuota) => void;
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

interface ConversationTurnItem {
  id: string;
  heardText: string;
  intendedEnglish: string;
  betterVariant: string;
  upgradeReasonUz: string;
  aiReply: string;
  turnStatus: 'needs_repair' | 'fixed_and_continue' | 'continue_chat';
  retryTarget: string;
  intelligibilityPct: number;
  cefr: string;
}

function playBase64Audio(base64: string, mimeType: string): Promise<void> {
  return new Promise((resolve) => {
    const bin = atob(base64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) {
      bytes[i] = bin.charCodeAt(i);
    }
    const blob = new Blob([bytes], { type: mimeType || 'audio/wav' });
    const url = URL.createObjectURL(blob);
    const audio = new Audio(url);
    audio.onended = () => {
      URL.revokeObjectURL(url);
      resolve();
    };
    audio.onerror = () => {
      URL.revokeObjectURL(url);
      resolve();
    };
    void audio.play().catch(() => {
      URL.revokeObjectURL(url);
      resolve();
    });
  });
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
  const [chatHistory, setChatHistory] = useState<Array<{ role: 'user' | 'ai'; text: string }>>([]);
  const [turnCards, setTurnCards] = useState<ConversationTurnItem[]>([]);
  const [lastTurn, setLastTurn] = useState<LiveVoiceCoachResponse | null>(null);
  const [englishReplayBlob, setEnglishReplayBlob] = useState<Blob | null>(null);
  const [upgradesCount, setUpgradesCount] = useState(0);
  const [repairsFixedCount, setRepairsFixedCount] = useState(0);
  const [playingSampleText, setPlayingSampleText] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const vadRef = useRef<HandsFreeVadController | null>(null);
  const busyRef = useRef(false);
  const activeRef = useRef(false);
  const utteranceHandlerRef = useRef<(blob: Blob, sec: number) => Promise<void>>(async () => {});

  const expectedText =
    selectedPromptIdx >= 0 ? props.sentences[selectedPromptIdx]?.text ?? '' : '';

  const contextOptions: Array<{ id: ContextPreset; label: string }> = [
    { id: 'daily_life', label: t.ctxDaily },
    { id: 'introduction', label: t.ctxIntro },
    { id: 'work_it', label: t.ctxWorkIt },
    { id: 'travel_visa', label: t.ctxTravel },
    { id: 'dispatch', label: t.ctxDispatch },
    { id: 'ielts_dtm', label: t.ctxExam },
  ];

  useEffect(() => {
    return () => {
      activeRef.current = false;
      void vadRef.current?.stop();
    };
  }, []);

  const listenPhrase = async (text: string) => {
    if (!text.trim() || playingSampleText === text) return;
    setPlayingSampleText(text);
    try {
      await playServerTtsOrBrowserFallback({
        token: props.token,
        text,
        targetAccent: props.targetAccent,
      });
    } finally {
      setPlayingSampleText(null);
    }
  };

  const resetConversation = () => {
    setChatHistory([]);
    setTurnCards([]);
    setPendingRepair('');
    setLastTurn(null);
    setErrorMsg(null);
  };

  utteranceHandlerRef.current = async (wavBlob: Blob, durationSec: number) => {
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
        audioBlob: wavBlob,
        expectedText: expectedText || undefined,
        conversationContext: fullContext,
        repairTarget: pendingRepair || undefined,
        history: chatHistory,
        activeSpeechSec: durationSec,
        targetAccent: props.targetAccent,
        uiLang: props.uiLang,
        optInDataset,
        skipTts: fastMode,
      });

      const a = res.analysis;
      setLastTurn(res);
      setEnglishReplayBlob(null);
      props.onQuotaUpdated(res.quota);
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
      setChatHistory(nextHistory.slice(-8));

      setTurnCards((prev) => [
        ...prev.slice(-4),
        {
          id: `${Date.now()}-${prev.length}`,
          heardText: a.heard_transcript,
          intendedEnglish: a.intended_english,
          betterVariant: a.better_native_variant,
          upgradeReasonUz: a.upgrade_reason_uz,
          aiReply: a.ai_partner_reply,
          turnStatus: a.turn_status,
          retryTarget: a.retry_target,
          intelligibilityPct: Math.round(a.intelligibility_pct),
          cefr: a.estimated_cefr,
        },
      ]);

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
        setErrorMsg(t.quotaReachedBody);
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
    <section className="panel">
      <div className="hero-card coach-hero">
        <div className="hero-top">
          <div>
            <h1 className="hero-title">{t.liveTitle}</h1>
            <p className="hero-sub">{phaseLabel}</p>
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
          <span>💬 {turnCards.length}</span>
          <span>✨ +{upgradesCount}</span>
          <span>✓ {repairsFixedCount}</span>
          <button
            type="button"
            className={fastMode ? 'pill active btn-compact' : 'pill btn-compact'}
            onClick={() => setFastMode((v) => !v)}
            title="Tezkor 2-bosqichli javob rejimi (~2s)"
          >
            {fastMode ? '⚡ Tezkor (~2s)' : 'HD Ovoz'}
          </button>
          {turnCards.length > 0 && (
            <button type="button" className="btn-reset-chat" onClick={resetConversation}>
              ↺ {t.liveResetChat}
            </button>
          )}
        </div>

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
          <div className="sentence-box">
            <p className="sentence-text">“{expectedText}”</p>
          </div>
        )}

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

      {lastTurn && (
        <div className="result-card">
          {lastTurn.analysis.turn_status === 'fixed_and_continue' && (
            <div className="fixed-banner">{t.liveFixedBanner}</div>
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
                      <button
                        type="button"
                        className="btn-inline-listen"
                        onClick={() => void listenPhrase(fix.word)}
                      >
                        🔊
                      </button>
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
                <button
                  type="button"
                  className="btn-inline-listen"
                  onClick={() => void listenPhrase(lastTurn.analysis.better_native_variant)}
                >
                  🔊 {t.listenExample}
                </button>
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
                  <button
                    key={`${idea.label_localized}-${idx}`}
                    type="button"
                    className="idea-chip"
                    onClick={() => void listenPhrase(idea.english)}
                  >
                    <span className="idea-meta">
                      {idea.label_localized} · {idea.level} 🔊
                    </span>
                    <span className="idea-en">“{idea.english}”</span>
                  </button>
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
              onClick={() => {
                if (lastTurn.englishDemoAudioBase64) {
                  void playBase64Audio(
                    lastTurn.englishDemoAudioBase64,
                    lastTurn.englishDemoMimeType,
                  );
                } else if (englishReplayBlob) {
                  void playAudioBlob(englishReplayBlob);
                } else {
                  const txt =
                    lastTurn.analysis.turn_status === 'needs_repair'
                      ? lastTurn.analysis.retry_target || lastTurn.analysis.native_demo_phrase
                      : lastTurn.analysis.ai_partner_reply || lastTurn.analysis.native_demo_phrase;
                  void listenPhrase(txt);
                }
              }}
            >
              🇺🇸 {t.liveReplayEn}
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
                  <small>{item.intelligibilityPct}%</small>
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
    </section>
  );
}

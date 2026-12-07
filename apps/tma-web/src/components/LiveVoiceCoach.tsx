import { useEffect, useRef, useState } from 'react';
import { TRANSLATIONS } from '../i18n/translations.ts';
import { ApiError, sendLiveVoiceCoachTurn, triggerHaptic } from '../lib/apiClient.ts';
import { startHandsFreeVadCapture, type HandsFreeVadController } from '../lib/audioRecorder.ts';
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
  const [selectedPromptIdx, setSelectedPromptIdx] = useState<number>(-1); // -1 = Free speech
  const [optInDataset, setOptInDataset] = useState(false);
  const [lastTurn, setLastTurn] = useState<LiveVoiceCoachResponse | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const vadRef = useRef<HandsFreeVadController | null>(null);
  const busyRef = useRef(false);
  const activeRef = useRef(false);

  const expectedText =
    selectedPromptIdx >= 0 ? props.sentences[selectedPromptIdx]?.text ?? '' : '';

  useEffect(() => {
    return () => {
      activeRef.current = false;
      void vadRef.current?.stop();
    };
  }, []);

  const handleUtterance = async (wavBlob: Blob, durationSec: number) => {
    if (busyRef.current) return;
    busyRef.current = true;
    vadRef.current?.pause();
    setPhase('thinking');
    setErrorMsg(null);

    try {
      const res = await sendLiveVoiceCoachTurn({
        token: props.token,
        audioBlob: wavBlob,
        expectedText: expectedText || undefined,
        activeSpeechSec: durationSec,
        targetAccent: props.targetAccent,
        uiLang: props.uiLang,
        optInDataset,
      });

      setLastTurn(res);
      props.onQuotaUpdated(res.quota);
      triggerHaptic('success');

      if (res.uzbekFeedbackAudioBase64) {
        setPhase('playing_uz');
        await playBase64Audio(res.uzbekFeedbackAudioBase64, res.uzbekFeedbackMimeType);
      }

      if (res.englishDemoAudioBase64) {
        setPhase('playing_en');
        await playBase64Audio(res.englishDemoAudioBase64, res.englishDemoMimeType);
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
          void handleUtterance(blob, sec);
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
          <p className="summary-text">{lastTurn.analysis.spoken_feedback_localized}</p>

          <div className="words-wrap">
            {lastTurn.analysis.words.map((w, idx) => (
              <span key={`${w.word}-${idx}`} className={`word-chip chip-${w.color}`}>
                {w.word} <small>{Math.round(w.score)}</small>
              </span>
            ))}
          </div>

          <div className="sentence-actions">
            <button
              type="button"
              className="btn-primary"
              onClick={() =>
                void playBase64Audio(
                  lastTurn.uzbekFeedbackAudioBase64,
                  lastTurn.uzbekFeedbackMimeType,
                )
              }
            >
              🇺🇿 {t.liveReplayUz}
            </button>
            <button
              type="button"
              className="btn-teal"
              onClick={() =>
                void playBase64Audio(
                  lastTurn.englishDemoAudioBase64,
                  lastTurn.englishDemoMimeType,
                )
              }
            >
              🇺🇸 {t.liveReplayEn}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

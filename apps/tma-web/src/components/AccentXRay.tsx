import { useEffect, useRef, useState } from 'react';
import { TRANSLATIONS } from '../i18n/translations.ts';
import {
  analyzeAccentAudio,
  ApiError,
  triggerHaptic,
} from '../lib/apiClient.ts';
import {
  playAudioUrl,
  playServerTtsOrBrowserFallback,
  stopActiveAudioPlayback,
} from '../lib/speechFallback.ts';
import { startMicRecording, type ActiveMicSession } from '../lib/audioRecorder.ts';
import type {
  AccentAnalysisResult,
  AccentTarget,
  DailyQuota,
  DiagnosticSentence,
  PhoneticRule,
  UiLang,
  UserProgressSnapshot,
  WordAssessment,
} from '../types.ts';

interface AccentXRayProps {
  token: string;
  uiLang: UiLang;
  targetAccent: AccentTarget;
  onChangeAccent: (accent: AccentTarget) => void;
  sentences: DiagnosticSentence[];
  rules: PhoneticRule[];
  quota: DailyQuota | null;
  onQuotaUpdated: (q: DailyQuota) => void;
  onProgressUpdated?: (p: UserProgressSnapshot) => void;
  onOpenStoryCard: (res: AccentAnalysisResult) => void;
  onOpenWaitlist: () => void;
}

export function AccentXRay(props: AccentXRayProps) {
  const t = TRANSLATIONS[props.uiLang];
  const [sentenceIdx, setSentenceIdx] = useState(0);
  const [recording, setRecording] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [level, setLevel] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [result, setResult] = useState<AccentAnalysisResult | null>(null);
  const [selectedWord, setSelectedWord] = useState<WordAssessment | null>(null);
  const [playingMode, setPlayingMode] = useState<'my' | 'native_1x' | 'native_slow' | null>(null);
  const [userAudioUrl, setUserAudioUrl] = useState<string | null>(null);

  const micRef = useRef<ActiveMicSession | null>(null);
  const userAudioUrlRef = useRef<string | null>(null);

  const replaceUserAudioUrl = (nextUrl: string | null) => {
    if (userAudioUrlRef.current && userAudioUrlRef.current !== nextUrl) {
      URL.revokeObjectURL(userAudioUrlRef.current);
    }
    userAudioUrlRef.current = nextUrl;
    setUserAudioUrl(nextUrl);
  };

  useEffect(() => {
    return () => {
      stopActiveAudioPlayback();
      void micRef.current?.stop();
      if (userAudioUrlRef.current) {
        URL.revokeObjectURL(userAudioUrlRef.current);
        userAudioUrlRef.current = null;
      }
    };
  }, []);
  const sentences = props.sentences.length > 0
    ? props.sentences
    : [
        {
          id: 1,
          domain: 'GENERAL',
          targetRules: [1, 2, 12],
          text: 'I think this weather is rather warm for three months.',
        },
      ];
  const currentSentence = sentences[sentenceIdx % sentences.length];

  const handlePlayNative = async (speed: 1.0 | 0.75 = 1.0) => {
    const mode = speed < 1 ? 'native_slow' : 'native_1x';
    try {
      setPlayingMode(mode);
      setErrorMsg(null);
      await playServerTtsOrBrowserFallback({
        token: props.token,
        text: currentSentence.text,
        targetAccent: props.targetAccent,
        speed,
      });
    } finally {
      setPlayingMode((curr) => (curr === mode ? null : curr));
    }
  };

  const handlePlayWord = async (word: string, speed: 1.0 | 0.75) => {
    const mode = speed < 1 ? 'native_slow' : 'native_1x';
    try {
      setPlayingMode(mode);
      setErrorMsg(null);
      await playServerTtsOrBrowserFallback({
        token: props.token,
        text: word,
        targetAccent: props.targetAccent,
        speed,
      });
    } finally {
      setPlayingMode((curr) => (curr === mode ? null : curr));
    }
  };

  const handlePlayMyVoice = async () => {
    if (!userAudioUrl) return;
    try {
      setPlayingMode('my');
      setErrorMsg(null);
      await playAudioUrl(userAudioUrl);
    } finally {
      setPlayingMode((curr) => (curr === 'my' ? null : curr));
    }
  };

  const handleStartRecord = async () => {
    try {
      stopActiveAudioPlayback();
      replaceUserAudioUrl(null);
      setErrorMsg(null);
      setResult(null);
      setSelectedWord(null);
      triggerHaptic('light');
      const session = await startMicRecording((lvl) => setLevel(lvl));
      micRef.current = session;
      setRecording(true);
    } catch {
      setErrorMsg(t.micPermissionErr);
    }
  };

  const handleStopAndAnalyze = async () => {
    const session = micRef.current;
    if (!session) return;
    micRef.current = null;
    setRecording(false);
    setLevel(0);
    setAnalyzing(true);
    setErrorMsg(null);

    try {
      const { blob } = await session.stop();
      const tempRamUrl = URL.createObjectURL(blob);
      replaceUserAudioUrl(tempRamUrl);
      const res = await analyzeAccentAudio({
        token: props.token,
        audioBlob: blob,
        expectedText: currentSentence.text,
        targetAccent: props.targetAccent,
        uiLang: props.uiLang,
      });
      setResult(res.result);
      props.onQuotaUpdated(res.quota);
      if (res.userProgress) {
        props.onProgressUpdated?.(res.userProgress);
      }
      const firstWeak = res.result.words.find((w) => w.color !== 'green') ?? res.result.words[0] ?? null;
      setSelectedWord(firstWeak);
      triggerHaptic('success');
    } catch (err) {
      triggerHaptic('warning');
      if (err instanceof ApiError && err.status === 429) {
        setErrorMsg(t.quotaReachedBody);
        props.onOpenWaitlist();
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'Tahlil xatosi');
      }
    } finally {
      setAnalyzing(false);
    }
  };

  const selectedRule = selectedWord?.uz_rule_id
    ? props.rules.find((r) => r.id === selectedWord.uz_rule_id)
    : undefined;

  return (
    <section className="panel xray-studio-grid">
      <div className="hero-card">
        <div className="hero-top">
          <div>
            <h1 className="hero-title">{t.xrayTitle}</h1>
            <p className="hero-sub">{t.xraySubtitle}</p>
          </div>
          <div className="accent-toggle" role="group" aria-label="Target Accent">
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

        <div className="sentence-box">
          <div className="sentence-meta">
            <span>
              {t.stepLabel} {(sentenceIdx % sentences.length) + 1}/{sentences.length}
            </span>
            <span className="domain-chip">{currentSentence.domain}</span>
          </div>
          <p className="sentence-text">“{currentSentence.text}”</p>
          <div className="sentence-actions">
            <button
              type="button"
              className="btn-secondary"
              disabled={playingMode !== null || recording}
              onClick={() => void handlePlayNative(1.0)}
            >
              {playingMode === 'native_1x' ? '...' : `🔊 ${t.nativeNormalBtn}`}
            </button>
            <button
              type="button"
              className="btn-secondary btn-slow-pill"
              disabled={playingMode !== null || recording}
              onClick={() => void handlePlayNative(0.75)}
              title={t.nativeSlowBtn}
            >
              {playingMode === 'native_slow' ? '...' : '🐢 0.75x'}
            </button>
            <button
              type="button"
              className="btn-ghost"
              disabled={recording || analyzing}
              onClick={() => {
                stopActiveAudioPlayback();
                replaceUserAudioUrl(null);
                setSentenceIdx((i) => (i + 1) % sentences.length);
                setResult(null);
              }}
            >
              {t.newTestBtn}
            </button>
          </div>
        </div>

        {recording && (
          <div className="wave-meter" aria-live="polite">
            <div className="wave-bars">
              <span style={{ height: `${Math.max(16, level * 42)}px` }} />
              <span style={{ height: `${Math.max(24, level * 58)}px` }} />
              <span style={{ height: `${Math.max(14, level * 36)}px` }} />
            </div>
            <p>{t.recordingHint}</p>
          </div>
        )}

        {analyzing && <div className="status-banner">{t.analyzingHint}</div>}
        {errorMsg && <div className="error-banner">{errorMsg}</div>}

        <div className="record-cta-wrap">
          {!recording ? (
            <button
              type="button"
              className="btn-primary btn-big"
              disabled={analyzing}
              onClick={handleStartRecord}
            >
              {t.startRecord}
            </button>
          ) : (
            <button
              type="button"
              className="btn-danger btn-big"
              onClick={handleStopAndAnalyze}
            >
              {t.stopAnalyze}
            </button>
          )}
        </div>
      </div>

      <div className="xray-results-col">
        {!result && (
          <div className="result-card xray-empty-card">
            <div className="studio-empty-badge">60s Acoustic Scan</div>
            <h3>{t.xrayTitle}</h3>
            <p className="hero-sub">{t.xraySubtitle}</p>
            <div className="xray-feature-list">
              <div className="xray-feature-item">
                <span>🎯</span>
                <span>Top-12 O‘zbek L1 fonetik matritsa</span>
              </div>
              <div className="xray-feature-item">
                <span>📊</span>
                <span>{t.resultIntelligibility} · {t.resultCefr} · {t.resultInfluence}</span>
              </div>
              <div className="xray-feature-item">
                <span>🪪</span>
                <span>{t.createStoryCard}</span>
              </div>
            </div>
          </div>
        )}

        {result && (
        <div className="result-card">
          <div className="metrics-grid">
            <div className="metric-box highlight">
              <span className="metric-val">{Math.round(result.intelligibility_pct)}%</span>
              <span className="metric-lbl">{t.resultIntelligibility}</span>
            </div>
            <div className="metric-box">
              <span className="metric-val">{result.estimated_cefr}</span>
              <span className="metric-lbl">{t.resultCefr}</span>
            </div>
            <div className="metric-box">
              <span className="metric-val">{result.accent_influence}</span>
              <span className="metric-lbl">{t.resultInfluence}</span>
            </div>
          </div>

          <p className="summary-text">{result.summary_localized}</p>

          <div className="voice-compare-bar">
            <span className="voice-compare-title">🎧 {t.compareVoiceTitle}</span>
            <div className="voice-compare-actions">
              {userAudioUrl && (
                <button
                  type="button"
                  className={playingMode === 'my' ? 'btn-compare btn-compare-my is-playing' : 'btn-compare btn-compare-my'}
                  disabled={recording}
                  onClick={() => void handlePlayMyVoice()}
                >
                  ▶ {t.playMyVoice}
                </button>
              )}
              <button
                type="button"
                className={playingMode === 'native_1x' ? 'btn-compare is-playing' : 'btn-compare'}
                disabled={recording}
                onClick={() => void handlePlayNative(1.0)}
              >
                🔊 {t.nativeNormalBtn}
              </button>
              <button
                type="button"
                className={playingMode === 'native_slow' ? 'btn-compare is-playing' : 'btn-compare'}
                disabled={recording}
                onClick={() => void handlePlayNative(0.75)}
              >
                🐢 {t.nativeSlowBtn}
              </button>
            </div>
          </div>

          <p className="helper-label">{t.tapWordHint}</p>

          <div className="words-wrap">
            {result.words.map((w, idx) => (
              <button
                key={`${w.word}-${idx}`}
                type="button"
                className={`word-chip chip-${w.color} ${selectedWord === w ? 'selected' : ''}`}
                onClick={() => setSelectedWord(w)}
              >
                {w.word} <small>{Math.round(w.score)}</small>
              </button>
            ))}
          </div>

          {selectedWord && (
            <div className="coaching-box">
              <div className="coaching-head">
                <strong>{selectedWord.word}</strong>
                <div className="inline-listen-group">
                  {selectedRule && (
                    <span className="rule-badge">
                      #{selectedRule.id} {selectedRule.ipa}
                    </span>
                  )}
                  <button
                    type="button"
                    className="btn-inline-listen"
                    onClick={() => void handlePlayWord(selectedWord.word, 1.0)}
                    title={t.nativeNormalBtn}
                  >
                    🔊
                  </button>
                  <button
                    type="button"
                    className="btn-inline-listen"
                    onClick={() => void handlePlayWord(selectedWord.word, 0.75)}
                    title={t.nativeSlowBtn}
                  >
                    🐢 0.75x
                  </button>
                </div>
              </div>
              <p className="coaching-tip">
                {selectedWord.tip_localized || selectedRule?.tip[props.uiLang]}
              </p>
            </div>
          )}

          <button
            type="button"
            className="btn-teal btn-big"
            onClick={() => props.onOpenStoryCard(result)}
          >
            {t.createStoryCard}
          </button>
        </div>
        )}
      </div>
    </section>
  );
}

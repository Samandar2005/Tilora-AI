import { useEffect, useRef, useState, type ReactNode } from 'react';
import { TRANSLATIONS, type TranslationPack } from '../i18n/translations.ts';
import { analyzeAccentAudio, ApiError, triggerHaptic } from '../lib/apiClient.ts';
import { errorText } from '../lib/errorText.ts';
import { startMicRecording, type ActiveMicSession } from '../lib/audioRecorder.ts';
import { playAudioUrl, stopActiveAudioPlayback } from '../lib/speechFallback.ts';
import { soundName } from '../lib/soundName.ts';
import { useSay, type Say } from '../lib/useSay.ts';
import type {
  AccentAnalysisResult,
  AccentTarget,
  DailyQuota,
  DiagnosticSentence,
  PhonemeStat,
  PhoneticRule,
  UiLang,
  UserProgressSnapshot,
  WordAssessment,
} from '../types.ts';
import { SpokenLine } from './Feedback.tsx';
import { Icon } from './Icon.tsx';
import { Silk, useSilkSignal } from './Silk.tsx';
import { ListenButton } from './ui.tsx';

const FALLBACK_SENTENCE: DiagnosticSentence = {
  id: 1,
  domain: 'GENERAL',
  targetRules: [1, 2, 12],
  text: 'I think this weather is rather warm for three months.',
};

interface SoundsViewProps {
  token: string;
  uiLang: UiLang;
  targetAccent: AccentTarget;
  sentences: DiagnosticSentence[];
  rules: PhoneticRule[];
  stats: PhonemeStat[];
  quota: DailyQuota | null;
  /** Sound to open and scroll to, when the learner came for that one. */
  focusRuleId: number | null;
  accountButton: ReactNode;
  onQuotaUpdated: (q: DailyQuota) => void;
  onProgressUpdated: (p: UserProgressSnapshot) => void;
  onShare: (result: AccentAnalysisResult) => void;
  onOpenWaitlist: () => void;
}

export function SoundsView(props: SoundsViewProps) {
  const t = TRANSLATIONS[props.uiLang];
  const say = useSay(props.token, props.targetAccent);
  const [openRuleId, setOpenRuleId] = useState<number | null>(props.focusRuleId);
  const statByRule = new Map(props.stats.map((s) => [s.ruleId, s]));

  useEffect(() => {
    if (props.focusRuleId === null) return;
    document.getElementById(`sound-${props.focusRuleId}`)?.scrollIntoView({ block: 'center' });
  }, [props.focusRuleId, props.rules.length]);

  return (
    <div className="page">
      <header className="page-head">
        <h1>{t.soundTitle}</h1>
        {props.accountButton}
      </header>

      <ReadingTest {...props} t={t} say={say} />

      <section className="section">
        <h2>{t.soundsTitle}</h2>
        <p className="muted small" style={{ margin: '-8px 0 12px' }}>
          {t.soundsSub}
        </p>
        <ul className="sounds">
          {props.rules.map((rule) => {
            const open = openRuleId === rule.id;
            return (
              <li key={rule.id} id={`sound-${rule.id}`} className="sound">
                <button
                  type="button"
                  aria-expanded={open}
                  onClick={() => setOpenRuleId(open ? null : rule.id)}
                >
                  <span className="ipa">{rule.ipa}</span>
                  <span>{soundName(rule.title[props.uiLang])}</span>
                  <Meter stat={statByRule.get(rule.id)} t={t} />
                </button>
                {open && (
                  <div className="sound-body">
                    <p>{rule.tip[props.uiLang]}</p>
                    <p className="small muted">
                      {t.mistakeLabel}: {rule.commonMistakeUz}
                    </p>
                    <div className="examples">
                      {rule.examples.map((example) => (
                        <button
                          key={example}
                          type="button"
                          className="btn small"
                          lang="en"
                          aria-label={`${t.listen}: ${example}`}
                          onClick={() => void say.say(example, 0.75)}
                        >
                          <Icon name={say.isSaying(example, 0.75) ? 'playing' : 'play'} size={18} />
                          {example}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}

function Meter({ stat, t }: { stat: PhonemeStat | undefined; t: TranslationPack }) {
  if (!stat || stat.attempts === 0) {
    return (
      <span className="meter">
        <span className="visually-hidden">{t.notTested}</span>
        <div />
      </span>
    );
  }
  const score = Math.round(stat.avgScore);
  const tone = score >= 80 ? 'strong' : score >= 60 ? 'mid' : 'weak';
  return (
    <span className={`meter num ${tone}`}>
      {score}%
      <div>
        <div style={{ width: `${score}%` }} />
      </div>
    </span>
  );
}

function ReadingTest(props: SoundsViewProps & { t: TranslationPack; say: Say }) {
  const { t, say } = props;
  const [sentenceIdx, setSentenceIdx] = useState(0);
  const [recording, setRecording] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const signal = useSilkSignal(recording ? 'live' : 'busy');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [result, setResult] = useState<AccentAnalysisResult | null>(null);
  const [picked, setPicked] = useState<WordAssessment | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const micRef = useRef<ActiveMicSession | null>(null);
  const audioUrlRef = useRef<string | null>(null);

  const keepAudio = (next: string | null) => {
    if (audioUrlRef.current) URL.revokeObjectURL(audioUrlRef.current);
    audioUrlRef.current = next;
    setAudioUrl(next);
  };

  useEffect(
    () => () => {
      stopActiveAudioPlayback();
      void micRef.current?.stop();
      if (audioUrlRef.current) URL.revokeObjectURL(audioUrlRef.current);
    },
    [],
  );

  const sentences = props.sentences.length > 0 ? props.sentences : [FALLBACK_SENTENCE];
  const sentence = sentences[sentenceIdx % sentences.length];

  const clear = () => {
    stopActiveAudioPlayback();
    keepAudio(null);
    setResult(null);
    setPicked(null);
    setErrorMsg(null);
  };

  const start = async () => {
    clear();
    try {
      triggerHaptic('light');
      micRef.current = await startMicRecording((level) => {
        signal.level = level;
      });
      setRecording(true);
    } catch {
      setErrorMsg(t.micDenied);
    }
  };

  const finish = async () => {
    const session = micRef.current;
    if (!session) return;
    micRef.current = null;
    setRecording(false);
    setAnalyzing(true);
    try {
      const { blob } = await session.stop();
      keepAudio(URL.createObjectURL(blob));
      const res = await analyzeAccentAudio({
        token: props.token,
        audioBlob: blob,
        expectedText: sentence.text,
        targetAccent: props.targetAccent,
        uiLang: props.uiLang,
      });
      setResult(res.result);
      props.onQuotaUpdated(res.quota);
      if (res.userProgress) props.onProgressUpdated(res.userProgress);
      const weakest = [...res.result.words].sort((a, b) => a.score - b.score)[0];
      setPicked(weakest && weakest.color !== 'green' ? weakest : null);
      triggerHaptic('success');
    } catch (err) {
      triggerHaptic('warning');
      if (err instanceof ApiError && err.status === 429) {
        setErrorMsg(t.quotaReached);
        props.onOpenWaitlist();
      } else {
        setErrorMsg(errorText(err, t));
      }
    } finally {
      setAnalyzing(false);
    }
  };

  const pickedRule = props.rules.find((rule) => rule.id === picked?.uz_rule_id);
  const pickedSound = picked?.sound ? `/${picked.sound.expected}/` : pickedRule?.ipa;
  const pickedTip = picked?.tip_localized || pickedRule?.tip[props.uiLang];
  const testsLeft = props.quota && !props.quota.isPro ? props.quota.accentTestsRemaining : null;

  return (
    <section className="test">
      <div>
        <h2>{result ? t.resultClear(Math.round(result.intelligibility_pct)) : t.testTitle}</h2>
        {result?.summary_localized && <p className="muted">{result.summary_localized}</p>}
      </div>

      <SpokenLine
        className="test-sentence"
        text={sentence.text}
        words={result?.words}
        selected={picked}
        onPick={
          result
            ? (word, text) => {
                setPicked(word);
                void say.say(text.replace(/[^\p{L}\p{N}' -]/gu, ''));
              }
            : undefined
        }
      />

      {picked && (
        <div className="test-coach">
          {pickedSound && <span className="ipa">{pickedSound}</span>}
          <div>
            <strong className="read" lang="en" style={{ fontSize: 20 }}>
              {picked.word}
            </strong>
            {picked.sound && (
              <p>
                <b>{t.heardInstead(picked.sound.expected, picked.sound.heard)}</b>
              </p>
            )}
            {pickedTip && <p>{pickedTip}</p>}
          </div>
          <ListenButton text={picked.word} say={say} t={t} speed={0.75} />
        </div>
      )}
      {result && !picked && <p className="small muted">{t.tapWord}</p>}

      {(recording || analyzing) && (
        <div className="stage">
          <Silk pose="stage" signal={signal} />
        </div>
      )}
      {(recording || analyzing) && (
        <p className="dock-status" role="status">
          {recording ? t.testListening : t.testAnalyzing}
        </p>
      )}
      {errorMsg && (
        <p className="note bad" role="alert">
          {errorMsg}
        </p>
      )}

      <div className="test-actions">
        {recording ? (
          <button type="button" className="btn primary" onClick={() => void finish()}>
            <Icon name="stop" />
            {t.testStop}
          </button>
        ) : (
          <button
            type="button"
            className="btn primary"
            disabled={analyzing}
            onClick={() => void start()}
          >
            {analyzing ? <span className="spinner" /> : <Icon name="mic" />}
            {result ? t.testAgain : t.testStart}
          </button>
        )}
        {!recording && !analyzing && (
          <>
            <button type="button" className="btn" onClick={() => void say.say(sentence.text)}>
              <Icon name={say.isSaying(sentence.text) ? 'playing' : 'play'} size={18} />
              {t.sample}
            </button>
            <button type="button" className="btn" onClick={() => void say.say(sentence.text, 0.75)}>
              <Icon name={say.isSaying(sentence.text, 0.75) ? 'playing' : 'slow'} size={18} />
              {t.sampleSlow}
            </button>
            {audioUrl && result && (
              <button type="button" className="btn" onClick={() => void playAudioUrl(audioUrl)}>
                <Icon name="play" size={18} />
                {t.myVoice}
              </button>
            )}
            {result && (
              <button type="button" className="btn" onClick={() => props.onShare(result)}>
                <Icon name="share" size={18} />
                {t.share}
              </button>
            )}
            <button
              type="button"
              className="btn plain"
              onClick={() => {
                clear();
                setSentenceIdx((i) => i + 1);
              }}
            >
              {t.testAnother}
            </button>
          </>
        )}
      </div>
      {testsLeft !== null && !recording && !analyzing && (
        <p className="small muted">{t.testsLeft(testsLeft)}</p>
      )}
    </section>
  );
}

import { Suspense, useEffect, useRef, useState, type ReactNode } from 'react';
import { TRANSLATIONS, type TranslationPack } from '../i18n/translations.ts';
import { analyzeAccentAudio, ApiError, triggerHaptic } from '../lib/apiClient.ts';
import { errorText } from '../lib/errorText.ts';
import { startMicRecording, type ActiveMicSession } from '../lib/audioRecorder.ts';
import { playAudioUrl, stopActiveAudioPlayback } from '../lib/speechFallback.ts';
import { PAIRS, poseOf, soundName } from '../lib/soundName.ts';
import { split } from '../lib/split.tsx';
import { useSay, type Say } from '../lib/useSay.ts';
import type {
  AccentAnalysisResult,
  AccentTarget,
  CourseStep,
  DailyQuota,
  DiagnosticSentence,
  PhonemeStat,
  PhoneticRule,
  UiLang,
  UserProgressSnapshot,
  WordAssessment,
} from '../types.ts';
import { CountUp } from './CountUp.tsx';
import { SpokenLine } from './Feedback.tsx';
import { Icon } from './Icon.tsx';
import { MelodyPractice } from './MelodyPractice.tsx';
import { Model } from './Model.tsx';
import { Silk, useSilkSignal } from './Silk.tsx';
import { ListenButton } from './ui.tsx';

const SoundCourse = split(() => import('./SoundCourse.tsx').then((m) => m.SoundCourse));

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
  courses: Array<{ ruleId: number; passed: CourseStep[] }>;
  quota: DailyQuota | null;
  /** Sound to open and scroll to, when the learner came for that one. */
  focusRuleId: number | null;
  accountButton: ReactNode;
  onQuotaUpdated: (q: DailyQuota) => void;
  onProgressUpdated: (p: UserProgressSnapshot) => void;
  onShare: (result: AccentAnalysisResult) => void;
  onOpenWaitlist: () => void;
  onCourseProgress: (ruleId: number, passed: CourseStep[]) => void;
  /** Goes on with a question in the talk. */
  onTalk: (question: string) => void;
}

const VOICELESS = new Set(['θ', 'h', 'p', 'f']);

export function SoundsView(props: SoundsViewProps) {
  const t = TRANSLATIONS[props.uiLang];
  const say = useSay(props.token, props.targetAccent);
  const statByRule = new Map(props.stats.map((s) => [s.ruleId, s]));
  const [chosen, setChosen] = useState<number | null>(props.focusRuleId);
  /** One sound of a pair, or both in turn. */
  const [pose, setPose] = useState<number | null>(null);
  const [posing, setPosing] = useState(0);
  /** Where the living mouth is: there is one 3D canvas, and the microphone's silk needs it too. */
  const [stage, setStage] = useState<'studio' | 'advice' | 'silk'>('studio');
  const studioRef = useRef<HTMLElement | null>(null);
  /** The sound whose course is open. */
  const [courseOf, setCourseOf] = useState<number | null>(null);
  const [tuning, setTuning] = useState(false);
  const passedOf = (ruleId: number) =>
    props.courses.find((course) => course.ruleId === ruleId)?.passed ?? [];

  // Until the learner picks one, the mouth shows the sound that needs most practice
  const weakest = [...props.stats]
    .filter((s) => s.attempts > 0 && s.avgScore < 80)
    .sort((x, y) => x.avgScore - y.avgScore)[0];
  const rule = props.rules.find((r) => r.id === (chosen ?? weakest?.ruleId)) ?? props.rules.at(0);

  const show = (ruleId: number, sound?: string) => {
    setChosen(ruleId);
    setPose(poseOf(ruleId, sound));
  };
  const bringToView = () =>
    studioRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });

  useEffect(() => {
    if (props.focusRuleId !== null) studioRef.current?.scrollIntoView({ block: 'start' });
  }, [props.focusRuleId, props.rules.length]);

  const taught = props.rules.find((item) => item.id === courseOf);
  if (taught) {
    return (
      <Suspense>
        <SoundCourse
          token={props.token}
          uiLang={props.uiLang}
          targetAccent={props.targetAccent}
          rule={taught}
          onClose={() => {
            show(taught.id);
            setCourseOf(null);
            requestAnimationFrame(() => studioRef.current?.scrollIntoView({ block: 'start' }));
          }}
          onProgress={props.onCourseProgress}
          onQuotaUpdated={props.onQuotaUpdated}
          onProgressUpdated={props.onProgressUpdated}
          onOpenWaitlist={props.onOpenWaitlist}
          onTalk={props.onTalk}
        />
      </Suspense>
    );
  }

  const pair = rule ? PAIRS[rule.id] : undefined;
  const passed = rule ? passedOf(rule.id) : [];
  const symbol = pair && pose !== null ? pair[pose] : rule?.ipa.replaceAll('/', '');

  return (
    <div className="page">
      <header className="page-head">
        <h1>{t.soundTitle}</h1>
        {props.accountButton}
      </header>

      <ReadingTest
        {...props}
        t={t}
        say={say}
        mouthIsHere={stage === 'advice'}
        micIsTaken={tuning}
        onBusy={(busy) => setStage(busy ? 'silk' : 'studio')}
        onExplain={(ruleId, sound) => {
          show(ruleId, sound);
          setStage('advice');
        }}
      />

      {rule && (
        <section
          ref={studioRef}
          className="section studio"
          aria-label={soundName(rule.title[props.uiLang])}
        >
          <div className="studio-stage">
            <Model
              subject={{ mouth: rule.id, pose }}
              live={stage === 'studio'}
              onPose={setPosing}
            />
            {!pair && (
              <p className="studio-ipa read" key={rule.id}>
                {rule.ipa}
              </p>
            )}
            {symbol && rule.id < 11 && (!pair || pose !== null) && (
              <p className="studio-air">{VOICELESS.has(symbol) ? t.airOnly : t.withVoice}</p>
            )}
            {pair && (
              <div className="studio-pair" role="group" aria-label={rule.ipa}>
                {pair.map((sound, i) => (
                  <button
                    key={sound}
                    type="button"
                    className={pose === null && posing === i ? 'read now' : 'read'}
                    aria-pressed={pose === i}
                    onClick={() => {
                      setPose(pose === i ? null : i);
                      setStage('studio');
                    }}
                  >
                    /{sound}/
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className="studio-text">
            <div className="block-top">
              <h2>{soundName(rule.title[props.uiLang])}</h2>
              <Meter stat={statByRule.get(rule.id)} t={t} />
            </div>
            <p>{rule.tip[props.uiLang]}</p>
            <p className="small muted">
              {t.mistakeLabel}: {rule.commonMistake[props.uiLang]}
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
            <div className="studio-course">
              <button type="button" className="btn primary" onClick={() => setCourseOf(rule.id)}>
                {passed.length === 0
                  ? t.courseStart
                  : passed.length < 5
                    ? t.courseContinue
                    : t.courseRepeat}
                <Icon name="right" size={18} />
              </button>
              <CourseDots passed={passed.length} label={t.coursePassed(passed.length)} />
            </div>
          </div>
        </section>
      )}

      <section className="section">
        <h2>{t.soundsTitle}</h2>
        <p className="muted small" style={{ margin: '-8px 0 12px' }}>
          {t.soundsSub}
        </p>
        <ul className="sound-tiles">
          {props.rules.map((item) => (
            <li key={item.id}>
              <button
                type="button"
                className="sound-tile"
                aria-pressed={item.id === rule?.id}
                aria-label={soundName(item.title[props.uiLang])}
                onClick={() => {
                  show(item.id);
                  setStage('studio');
                  bringToView();
                }}
              >
                <span className="tile-photo">
                  <Model subject={{ mouth: item.id, close: true }} />
                </span>
                <span className="read">{item.ipa}</span>
                <Meter stat={statByRule.get(item.id)} t={t} />
                <CourseDots
                  passed={passedOf(item.id).length}
                  label={t.coursePassed(passedOf(item.id).length)}
                />
              </button>
            </li>
          ))}
        </ul>
      </section>

      <MelodyPractice
        token={props.token}
        targetAccent={props.targetAccent}
        t={t}
        onBusy={setTuning}
      />
    </div>
  );
}

/** Five stitches, one for each step of the course that is passed. */
function CourseDots({ passed, label }: { passed: number; label: string }) {
  return (
    <span className="stitches" role="img" aria-label={label}>
      {[0, 1, 2, 3, 4].map((i) => (
        <i key={i} className={i < passed ? 'on' : undefined} />
      ))}
    </span>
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

function ReadingTest(
  props: SoundsViewProps & {
    t: TranslationPack;
    say: Say;
    /** The living mouth belongs to the advice about the picked word. */
    mouthIsHere: boolean;
    /** Another exercise on the page is recording. */
    micIsTaken: boolean;
    /** The microphone is on or the voice is being checked. */
    onBusy: (busy: boolean) => void;
    /** Shows on the mouth how to say what went wrong. */
    onExplain: (ruleId: number, sound?: string) => void;
  },
) {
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

  const busy = recording || analyzing;
  useEffect(() => props.onBusy(busy), [busy]);

  const pick = (word: WordAssessment | null) => {
    setPicked(word);
    if (word?.uz_rule_id) props.onExplain(word.uz_rule_id, word.sound?.expected);
  };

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
      pick(weakest && weakest.color !== 'green' ? weakest : null);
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
        <h2 className={result ? 'test-score' : undefined}>
          {result ? (
            <CountUp to={Math.round(result.intelligibility_pct)} text={t.resultClear} />
          ) : (
            t.testTitle
          )}
        </h2>
        {result?.summary_localized && <p className="muted">{result.summary_localized}</p>}
      </div>

      <SpokenLine
        key={result ? 'rated' : sentence.id}
        className={result ? 'test-sentence rated' : 'test-sentence'}
        text={sentence.text}
        words={result?.words}
        selected={picked}
        onPick={
          result
            ? (word, text) => {
                pick(word);
                void say.say(text.replace(/[^\p{L}\p{N}' -]/gu, ''));
              }
            : undefined
        }
      />

      {picked && (
        <div className="test-coach">
          {pickedRule && (
            <div className="coach-stage">
              <Model
                subject={{
                  mouth: pickedRule.id,
                  pose: poseOf(pickedRule.id, picked.sound?.expected),
                }}
                live={props.mouthIsHere}
              />
            </div>
          )}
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
            disabled={analyzing || props.micIsTaken}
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

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import '../course.css';
import { TRANSLATIONS, type TranslationPack } from '../i18n/translations.ts';
import {
  ApiError,
  fetchSoundCourse,
  sayInCourse,
  saveCourseStep,
  synthesizeSpeechWithMeta,
  triggerHaptic,
} from '../lib/apiClient.ts';
import { startMicRecording, type ActiveMicSession } from '../lib/audioRecorder.ts';
import { COURSE_STEPS, nextStep, pickSome, quizOf, type QuizRound } from '../lib/course.ts';
import { errorText, micText } from '../lib/errorText.ts';
import { markedParts, plainText } from '../lib/marked.ts';
import { celebrate } from '../lib/motion.ts';
import { PAIRS, soundName } from '../lib/soundName.ts';
import { solidOfSound, symbolOf, thingsOfSound } from '../lib/soundThings.ts';
import { playAudioUrl, playSpeech, stopActiveAudioPlayback } from '../lib/speechFallback.ts';
import { useSay, type Say } from '../lib/useSay.ts';
import type {
  AccentTarget,
  CourseProgress,
  CourseStep,
  CourseTry,
  DailyQuota,
  PhoneticRule,
  RatedWord,
  SoundCourseContent,
  UiLang,
  UserProgressSnapshot,
} from '../types.ts';
import { Icon } from './Icon.tsx';
import { Model } from './Model.tsx';
import { Silk, useSilkSignal } from './Silk.tsx';
import { ListenButton } from './ui.tsx';

interface CourseProps {
  token: string;
  uiLang: UiLang;
  targetAccent: AccentTarget;
  rule: PhoneticRule;
  onClose: () => void;
  onProgress: (ruleId: number, passed: CourseStep[]) => void;
  onQuotaUpdated: (q: DailyQuota) => void;
  onProgressUpdated: (p: UserProgressSnapshot) => void;
  onOpenWaitlist: () => void;
  /** Goes on in the talk with the question of the last step. */
  onTalk: (question: string) => void;
}

/** A course for one sound: hear it, tell it apart, say it in words, in a sentence and in a talk. */
export function SoundCourse(props: CourseProps) {
  const { rule, token } = props;
  const t = TRANSLATIONS[props.uiLang];
  const say = useSay(token, props.targetAccent);
  const [course, setCourse] = useState<SoundCourseContent | null>(null);
  const [passed, setPassed] = useState<CourseStep[]>([]);
  const [step, setStep] = useState<CourseStep>('listen');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const topRef = useRef<HTMLElement | null>(null);

  const load = async () => {
    setErrorMsg(null);
    try {
      const { course: content, progress } = await fetchSoundCourse(token, rule.id);
      setCourse(content);
      setPassed(progress.passed);
      setStep(nextStep(progress.passed));
    } catch (err) {
      setErrorMsg(errorText(err, t));
    }
  };
  useEffect(() => {
    void load();
    window.scrollTo({ top: 0 });
    return stopActiveAudioPlayback;
  }, [rule.id]);

  const update = (progress: CourseProgress) => {
    const finishedNow = progress.passed.length === COURSE_STEPS.length && passed.length < 5;
    setPassed(progress.passed);
    props.onProgress(rule.id, progress.passed);
    if (finishedNow) celebrate(topRef.current);
  };
  const go = (next: CourseStep) => {
    stopActiveAudioPlayback();
    setStep(next);
    window.scrollTo({ top: 0 });
  };
  const goOn = () => {
    const next = COURSE_STEPS[COURSE_STEPS.indexOf(step) + 1];
    if (next) go(next);
    else props.onClose();
  };

  const labels: Record<CourseStep, string> = {
    listen: t.stepListen,
    tell: t.stepTell,
    word: t.stepWord,
    sentence: t.stepSentence,
    talk: t.stepTalk,
  };
  const shared = { ...props, t, say, onDone: update, onNext: goOn };

  return (
    <div className="page course">
      <header className="cardview-top" ref={topRef}>
        <button type="button" className="icon-btn" aria-label={t.back} onClick={props.onClose}>
          <Icon name="back" />
        </button>
        <h1>
          <span className="read">{rule.ipa}</span> {soundName(rule.title[props.uiLang])}
        </h1>
      </header>
      <nav className="course-steps" aria-label={t.courseTitle}>
        {COURSE_STEPS.map((item, i) => (
          <button
            key={item}
            type="button"
            className={passed.includes(item) ? 'passed' : undefined}
            aria-current={step === item ? 'step' : undefined}
            onClick={() => go(item)}
          >
            <i>{passed.includes(item) ? <Icon name="check" size={15} /> : i + 1}</i>
            {labels[item]}
          </button>
        ))}
      </nav>

      {errorMsg && !course && (
        <div className="stack">
          <p className="note bad" role="alert">
            {errorMsg}
          </p>
          <button type="button" className="btn" onClick={() => void load()}>
            <Icon name="refresh" />
            {t.retry}
          </button>
        </div>
      )}
      {!course && !errorMsg && (
        <div className="skeleton" style={{ height: 320 }} role="status" aria-label={t.loading} />
      )}
      {course && step === 'listen' && <ListenStep {...shared} course={course} />}
      {course && step === 'tell' && <TellStep {...shared} course={course} />}
      {course && step === 'word' && <SayStep key="word" {...shared} course={course} step="word" />}
      {course && step === 'sentence' && (
        <SayStep key="sentence" {...shared} course={course} step="sentence" />
      )}
      {course && step === 'talk' && <SayStep key="talk" {...shared} course={course} step="talk" />}
    </div>
  );
}

type StepProps = CourseProps & {
  t: TranslationPack;
  say: Say;
  course: SoundCourseContent;
  onDone: (progress: CourseProgress) => void;
  onNext: () => void;
};

const PAIRS_AT_ONCE = 5;

/** The sound’s own word, the advice, and pairs of words that differ only in this sound. */
function ListenStep(props: StepProps) {
  const { t, rule, course } = props;
  const [playing, setPlaying] = useState<[pair: number, side: 0 | 1] | null>(null);
  const [heardAll, setHeardAll] = useState(false);
  const running = useRef(0);
  const pairs = course.pairs.slice(0, PAIRS_AT_ONCE);
  const voice = { token: props.token, targetAccent: props.targetAccent };
  useEffect(() => () => void (running.current = -1), []);

  const play = async (pair: number, side: 0 | 1) => {
    setPlaying([pair, side]);
    await playSpeech({ ...voice, text: pairs[pair][side], speed: 1 });
    setPlaying((now) => (now?.[0] === pair && now[1] === side ? null : now));
  };
  const playAll = async () => {
    const run = ++running.current;
    for (let i = 0; i < pairs.length; i += 1) {
      // The next pair is fetched while this one is being said
      for (const text of pairs[i + 1] ?? [])
        void synthesizeSpeechWithMeta({ ...voice, text }).catch(() => undefined);
      for (const side of [0, 1] as const) {
        if (running.current !== run) return;
        await play(i, side);
        await new Promise((r) => setTimeout(r, side === 0 ? 180 : 420));
      }
    }
    if (running.current !== run) return;
    setHeardAll(true);
    saveCourseStep(props.token, rule.id, 'listen', 100).then(props.onDone, () => undefined);
  };
  const stop = () => {
    running.current += 1;
    stopActiveAudioPlayback();
    setPlaying(null);
  };
  // While a pair is heard, the word for the side that is being said is shown
  const side = PAIRS[rule.id] && playing ? playing[1] : 0;

  return (
    <>
      <div className="course-window">
        <Model subject={{ solid: solidOfSound(rule.id, side) }} live />
        <div className="course-word">
          <span className="read">{symbolOf(rule, side)}</span>
          <Marked text={(thingsOfSound(rule.id)[side] ?? thingsOfSound(rule.id)[0]).word} />
        </div>
      </div>
      <p>{rule.tip[props.uiLang]}</p>
      <ul className="pairs">
        {pairs.map((pair, i) => (
          <li key={pair.join()}>
            {pair.map((word, side) => (
              <button
                key={word}
                type="button"
                lang="en"
                className={playing?.[0] === i && playing[1] === side ? 'read now' : 'read'}
                aria-label={`${t.listen}: ${word}`}
                onClick={() => {
                  running.current += 1;
                  void play(i, side as 0 | 1);
                }}
              >
                {word}
              </button>
            ))}
          </li>
        ))}
      </ul>
      <div className="course-foot near">
        {heardAll ? (
          <button type="button" className="btn primary block" onClick={props.onNext}>
            {t.courseNext(t.stepTell)}
          </button>
        ) : (
          <button
            type="button"
            className="btn primary block"
            onClick={playing ? stop : () => void playAll()}
          >
            <Icon name={playing ? 'stop' : 'play'} />
            {playing ? t.stop : t.pairsPlay}
          </button>
        )}
      </div>
    </>
  );
}

const ROUNDS = 8;

/** One of two words is said, by a different person each time: which was it? */
function TellStep(props: StepProps) {
  const { t, rule, course } = props;
  const [rounds, setRounds] = useState<QuizRound[]>(() => quizOf(course.pairs, ROUNDS));
  const [at, setAt] = useState(0);
  const [answer, setAnswer] = useState<0 | 1 | null>(null);
  const [right, setRight] = useState(0);
  const [heard, setHeard] = useState(false);
  const [playing, setPlaying] = useState(false);
  const signal = useSilkSignal(playing ? 'play' : 'idle');
  const boxRef = useRef<HTMLDivElement | null>(null);
  const round = rounds[at];
  const voiceOf = (item: QuizRound, side: 0 | 1) => ({
    token: props.token,
    targetAccent: props.targetAccent,
    text: item.pair[side],
    speaker: item.speaker,
  });

  const play = async (item: QuizRound, side = item.said) => {
    setPlaying(true);
    await playSpeech(voiceOf(item, side));
    setPlaying(false);
    setHeard(true);
  };
  useEffect(() => {
    const following = rounds[at + 1];
    if (following)
      void synthesizeSpeechWithMeta(voiceOf(following, following.said)).catch(() => undefined);
    // The first word waits for a tap: browsers let no sound out before one
    if (at > 0 && round) void play(round);
  }, [at, rounds]);

  const next = () => {
    setAnswer(null);
    setHeard(false);
    setAt((i) => i + 1);
  };
  const choose = (side: 0 | 1) => {
    if (!round || answer !== null || !heard) return;
    const isRight = side === round.said;
    setAnswer(side);
    triggerHaptic(isRight ? 'light' : 'warning');
    const total = right + (isRight ? 1 : 0);
    setRight(total);
    if (at === rounds.length - 1) {
      const score = (total / rounds.length) * 100;
      saveCourseStep(props.token, rule.id, 'tell', score).then(props.onDone, () => undefined);
    }
    if (isRight) setTimeout(next, 850);
    else void play(round, side).then(() => play(round, round.said)); // hear both again
  };
  const again = () => {
    setRounds(quizOf(course.pairs, ROUNDS));
    setAt(0);
    setRight(0);
    setAnswer(null);
    setHeard(false);
  };

  const keyRef = useRef<(e: KeyboardEvent) => void>(() => undefined);
  keyRef.current = (e) => {
    if (e.target instanceof Element && e.target.closest('button') && e.code === 'Space') return;
    if (e.code === 'Space' && round) {
      e.preventDefault();
      if (answer !== null) next();
      else void play(round);
    } else if (e.key === '1' || e.key === '2') choose(e.key === '1' ? 0 : 1);
  };
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => keyRef.current(e);
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const isPassed = right / rounds.length >= 0.75;
  useEffect(() => {
    if (!round && isPassed) celebrate(boxRef.current);
  }, [round, isPassed]);

  if (!round) {
    return (
      <>
        <div className="course-result" ref={boxRef}>
          <p className="course-score num">
            {right}/{rounds.length}
          </p>
          <p>{isPassed ? t.tellGood : t.tellMore}</p>
        </div>
        <div className="course-foot">
          <button
            type="button"
            className={isPassed ? 'btn primary block' : 'btn block'}
            onClick={props.onNext}
          >
            {t.courseNext(t.stepWord)}
          </button>
          <button
            type="button"
            className={isPassed ? 'btn block' : 'btn primary block'}
            onClick={again}
          >
            <Icon name="refresh" />
            {t.courseAgain}
          </button>
        </div>
      </>
    );
  }
  return (
    <>
      <div className="tell-head">
        <h2>{t.tellAsk}</h2>
        <span className="small muted num">{t.reviewLeft(at + 1, rounds.length)}</span>
      </div>
      <div className="stage tall">
        <Silk pose="stage" signal={signal} />
        <button
          type="button"
          className="mic"
          aria-label={t.listen}
          onClick={() => void play(round)}
        >
          <Icon name={playing ? 'playing' : 'play'} size={32} />
        </button>
      </div>
      <div className="tell-choices" role="group" aria-label={t.tellAsk}>
        {round.pair.map((word, side) => {
          const isRight = side === round.said;
          const shown = answer !== null && (isRight ? ' right' : side === answer ? ' wrong' : '');
          return (
            <button
              key={word}
              type="button"
              lang="en"
              className={`read${shown || ''}`}
              disabled={!heard}
              aria-pressed={answer === side}
              onClick={() =>
                answer === null ? choose(side as 0 | 1) : void play(round, side as 0 | 1)
              }
            >
              {word}
              {answer !== null && (isRight || side === answer) && (
                <Icon name={isRight ? 'check' : 'close'} size={22} />
              )}
            </button>
          );
        })}
      </div>
      <p className="course-hint" role="status">
        {answer === null
          ? heard
            ? t.tellChoose
            : t.tellPlay
          : answer === round.said
            ? t.tellRight
            : t.tellWrong(round.pair[round.said])}
      </p>
      {answer !== null && answer !== round.said && (
        <div className="course-foot near">
          <button type="button" className="btn primary block" onClick={next}>
            {t.goOn}
          </button>
        </div>
      )}
    </>
  );
}

const WORDS_AT_ONCE = 5;
const MAX_RECORDING_MS = { word: 18_000, sentence: 15_000, talk: 28_000 } as const;

/** Says words, a sentence, or an answer of one's own, and sees how the sound came out. */
function SayStep(props: StepProps & { step: 'word' | 'sentence' | 'talk' }) {
  const { t, rule, course, say, step } = props;
  const list = { word: course.words, sentence: course.sentences, talk: course.questions }[step];
  const [items, setItems] = useState(() =>
    pickSome(list.length, step === 'word' ? WORDS_AT_ONCE : 1),
  );
  const [phase, setPhase] = useState<'idle' | 'recording' | 'checking'>('idle');
  const [result, setResult] = useState<CourseTry | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [picked, setPicked] = useState<RatedWord | null>(null);
  const [weakest, setWeakest] = useState<RatedWord | null>(null);
  const [voiceUrl, setVoiceUrl] = useState<string | null>(null);
  const signal = useSilkSignal(
    phase === 'recording' ? 'live' : phase === 'checking' ? 'busy' : 'idle',
  );
  const micRef = useRef<ActiveMicSession | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const scoreRef = useRef<HTMLParagraphElement | null>(null);
  const urlRef = useRef<string | null>(null);

  const keepVoice = (clip: Blob | null) => {
    if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    urlRef.current = clip && URL.createObjectURL(clip);
    setVoiceUrl(urlRef.current);
  };
  useEffect(
    () => () => {
      clearTimeout(timer.current);
      void micRef.current?.stop();
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    },
    [],
  );

  const finish = async () => {
    const session = micRef.current;
    if (!session) return;
    micRef.current = null;
    clearTimeout(timer.current);
    setPhase('checking');
    try {
      const { blob } = await session.stop();
      keepVoice(blob);
      const res = await sayInCourse(props.token, rule.id, { step, items, audio: blob });
      setResult(res);
      const missed = res.words
        .filter((word) => word.score !== null && word.score < 80)
        .sort((a, b) => (a.score ?? 0) - (b.score ?? 0))[0];
      setWeakest(missed ?? null);
      setPicked(missed ?? null);
      props.onQuotaUpdated(res.quota);
      if (res.userProgress) props.onProgressUpdated(res.userProgress);
      props.onDone(res.progress);
      triggerHaptic(res.isPassed ? 'success' : 'warning');
      requestAnimationFrame(() => {
        scoreRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        if (res.isPassed) celebrate(scoreRef.current);
      });
    } catch (err) {
      triggerHaptic('warning');
      if (err instanceof ApiError && err.status === 429) {
        setErrorMsg(t.voiceUsedUp);
        props.onOpenWaitlist();
      } else {
        setErrorMsg(errorText(err, t));
      }
    } finally {
      setPhase('idle');
    }
  };
  const start = async () => {
    stopActiveAudioPlayback();
    setResult(null);
    setPicked(null);
    setErrorMsg(null);
    try {
      triggerHaptic('light');
      micRef.current = await startMicRecording((level) => {
        signal.level = level;
      });
      setPhase('recording');
      timer.current = setTimeout(() => void finish(), MAX_RECORDING_MS[step]);
    } catch {
      setErrorMsg(micText(t));
    }
  };
  const change = () => {
    setItems((now) => pickSome(list.length, now.length, now));
    setResult(null);
    setPicked(null);
    setErrorMsg(null);
  };

  const ratings = new Map(result?.words.map((word) => [keyOf(word.word), word]));
  const rated = (marked: string): RatedWord | undefined =>
    plainText(marked)
      .split(/\s+/)
      .map((word) => ratings.get(keyOf(word)))
      .find((word) => word && word.score !== null);
  const isLast = step === 'talk';

  return (
    <>
      <p className="course-ask">
        {{ word: t.askWords, sentence: t.askSentence, talk: t.askTalk }[step]}
      </p>

      {step === 'word' && (
        <ul className="course-words">
          {items.map((item) => {
            const rating = rated(list[item]);
            return (
              <li key={item} className={rating ? toneOf(rating) : undefined}>
                <Marked text={list[item]} />
                {rating && rating.score !== null && (
                  <span className="num small">
                    {rating.heard && <b>/{rating.heard}/</b>} {rating.score}%
                  </span>
                )}
                <ListenButton text={plainText(list[item])} say={say} t={t} speed={0.75} />
              </li>
            );
          })}
        </ul>
      )}
      {step === 'sentence' && (
        <div className="course-line">
          {result ? (
            <RatedLine
              text={plainText(list[items[0]])}
              result={result}
              picked={picked}
              onPick={setPicked}
            />
          ) : (
            <Marked text={list[items[0]]} className="test-sentence" />
          )}
          <ListenButton text={plainText(list[items[0]])} say={say} t={t} />
        </div>
      )}
      {step === 'talk' && (
        <>
          <div className="course-line">
            <p className="read test-sentence" lang="en">
              {list[items[0]]}
            </p>
            <ListenButton text={list[items[0]]} say={say} t={t} />
          </div>
          {result ? (
            <RatedLine
              text={result.heard}
              result={result}
              picked={picked}
              onPick={setPicked}
              said
            />
          ) : (
            <p className="small muted">
              {t.useThese}{' '}
              <span className="read course-use" lang="en">
                {course.words.slice(0, 4).map(plainText).join(', ')}
              </span>
            </p>
          )}
        </>
      )}

      {result && (
        <div className="course-result" aria-live="polite">
          <p ref={scoreRef} className="course-score num">
            {result.score === null ? '–' : `${result.score}%`}
          </p>
          <p>
            {result.score === null
              ? t.soundMissing(rule.ipa)
              : !result.isPassed
                ? t.soundMore
                : weakest
                  ? t.soundAlmost(weakest.word)
                  : t.soundGood}
          </p>
        </div>
      )}
      {result && picked && (
        <div className="test-coach">
          <div>
            <strong className="read" lang="en" style={{ fontSize: 20 }}>
              {picked.word}
            </strong>
            {picked.heard && (
              <p>
                <b>{t.heardAs(picked.heard)}</b>
              </p>
            )}
            <p>{rule.tip[props.uiLang]}</p>
          </div>
          <ListenButton text={picked.word} say={say} t={t} speed={0.75} />
        </div>
      )}
      {errorMsg && (
        <p className="note bad" role="alert">
          {errorMsg}
        </p>
      )}

      {!result && (
        <>
          <div className="stage tall">
            <Silk pose="stage" signal={signal} />
            <button
              type="button"
              className="mic"
              aria-label={phase === 'recording' ? t.testStop : t.testStart}
              disabled={phase === 'checking'}
              onClick={() => void (phase === 'recording' ? finish() : start())}
            >
              {phase === 'checking' ? (
                <span className="spinner" />
              ) : (
                <Icon name={phase === 'recording' ? 'send' : 'mic'} size={32} />
              )}
            </button>
          </div>
          <p className="course-hint" role="status">
            {phase === 'recording'
              ? t.dockTapStop
              : phase === 'checking'
                ? t.testAnalyzing
                : t.tapAndSay}
          </p>
        </>
      )}
      <div className="course-foot">
        {result && (
          <>
            <button
              type="button"
              className={result.isPassed ? 'btn primary block' : 'btn block'}
              onClick={isLast ? () => props.onTalk(list[items[0]]) : props.onNext}
            >
              {isLast ? <Icon name="talk" /> : null}
              {isLast ? t.goOnTalking : t.courseNext(step === 'word' ? t.stepSentence : t.stepTalk)}
            </button>
            <button
              type="button"
              className={result.isPassed ? 'btn block' : 'btn primary block'}
              onClick={() => void start()}
            >
              <Icon name="mic" />
              {t.courseAgain}
            </button>
          </>
        )}
        {phase === 'idle' && (
          <div className="course-more">
            {voiceUrl && result && (
              <button
                type="button"
                className="btn plain"
                onClick={() => void playAudioUrl(voiceUrl)}
              >
                <Icon name="play" size={18} />
                {t.myVoice}
              </button>
            )}
            <button type="button" className="btn plain" onClick={change}>
              <Icon name="refresh" size={18} />
              {{ word: t.otherWords, sentence: t.testAnother, talk: t.otherQuestion }[step]}
            </button>
          </div>
        )}
      </div>
    </>
  );
}

const keyOf = (word: string) => word.toLowerCase().replace(/[^\p{L}']/gu, '');
const toneOf = ({ score }: RatedWord): string =>
  score === null ? '' : score >= 80 ? 'green' : score >= 60 ? 'yellow' : 'red';

/** English text whose letters with the sound stand out. */
function Marked({ text, className = '' }: { text: string; className?: string }): ReactNode {
  return (
    <p className={`read marked ${className}`} lang="en">
      {markedParts(text).map((part, i) =>
        part.hot ? <mark key={i}>{part.text}</mark> : <span key={i}>{part.text}</span>,
      )}
    </p>
  );
}

/** What was said, with the words that have the sound marked by how it came out. */
function RatedLine(props: {
  text: string;
  result: CourseTry;
  picked: RatedWord | null;
  onPick: (word: RatedWord) => void;
  said?: boolean;
}) {
  let from = 0;
  return (
    <p className={`read rated ${props.said ? 'course-said' : 'test-sentence'}`} lang="en">
      {props.text.split(/\s+/).map((text, i) => {
        const at = props.result.words.findIndex(
          (word, idx) => idx >= from && keyOf(word.word) === keyOf(text),
        );
        if (at >= 0) from = at + 1;
        const word = at >= 0 ? props.result.words[at] : null;
        return (
          <span key={i} style={{ '--i': i } as CSSProperties}>
            {i > 0 && ' '}
            {word && word.score !== null ? (
              <button
                type="button"
                className={`w ${toneOf(word)}`}
                aria-pressed={props.picked === word}
                onClick={() => props.onPick(word)}
              >
                {text}
              </button>
            ) : (
              <span className="w">{text}</span>
            )}
          </span>
        );
      })}
    </p>
  );
}

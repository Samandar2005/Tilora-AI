import { useEffect, useRef, useState, type CSSProperties } from 'react';
import '../exam.css';
import { TRANSLATIONS, type TranslationPack } from '../i18n/translations.ts';
import { ApiError, finishExam, startExam, triggerHaptic } from '../lib/apiClient.ts';
import { openMicrophone, type Microphone } from '../lib/audioRecorder.ts';
import { errorText, micText } from '../lib/errorText.ts';
import { AnswerPost, beep, clock, Examiner, examTitle, nextTask, partIntro } from '../lib/exam.ts';
import { moveTo } from '../lib/motion.ts';
import type { PictureName } from '../lib/pictures.ts';
import { stopActiveAudioPlayback } from '../lib/speechFallback.ts';
import type {
  AccentTarget,
  DailyQuota,
  ExamAttempt,
  ExamKind,
  ExamTask,
  UiLang,
  UserProgressSnapshot,
} from '../types.ts';
import { ExamReportView } from './ExamReport.tsx';
import { Icon } from './Icon.tsx';
import { Model } from './Model.tsx';
import { Silk, useSilkSignal } from './Silk.tsx';
import { Sheet } from './ui.tsx';

interface ExamViewProps {
  token: string;
  kind: ExamKind;
  uiLang: UiLang;
  targetAccent: AccentTarget;
  /** An exam that was interrupted and can be continued. */
  isContinued: boolean;
  onQuotaUpdated: (q: DailyQuota) => void;
  onProgressUpdated: (p: UserProgressSnapshot) => void;
  onOpenWaitlist: () => void;
  onBack: () => void;
}

/** Each exam has an examiner with a voice of their own. */
const EXAMINERS = { MULTILEVEL: 'woman2', IELTS: 'man', LEVEL: 'woman' } as const;

/** A whole exam: rules and microphone, the questions against the clock, then the report. */
export function ExamView(props: ExamViewProps) {
  const [exam, setExam] = useState<ExamAttempt | null>(null);
  const [mic, setMic] = useState<Microphone | null>(null);
  const micRef = useRef<Microphone | null>(null);
  micRef.current = mic;
  useEffect(() => () => void micRef.current?.close(), []);

  if (exam?.report) {
    return <ExamReportView exam={exam} fresh {...props} />;
  }
  if (exam && mic) {
    return (
      <ExamRoom
        {...props}
        exam={exam}
        mic={mic}
        onFinished={(done, progress) => {
          void mic.close();
          moveTo(() => setExam(done));
          if (progress) props.onProgressUpdated(progress);
        }}
      />
    );
  }
  return (
    <ExamDoor
      {...props}
      onReady={(started, microphone) => {
        setMic(microphone);
        moveTo(() => setExam(started));
      }}
    />
  );
}

/** Rules and a microphone check. The exam itself is opened by the last button here. */
function ExamDoor(
  props: ExamViewProps & { onReady: (exam: ExamAttempt, mic: Microphone) => void },
) {
  const t = TRANSLATIONS[props.uiLang];
  const [mic, setMic] = useState<Microphone | null>(null);
  const [heard, setHeard] = useState(false);
  const [starting, setStarting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const signal = useSilkSignal(mic ? 'live' : 'idle');
  const loud = useRef(0);
  const kept = useRef<Microphone | null>(null);
  useEffect(() => () => void kept.current?.close(), []);

  const checkMic = async () => {
    setErrorMsg(null);
    try {
      const opened = await openMicrophone((level) => {
        signal.level = level;
        if (level > 0.12) loud.current += 1;
        if (loud.current === 4) setHeard(true);
      });
      kept.current = opened;
      setMic(opened);
    } catch {
      setErrorMsg(micText(t));
    }
  };

  const begin = async () => {
    if (!mic) return;
    setStarting(true);
    setErrorMsg(null);
    try {
      const { exam, quota } = await startExam(props.token, props.kind);
      props.onQuotaUpdated(quota);
      kept.current = null; // it belongs to the exam now
      mic.onLevel = null;
      props.onReady(exam, mic);
    } catch (err) {
      setStarting(false);
      if (err instanceof ApiError && err.status === 429) {
        setErrorMsg(t.examTomorrow);
        props.onOpenWaitlist();
      } else {
        setErrorMsg(errorText(err, t));
      }
    }
  };

  const isLevelTest = props.kind === 'LEVEL';
  const thing = ({ MULTILEVEL: 'diploma', IELTS: 'headset', LEVEL: 'scales' } as const)[props.kind];
  return (
    <section className="page exam-door">
      <header className="page-head">
        <button type="button" className="icon-btn" aria-label={t.back} onClick={props.onBack}>
          <Icon name="back" />
        </button>
        <h1>{examTitle(props.kind, t)}</h1>
      </header>
      <div className="exam-door-window">
        <Model subject={{ solid: thing }} />
        <Silk pose="stage" signal={signal} />
      </div>
      <ul className="exam-rules">
        {[
          ...(isLevelTest ? [t.levelIntro] : []),
          t.examRuleQuiet,
          t.examRuleTime,
          ...(isLevelTest ? [] : [t.examRuleOnce, t.examRuleScore]),
          t.examRuleVoice,
        ].map((rule) => (
          <li key={rule}>{rule}</li>
        ))}
      </ul>
      {errorMsg && (
        <p className="note bad" role="alert">
          {errorMsg}
        </p>
      )}
      <p className="exam-mic" role="status">
        {mic && (heard ? t.examMicOk : t.examMicSay)}
      </p>
      {mic ? (
        <button
          type="button"
          className="btn primary block"
          disabled={!heard || starting}
          onClick={() => void begin()}
        >
          {starting && <span className="spinner" />}
          {props.isContinued ? t.examContinue : isLevelTest ? t.levelStart : t.examStart}
        </button>
      ) : (
        <button type="button" className="btn primary block" onClick={() => void checkMic()}>
          <Icon name="mic" />
          {t.examMicCheck}
        </button>
      )}
    </section>
  );
}

type Stage = 'part' | 'ask' | 'prepare' | 'answer' | 'sending' | 'marking' | 'stuck';

function ExamRoom(
  props: ExamViewProps & {
    exam: ExamAttempt;
    mic: Microphone;
    onFinished: (exam: ExamAttempt, progress: UserProgressSnapshot | null) => void;
  },
) {
  const { exam, mic } = props;
  const { tasks } = exam;
  const t = TRANSLATIONS[props.uiLang];
  const [index, setIndex] = useState(() => nextTask(exam));
  const [stage, setStage] = useState<Stage>(() => (nextTask(exam) < 0 ? 'marking' : 'part'));
  const [leaving, setLeaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [, redraw] = useState(0);
  const examiner = useRef(
    new Examiner(props.token, props.targetAccent, EXAMINERS[props.exam.kind]),
  ).current;
  const post = useRef(AnswerPost.to(props.token, exam.id, () => redraw((n) => n + 1))).current;
  const signal = useSilkSignal(
    stage === 'answer' ? 'live' : ['ask', 'sending', 'marking'].includes(stage) ? 'busy' : 'idle',
  );
  const mounted = useRef(true);
  const task: ExamTask | undefined = tasks[index];

  useEffect(() => {
    mounted.current = true;
    mic.onLevel = (level) => {
      signal.level = level;
    };
    const lock = keepAwake();
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => {
      mounted.current = false;
      stopActiveAudioPlayback();
      window.removeEventListener('beforeunload', warn);
      void lock.then((release) => release());
    };
  }, [mic, signal]);

  // Each stage does its work and moves on by itself
  useEffect(() => {
    if (!task && stage !== 'marking' && stage !== 'sending' && stage !== 'stuck') return;
    let current = true;
    const run = async () => {
      if (stage === 'part') {
        examiner.fetchAhead(task);
        examiner.fetchAhead(tasks[index + 1]);
      } else if (stage === 'ask' && task) {
        examiner.fetchAhead(tasks[index + 1]);
        await examiner.ask(task);
        if (current) setStage(task.prepSec > 0 ? 'prepare' : 'answer');
      } else if (stage === 'answer') {
        await beep();
        if (!current) return;
        mic.start();
        triggerHaptic('light');
      } else if (stage === 'sending' || stage === 'marking') {
        try {
          await post.settle();
          if (!current) return;
          setStage('marking');
          const done = await finishExam(props.token, exam.id);
          if (mounted.current) props.onFinished(done.exam, done.userProgress);
        } catch (err) {
          if (!mounted.current) return;
          const isMarking = post.progress.sent === post.progress.all;
          const isSilent = err instanceof ApiError && err.code === 'EXAM_NO_SPEECH';
          setProblem(isSilent ? t.examNoSpeech : isMarking ? t.examMarkFailed : t.examSendFailed);
          setStage('stuck');
        }
      }
    };
    void run();
    return () => {
      current = false;
    };
    // `marking` follows `sending` inside one run and must not start a second one
  }, [index, stage === 'marking' ? 'sending' : stage]);

  const goOn = () => {
    const following = tasks[index + 1];
    if (!following) {
      setStage('sending');
      return;
    }
    const change = () => {
      setIndex(index + 1);
      setStage(following.part === task?.part ? 'ask' : 'part');
    };
    if (following.part === task?.part) change();
    else moveTo(change);
  };

  const finishAnswer = () => {
    if (stage !== 'answer' || !task) return;
    const clip = mic.stop();
    if (clip) post.add(task.id, clip);
    goOn();
  };

  const before = tasks[index - 1];
  const wasSilent = before && post.wasSilent(before.id);
  const isAsking = stage === 'ask' || stage === 'prepare' || stage === 'answer';

  return (
    <section className="exam-room" aria-label={t.examHall}>
      <header className="exam-top">
        <button
          type="button"
          className="icon-btn"
          aria-label={t.examLeaveGo}
          onClick={() => setLeaving(true)}
        >
          <Icon name="close" />
        </button>
        <ol className="exam-steps" aria-hidden="true">
          {tasks.map((item, i) => (
            <li
              key={item.id}
              className={
                i < index || !task || stage === 'sending' ? 'past' : i === index ? 'now' : ''
              }
              data-first={item.part !== tasks[i - 1]?.part || undefined}
            />
          ))}
        </ol>
        <span className="num" role="status">
          {task ? `${index + 1}/${tasks.length}` : ''}
        </span>
      </header>

      {stage === 'part' && task ? (
        <div className="exam-part" key={`part-${task.part}`}>
          <p className="exam-part-number">
            {exam.kind === 'LEVEL' ? t.levelTest : t.examPart(task.part)}
          </p>
          <p>{partIntro(exam.kind, task.part, t)}</p>
          {wasSilent && <p className="note bad">{t.examNotHeard}</p>}
        </div>
      ) : isAsking && task ? (
        <div className="exam-sheet" key={task.id}>
          <Question task={task} t={t} />
          {wasSilent && <p className="note bad">{t.examNotHeard}</p>}
        </div>
      ) : (
        <div className="exam-part" key="end">
          {stage === 'stuck' ? (
            <p className="note bad" role="alert">
              {problem}
            </p>
          ) : (
            <p role="status">
              {post.progress.sent < post.progress.all
                ? t.examSending(post.progress.sent, post.progress.all)
                : t.examMarking}
            </p>
          )}
        </div>
      )}

      <div className="exam-dock">
        <Silk pose="stage" signal={signal} />
        {isAsking && task ? (
          <div className="exam-dock-inner">
            {stage === 'ask' ? (
              <p className="exam-state" role="status">
                <Icon name="playing" size={22} />
                {t.examListening}
              </p>
            ) : (
              <Timer
                key={`${task.id}-${stage}`}
                seconds={stage === 'prepare' ? task.prepSec : task.answerSec}
                label={stage === 'prepare' ? t.examPrepare : t.examSpeak}
                isSpeaking={stage === 'answer'}
                onEnd={() => (stage === 'prepare' ? setStage('answer') : finishAnswer())}
              />
            )}
            {stage === 'prepare' && (
              <button type="button" className="btn" onClick={() => setStage('answer')}>
                {t.examReady}
              </button>
            )}
            {stage === 'answer' && (
              <button type="button" className="btn" onClick={finishAnswer}>
                <Icon name="check" />
                {t.examDone}
              </button>
            )}
          </div>
        ) : (
          <div className="exam-dock-one">
            {stage === 'part' ? (
              <button type="button" className="btn" onClick={() => setStage('ask')}>
                {t.examPartGo}
              </button>
            ) : stage === 'stuck' ? (
              <button
                type="button"
                className="btn"
                onClick={() => {
                  post.retry();
                  setStage('sending');
                }}
              >
                <Icon name="refresh" />
                {t.retry}
              </button>
            ) : (
              <span className="spinner" />
            )}
          </div>
        )}
      </div>

      {leaving && (
        <Sheet title={t.examLeaveTitle} closeLabel={t.close} onClose={() => setLeaving(false)}>
          <p>{t.examLeaveText}</p>
          <div className="stack" style={{ marginTop: 18 }}>
            <button type="button" className="btn primary block" onClick={() => setLeaving(false)}>
              {t.examLeaveStay}
            </button>
            <button type="button" className="btn plain block" onClick={props.onBack}>
              {t.examLeaveGo}
            </button>
          </div>
        </Sheet>
      )}
    </section>
  );
}

function Question({ task, t }: { task: ExamTask; t: TranslationPack }) {
  return (
    <>
      {task.pictures && (
        <div className={task.pictures.length > 1 ? 'exam-pictures two' : 'exam-pictures'}>
          {task.pictures.map((picture) => (
            <figure key={picture.id} role="img" aria-label={picture.shows}>
              <Model subject={{ picture: picture.id as PictureName }} />
              {/* Shown only where the picture itself cannot be drawn */}
              <figcaption lang="en">{picture.shows}</figcaption>
            </figure>
          ))}
        </div>
      )}
      <h1 className="read" lang="en">
        {task.question}
      </h1>
      {task.points && (
        <ul className="exam-points read" lang="en">
          {task.points.map((point) => (
            <li key={point}>{point}</li>
          ))}
        </ul>
      )}
      {task.arguments && (
        <div className="exam-sides" lang="en">
          {(
            [
              ['for', t.examFor, task.arguments.for],
              ['against', t.examAgainst, task.arguments.against],
            ] as const
          ).map(([side, title, points]) => (
            <div key={side} className={side}>
              <h2>{title}</h2>
              <ul className="read">
                {points.map((point) => (
                  <li key={point}>{point}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </>
  );
}

/** Counts down on the clock, not on ticks: a phone that slept still ends in time. */
function Timer(props: { seconds: number; label: string; isSpeaking: boolean; onEnd: () => void }) {
  const [left, setLeft] = useState(props.seconds);
  const onEnd = useRef(props.onEnd);
  onEnd.current = props.onEnd;
  useEffect(() => {
    const until = performance.now() + props.seconds * 1000;
    const timer = window.setInterval(() => {
      const rest = (until - performance.now()) / 1000;
      setLeft(rest);
      if (rest <= 0) {
        window.clearInterval(timer);
        onEnd.current();
      }
    }, 200);
    return () => window.clearInterval(timer);
  }, [props.seconds]);

  return (
    <div
      className={props.isSpeaking ? 'exam-timer speaking' : 'exam-timer'}
      style={{ '--sec': `${props.seconds}s` } as CSSProperties}
      data-hurry={left <= 10 || undefined}
    >
      <p className="exam-state">
        {props.isSpeaking && <i aria-hidden="true" />}
        {props.label}
      </p>
      <p className="exam-clock num" role="timer">
        {clock(left)}
      </p>
      <div className="exam-thread" aria-hidden="true">
        <div />
      </div>
    </div>
  );
}

/** Keeps the screen on while the learner thinks. Returns how to let it sleep again. */
async function keepAwake(): Promise<() => void> {
  try {
    const lock = await navigator.wakeLock.request('screen');
    return () => void lock.release().catch(() => undefined);
  } catch {
    return () => undefined; // not allowed, or an older browser
  }
}

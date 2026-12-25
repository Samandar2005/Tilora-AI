import { useEffect, useRef, useState } from 'react';
import '../teacher.css';
import type { TranslationPack } from '../i18n/translations.ts';
import { ApiError, sendHomeworkAnswer, triggerHaptic } from '../lib/apiClient.ts';
import { startMicRecording, type ActiveMicSession } from '../lib/audioRecorder.ts';
import { errorText, micText } from '../lib/errorText.ts';
import { clock } from '../lib/exam.ts';
import { celebrate } from '../lib/motion.ts';
import { stopActiveAudioPlayback } from '../lib/speechFallback.ts';
import { useSay } from '../lib/useSay.ts';
import type {
  AccentTarget,
  DailyQuota,
  HomeworkItem,
  SpokenHomework,
  UserProgressSnapshot,
} from '../types.ts';
import { MistakeCard } from './Correction.tsx';
import { Icon } from './Icon.tsx';
import { Marks } from './Marks.tsx';
import { Silk, useSilkSignal } from './Silk.tsx';
import { ListenButton, Sheet } from './ui.tsx';

const LONGEST_SEC = 120;
/** The API allows as many. */
const MAX_ATTEMPTS = 5;

/** Answering a teacher's question aloud, and the mark that comes back at once. */
export function HomeworkSpeak(props: {
  token: string;
  homework: HomeworkItem;
  targetAccent: AccentTarget;
  t: TranslationPack;
  onClose: () => void;
  onDone: () => void;
  onQuotaUpdated: (q: DailyQuota) => void;
  onProgressUpdated: (p: UserProgressSnapshot) => void;
}) {
  const { t, homework } = props;
  const say = useSay(props.token, props.targetAccent);
  const [state, setState] = useState<'idle' | 'recording' | 'checking'>('idle');
  const [seconds, setSeconds] = useState(0);
  const [best, setBest] = useState(homework.result);
  /** The marked answer on the screen: the best one so far, or the one just given. */
  const [shown, setShown] = useState<{ score: number; detail: SpokenHomework } | null>(
    best?.detail ? { score: best.score, detail: best.detail } : null,
  );
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const signal = useSilkSignal(
    state === 'recording' ? 'live' : state === 'checking' ? 'busy' : 'idle',
  );
  const micRef = useRef<ActiveMicSession | null>(null);
  const scoreRef = useRef<HTMLParagraphElement | null>(null);
  const canTry = !(homework.isLate && best) && (best?.attempts ?? 0) < MAX_ATTEMPTS;
  useEffect(() => () => void micRef.current?.stop(), []);

  const finish = async () => {
    const session = micRef.current;
    if (!session) return;
    micRef.current = null;
    setState('checking');
    try {
      const { blob } = await session.stop();
      const res = await sendHomeworkAnswer(props.token, homework.id, blob);
      setShown(res);
      setBest(res.result);
      props.onQuotaUpdated(res.quota);
      if (res.userProgress) props.onProgressUpdated(res.userProgress);
      props.onDone();
      triggerHaptic('success');
      requestAnimationFrame(() => celebrate(scoreRef.current));
    } catch (err) {
      triggerHaptic('warning');
      setErrorMsg(
        err instanceof ApiError && err.status === 429 ? t.voiceUsedUp : errorText(err, t),
      );
    } finally {
      setState('idle');
    }
  };
  const finishRef = useRef(finish);
  finishRef.current = finish;
  useEffect(() => {
    if (state !== 'recording') return;
    const start = performance.now();
    const timer = setInterval(() => {
      const passed = Math.floor((performance.now() - start) / 1000);
      setSeconds(passed);
      if (passed >= LONGEST_SEC) void finishRef.current();
    }, 250);
    return () => clearInterval(timer);
  }, [state]);

  const start = async () => {
    stopActiveAudioPlayback();
    setShown(null);
    setErrorMsg(null);
    setSeconds(0);
    try {
      micRef.current = await startMicRecording((level) => {
        signal.level = level;
      });
      setState('recording');
    } catch {
      setErrorMsg(micText(t));
    }
  };

  return (
    <Sheet title={t.homeworkTitle} closeLabel={t.close} onClose={props.onClose}>
      <div className="phrase homework-question">
        <p className="read" lang="en">
          {homework.title}
        </p>
        <ListenButton text={homework.title} say={say} t={t} />
      </div>
      <p className="muted">
        {homework.note ? `${homework.teacherName}: ${homework.note}` : t.hwAnswerHow}
      </p>

      {shown ? (
        <>
          <div className="homework-score">
            <p ref={scoreRef} className="num">
              {shown.score}
            </p>
            <p>{shown.detail.comment}</p>
          </div>
          <Marks detail={shown.detail} t={t} />
          <p className="read homework-said" lang="en">
            {shown.detail.transcript}
          </p>
          {shown.detail.mistakes.map((mistake) => (
            <MistakeCard key={mistake.said} token={props.token} t={t} say={say} mistake={mistake} />
          ))}
        </>
      ) : (
        <>
          <div className="stage">
            <Silk pose="stage" signal={signal} />
            <button
              type="button"
              className="mic"
              aria-label={state === 'recording' ? t.testStop : t.hwAnswer}
              disabled={state === 'checking'}
              onClick={() => void (state === 'recording' ? finish() : start())}
            >
              {state === 'checking' ? (
                <span className="spinner" />
              ) : (
                <Icon name={state === 'recording' ? 'send' : 'mic'} size={32} />
              )}
            </button>
          </div>
          <p className="dock-status" role="status">
            {state === 'recording'
              ? `${clock(LONGEST_SEC - seconds)} · ${t.dockTapStop}`
              : state === 'checking'
                ? t.hwMarking
                : t.tapAndSay}
          </p>
        </>
      )}
      {errorMsg && (
        <p className="note bad" role="alert">
          {errorMsg}
        </p>
      )}
      {best && best.score !== shown?.score && <p className="small muted">{t.hwBest(best.score)}</p>}
      {shown && !canTry && (
        <p className="small muted">{homework.isLate ? t.errHomeworkClosed : t.errNoAttempts}</p>
      )}
      {shown && canTry && (
        <button type="button" className="btn block" onClick={() => void start()}>
          <Icon name="mic" />
          {t.courseAgain}
        </button>
      )}
    </Sheet>
  );
}

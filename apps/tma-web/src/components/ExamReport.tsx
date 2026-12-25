import { useEffect, useRef, type CSSProperties } from 'react';
import '../exam.css';
import { TRANSLATIONS } from '../i18n/translations.ts';
import { examTitle, marksOf, nextCertificate, paceOf, TOP_SCORE } from '../lib/exam.ts';
import { celebrate } from '../lib/motion.ts';
import { dayText } from '../lib/profileHelpers.ts';
import { useSay } from '../lib/useSay.ts';
import type { AccentTarget, ExamAttempt, ExamKind, UiLang } from '../types.ts';
import { CountUp } from './CountUp.tsx';
import { Icon } from './Icon.tsx';
import { Silk } from './Silk.tsx';
import { ListenButton } from './ui.tsx';

/** Where each level begins on the scale of an exam. */
const SCALE_MARKS: Partial<Record<ExamKind, Array<[string, number]>>> = {
  MULTILEVEL: [
    ['B1', 38],
    ['B2', 51],
    ['C1', 65],
  ],
  LEVEL: [
    ['A2', 25],
    ['B1', 43],
    ['B2', 63],
    ['C1', 79],
    ['C2', 92],
  ],
};

export function ExamReportView(props: {
  token: string;
  exam: ExamAttempt;
  uiLang: UiLang;
  targetAccent: AccentTarget;
  /** Straight after the exam, not opened from the list. */
  fresh?: boolean;
  onBack: () => void;
}) {
  const { exam } = props;
  const t = TRANSLATIONS[props.uiLang];
  const say = useSay(props.token, props.targetAccent);
  const heroRef = useRef<HTMLDivElement | null>(null);
  const report = exam.report;
  const isCertificate = exam.kind === 'MULTILEVEL';
  const isLevelTest = exam.kind === 'LEVEL';
  const isGood = Boolean(
    report && (isLevelTest || report.certificate || (exam.kind === 'IELTS' && report.score >= 5.5)),
  );

  useEffect(() => {
    window.scrollTo({ top: 0 });
    if (!props.fresh || !isGood) return;
    const moment = window.setTimeout(() => celebrate(heroRef.current), 900);
    return () => window.clearTimeout(moment);
  }, []);

  if (!report) return null;
  const next = isCertificate ? nextCertificate(report.score) : null;
  const { pace } = report;
  const paceText = {
    slow: t.paceSlow,
    fine: t.paceFine,
    fast: t.paceFast,
  };
  const minutes = (sec: number) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;

  return (
    <section className="page exam-report">
      <header className="page-head">
        <button type="button" className="icon-btn" aria-label={t.back} onClick={props.onBack}>
          <Icon name="back" />
        </button>
        <div>
          <h1>{isLevelTest ? t.levelTest : t.examReport}</h1>
          <p>
            {!isLevelTest && `${examTitle(exam.kind, t)} · `}
            {dayText(exam.finishedAt ?? exam.startedAt, props.uiLang)}
          </p>
        </div>
      </header>

      <div className="exam-hero" ref={heroRef}>
        <div className="hero-cloth">
          <Silk pose="ribbon" unroll={props.fresh} />
        </div>
        <div className="exam-hero-body">
          {isLevelTest ? (
            <>
              <strong className="exam-score">{report.cefr}</strong>
              <span>{t.levelResult}</span>
              <b />
            </>
          ) : (
            <>
              <strong className="exam-score num">
                {Number.isInteger(report.score) ? (
                  <CountUp to={report.score} text={String} />
                ) : (
                  report.score.toFixed(1)
                )}
              </strong>
              <span>{isCertificate ? t.examOf75 : t.examBand}</span>
              <b>{isCertificate ? (report.certificate ?? t.examBelowB1) : report.cefr}</b>
            </>
          )}
          <div className="exam-scale" aria-hidden="true">
            <div style={{ '--to': report.score / TOP_SCORE[exam.kind] } as CSSProperties} />
            {(SCALE_MARKS[exam.kind] ?? []).map(([level, from]) => (
              <span key={level} style={{ left: `${(from / TOP_SCORE[exam.kind]) * 100}%` }}>
                {level}
              </span>
            ))}
          </div>
          {next && <p>{t.examToNext(next.level, next.points)}</p>}
        </div>
      </div>
      <p className="small muted">
        {isLevelTest ? t.levelNote : isCertificate ? t.examEstimate : t.examEstimateIelts}
      </p>

      <p className="exam-summary">{report.summary}</p>

      <div className="exam-columns">
        {!isLevelTest && (
          <section className="section">
            <h2>{isCertificate ? t.examPartsTitle : t.examCriteriaTitle}</h2>
            <ul className="exam-marks-list">
              {marksOf(report, t).map((mark) => (
                <li key={mark.label}>
                  <span>{mark.label}</span>
                  <b className="num">
                    {mark.value ?? '—'}
                    <small>/{mark.max}</small>
                  </b>
                  <div className="meter" aria-hidden="true">
                    <div>
                      <div style={{ transform: `scaleX(${(mark.value ?? 0) / mark.max})` }} />
                    </div>
                  </div>
                </li>
              ))}
            </ul>
            {report.clarityPct === null && <p className="small muted">{t.examPronNotRated}</p>}
          </section>
        )}

        <section className="section">
          <h2>{t.examPace}</h2>
          <dl className="exam-pace">
            <div>
              <dt>{t.paceWpm}</dt>
              <dd className="num">{pace.wordsPerMin ?? '—'}</dd>
            </div>
            <div>
              <dt>{t.pacePauses}</dt>
              <dd className="num">{pace.longPauses}</dd>
            </div>
            <div>
              <dt>{t.paceTalk}</dt>
              <dd className="num">
                {minutes(pace.talkSec)}
                <small>/{minutes(pace.allowedSec)}</small>
              </dd>
            </div>
          </dl>
          {pace.wordsPerMin !== null && (
            <p className="small muted">{paceText[paceOf(pace.wordsPerMin)]}</p>
          )}
        </section>
      </div>

      {report.improve.length > 0 && (
        <section className="section">
          <h2>{t.examImprove}</h2>
          <ol className="exam-improve">
            {report.improve.map((item) => (
              <li key={item.title}>
                <strong>{item.title}</strong>
                <p>{item.advice}</p>
              </li>
            ))}
          </ol>
        </section>
      )}

      {report.strong.length > 0 && (
        <section className="section">
          <h2>{t.examStrong}</h2>
          <ul className="exam-strong">
            {report.strong.map((item) => (
              <li key={item}>
                <Icon name="check" size={18} />
                {item}
              </li>
            ))}
          </ul>
        </section>
      )}

      {report.mistakes.length > 0 && (
        <section className="section">
          <h2>{t.examMistakes}</h2>
          <ul className="exam-mistakes">
            {report.mistakes.map((mistake) => (
              <li key={mistake.said}>
                <p className="read" lang="en">
                  <s>{mistake.said}</s>
                </p>
                <div>
                  <p className="read" lang="en">
                    {mistake.correct}
                  </p>
                  <ListenButton text={mistake.correct} say={say} t={t} />
                </div>
                <p className="small muted">{mistake.why}</p>
              </li>
            ))}
          </ul>
        </section>
      )}

      {report.better && (
        <section className="section">
          <h2>{t.examBetter}</h2>
          <div className="exam-better">
            <p className="small muted" lang="en">
              {exam.tasks.find((task) => task.id === report.better?.taskId)?.question}
            </p>
            <p className="read" lang="en">
              {report.better.text}
            </p>
            <ListenButton text={report.better.text.slice(0, 480)} say={say} t={t} />
          </div>
        </section>
      )}

      <section className="section">
        <h2>{t.examAnswers}</h2>
        <div className="exam-answers">
          {exam.tasks.map((task, index) => {
            const answer = exam.answers.find((item) => item.taskId === task.id);
            return (
              <details key={task.id}>
                <summary>
                  <span className="muted num">{isLevelTest ? index + 1 : task.part}</span>
                  <span lang="en">{task.question}</span>
                  <Icon name="down" size={18} />
                </summary>
                {answer?.transcript ? (
                  <>
                    <p className="read" lang="en">
                      {answer.transcript}
                    </p>
                    <p className="small muted num">
                      {minutes(Math.round(answer.rhythm?.talkSec ?? answer.seconds))} /{' '}
                      {minutes(task.answerSec)}
                      {answer.rhythm?.wordsPerMin &&
                        ` · ${t.paceWpm}: ${answer.rhythm.wordsPerMin}`}
                    </p>
                  </>
                ) : (
                  <p className="muted">{t.examNoAnswer}</p>
                )}
              </details>
            );
          })}
        </div>
      </section>
    </section>
  );
}

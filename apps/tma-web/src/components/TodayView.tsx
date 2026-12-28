import { useEffect, useState, type ReactNode } from 'react';
import { TRANSLATIONS, type TranslationPack } from '../i18n/translations.ts';
import { fetchChatThreads } from '../lib/apiClient.ts';
import { dayText, LEARNING_GOALS } from '../lib/profileHelpers.ts';
import { soundName } from '../lib/soundName.ts';
import { solidOfSound } from '../lib/soundThings.ts';
import { readStored, writeStored } from '../lib/storage.ts';
import { isRunning } from '../lib/talkAge.ts';
import type {
  ChatThreadSummary,
  DailyVocabPayload,
  DayPlan,
  ExamKind,
  HomeworkItem,
  PhonemeStat,
  PhoneticRule,
  PlanStep,
  ScenarioItem,
  TeachingGroup,
  UiLang,
  UserProfile,
  WeekReport,
} from '../types.ts';
import { CountUp } from './CountUp.tsx';
import { HomeworkList } from './HomeworkList.tsx';
import { Icon } from './Icon.tsx';
import { Model, type Subject } from './Model.tsx';
import { Silk } from './Silk.tsx';
import { WeekCard } from './WeekCard.tsx';

/** Lower edge of every CEFR level on the 0..100 score, as the API calculates it. */
const LEVEL_STARTS = [
  ['A1', 0],
  ['A2', 25],
  ['B1', 43],
  ['B2', 63],
  ['C1', 79],
  ['C2', 92],
] as const;

/** The parts of the page settle in one after another when the app opens, not on every return. */
let firstVisit = true;

/** The part of the partner's last line the learner has to answer. */
export function openQuestion(line: string): string {
  const sentences: string[] = line.match(/[^.!?]+[.!?]+/g) ?? [line];
  const questions = sentences.filter((s) => s.trim().endsWith('?'));
  return (questions.at(-1) ?? sentences.at(-1) ?? line).trim();
}

export function LevelScale({ level, score }: { level: string; score: number }) {
  const at = Math.max(3, Math.min(97, score));
  return (
    <div className="scale" role="img" aria-label={`${level}, ${Math.round(score)} / 100`}>
      <div className="scale-fill" style={{ width: `${at}%` }} />
      <span className="scale-here" style={{ left: `${at}%` }}>
        {level}
      </span>
      {LEVEL_STARTS.map(([name, start]) => (
        <span key={name} className="scale-tick" style={{ left: `${start}%` }}>
          {name}
        </span>
      ))}
    </div>
  );
}

/** What the page offers when the plan could not be loaded. */
const WITHOUT_PLAN: PlanStep[] = (['words', 'sound', 'talk'] as const).map((kind) => ({
  kind,
  done: false,
}));

/** How many days are left. The plan of the day follows this date. */
function ExamDay(props: {
  t: TranslationPack;
  uiLang: UiLang;
  plan: DayPlan | null | undefined;
  onPick: (examDate: string | null) => void;
}) {
  const { t, plan } = props;
  const [draft, setDraft] = useState('');
  if (!plan) return null;
  if (plan.exam) {
    return (
      <section className="block">
        <div className="block-top">
          <h2>{t.dayTitle}</h2>
          <span className="small muted">
            {dayText(`${plan.exam.date}T07:00:00Z`, props.uiLang)}
          </span>
        </div>
        <p className="day-left">
          {plan.exam.daysLeft > 0 && <strong className="num">{plan.exam.daysLeft}</strong>}
          {t.dayLeft(plan.exam.daysLeft)}
        </p>
        <button
          type="button"
          className="btn plain small"
          style={{ margin: '8px 0 -8px -10px' }}
          onClick={() => props.onPick(null)}
        >
          {t.dayRemove}
        </button>
      </section>
    );
  }
  return (
    <section className="block">
      <h2 style={{ fontSize: 15 }}>{t.dayTitle}</h2>
      <p className="small muted" style={{ marginTop: 4 }}>
        {t.dayAsk}
      </p>
      <form
        className="day-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (draft) props.onPick(draft);
        }}
      >
        <input
          type="date"
          aria-label={t.dayTitle}
          min={plan.dateKey}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
        />
        <button type="submit" className="btn" disabled={!draft}>
          {t.save}
        </button>
      </form>
    </section>
  );
}

export function TodayView(props: {
  token: string;
  user: UserProfile;
  uiLang: UiLang;
  /** `undefined` until it has arrived, `null` when it could not be loaded. */
  plan: DayPlan | null | undefined;
  week: WeekReport | null;
  vocab: DailyVocabPayload | null;
  rules: PhoneticRule[];
  stats: PhonemeStat[];
  scenarios: ScenarioItem[];
  /** Homework of the student's groups. */
  homework: HomeworkItem[];
  /** The groups of a teacher. */
  teaching: TeachingGroup[];
  accountButton: ReactNode;
  /** The page is on screen again: what was done elsewhere has to be ticked off. */
  onShown: () => void;
  onTalk: () => void;
  /** Opens the Uzbek companion. */
  onMate: () => void;
  onReview: (deck: 'words' | 'mistakes') => void;
  onOpenSounds: (ruleId?: number) => void;
  onOpenExam: (kind: ExamKind) => void;
  onPickGoal: (goal: string) => void;
  onPickDay: (examDate: string | null) => void;
  onOpenHomework: (item: HomeworkItem) => void;
  onOpenTeacher: () => void;
}) {
  const t = TRANSLATIONS[props.uiLang];
  const { user } = props;
  const [lastTalk, setLastTalk] = useState<ChatThreadSummary | null>(null);
  const [arriving] = useState(firstVisit);
  const goalKey = `tilora_goal_chosen_${user.id}`;
  const [askGoal, setAskGoal] = useState(
    () => user.sessionsCount === 0 && readStored(goalKey) === null,
  );

  useEffect(() => {
    firstVisit = false;
    props.onShown();
  }, []);

  useEffect(() => {
    let mounted = true;
    fetchChatThreads(props.token, 'live_coach').then(
      ([last]) => mounted && setLastTalk(last && isRunning(last) ? last : null),
      () => undefined, // The page is useful without it
    );
    return () => {
      mounted = false;
    };
  }, [props.token]);

  const soundOf = (ruleId: number | undefined) => {
    const rule = props.rules.find((item) => item.id === ruleId);
    return rule && soundName(rule.title[props.uiLang]);
  };
  /** Picture, words and destination of a step. The API only names its kind. */
  const show = (step: PlanStep) => {
    const count =
      step.kind === 'words' ? (props.vocab?.stats.dueTodayCount ?? step.count) : step.count;
    const sound = soundOf(step.ruleId);
    const looks: Record<
      PlanStep['kind'],
      { picture: Subject; title: string; todo: string; done: string; onOpen: () => void }
    > = {
      level: {
        picture: { solid: 'scales' },
        title: t.planLevel,
        todo: t.planLevelTodo,
        done: t.planLevelDone,
        onOpen: () => props.onOpenExam('LEVEL'),
      },
      mistakes: {
        picture: { solid: 'notebook' },
        title: t.planMistakes,
        todo: t.planMistakesTodo(count ?? 1),
        done: t.planMistakesDone,
        onOpen: () => props.onReview('mistakes'),
      },
      words: {
        picture: { solid: 'deck' },
        title: t.planWords,
        todo: t.planWordsTodo(count || 1),
        done: t.planWordsDone,
        onOpen: () => props.onReview('words'),
      },
      sound: {
        picture: { solid: solidOfSound(step.ruleId ?? 1) },
        title: t.planSound,
        todo: sound ? t.planSoundWeak(sound) : t.planSoundTodo,
        done: t.planSoundDone,
        onOpen: () => props.onOpenSounds(step.ruleId),
      },
      talk: {
        picture: { solid: 'bubbles' },
        title: t.planTalk,
        todo: t.planTalkTodo,
        done: t.planTalkDone,
        onOpen: props.onTalk,
      },
      exam: {
        picture: { solid: step.exam === 'IELTS' ? 'headset' : 'diploma' },
        title: t.examHall,
        todo: step.exam === 'IELTS' ? t.examIelts : t.examCertificate,
        done: t.planExamDone,
        onOpen: () => props.onOpenExam(step.exam ?? 'MULTILEVEL'),
      },
    };
    return looks[step.kind];
  };
  const steps: PlanStep[] | undefined = props.plan === null ? WITHOUT_PLAN : props.plan?.steps;

  const weakest = props.stats
    .filter((s) => s.attempts > 0 && s.avgScore < 80)
    .sort((a, b) => a.avgScore - b.avgScore)[0];
  const weakRule = weakest && props.rules.find((rule) => rule.id === weakest.ruleId);
  const { progress } = user;

  return (
    <div className={arriving ? 'page arrives' : 'page'}>
      <header className="page-head">
        <div>
          <h1>{t.hello(user.displayName.split(' ')[0])}</h1>
          <p className="tag">
            <Icon name="flame" size={17} />
            {user.currentStreak > 0 ? t.streak(user.currentStreak) : t.streakNone}
          </p>
        </div>
        {props.accountButton}
      </header>

      <button type="button" className="hero" onClick={props.onTalk}>
        <div className="hero-cloth">
          <Silk pose="ribbon" />
        </div>
        <div className="hero-body">
          <div>
            {lastTalk?.lastMessagePreview ? (
              <>
                <h2>{t.talkHeroResume}</h2>
                <p className="hero-line read" lang="en">
                  {openQuestion(lastTalk.lastMessagePreview)}
                </p>
              </>
            ) : (
              <p className="hero-line ui">{t.talkHeroNew}</p>
            )}
          </div>
          <span className="hero-cta">
            <Icon name="mic" />
            {t.talkHeroCta}
          </span>
        </div>
      </button>

      <div className="rows teacher-row">
        <button type="button" className="row" onClick={props.onMate}>
          <span className="plan-thing">
            <Model subject={{ solid: 'piyola' }} />
          </span>
          <span className="row-main">
            <strong>{t.mateTitle}</strong>
            <span>{t.mateSub}</span>
          </span>
          <Icon name="right" />
        </button>
      </div>

      {props.teaching.length > 0 && (
        <div className="rows teacher-row">
          <button type="button" className="row" onClick={props.onOpenTeacher}>
            <span className="plan-thing">
              <Model subject={{ solid: 'cap' }} />
            </span>
            <span className="row-main">
              <strong>{t.teacherTitle}</strong>
              <span>
                {t.teacherStudents(
                  props.teaching.reduce((sum, group) => sum + (group.studentsCount ?? 0), 0),
                )}
              </span>
            </span>
            <Icon name="right" />
          </button>
        </div>
      )}

      <HomeworkList
        homework={props.homework}
        scenarios={props.scenarios}
        t={t}
        uiLang={props.uiLang}
        onOpen={props.onOpenHomework}
      />

      {askGoal && (
        <section className="block section">
          <h2>{t.goalAsk}</h2>
          <p className="muted small">{t.goalAskSub}</p>
          <div className="goal-grid">
            {LEARNING_GOALS.map((goal) => (
              <button
                key={goal.id}
                type="button"
                className="btn small"
                onClick={() => {
                  props.onPickGoal(goal.id);
                  writeStored(goalKey, goal.id);
                  setAskGoal(false);
                }}
              >
                {goal.label}
              </button>
            ))}
          </div>
        </section>
      )}

      <section className="section">
        <h2>{t.planTitle}</h2>
        {steps ? (
          <div className="rows">
            {steps.map((step) => {
              const look = show(step);
              return (
                <button
                  key={step.kind}
                  type="button"
                  className={step.done ? 'row is-done' : 'row'}
                  onClick={look.onOpen}
                >
                  <span className="plan-thing">
                    <Model subject={look.picture} />
                    {step.done && (
                      <span className="plan-mark done">
                        <Icon name="check" size={16} />
                      </span>
                    )}
                  </span>
                  <span className="row-main">
                    <strong>{look.title}</strong>
                    <span>{step.done ? look.done : look.todo}</span>
                  </span>
                  <Icon name="right" />
                </button>
              );
            })}
          </div>
        ) : (
          <div className="skeleton" role="status" aria-label={t.loading} style={{ height: 244 }} />
        )}
      </section>

      <div className="today-pair">
        <ExamDay t={t} uiLang={props.uiLang} plan={props.plan} onPick={props.onPickDay} />

        {props.week && (props.week.turns > 0 || props.week.secondsBefore > 0) && (
          <WeekCard week={props.week} uiLang={props.uiLang} t={t} />
        )}

        <section className="block">
          <div className="block-top">
            <h2>{t.levelTitle}</h2>
            <span className="small muted">
              {progress.nextLevel
                ? t.levelNext(progress.nextLevel, Math.ceil(progress.pointsToNextLevel))
                : t.levelMax}
            </span>
          </div>
          <LevelScale level={progress.currentCefr} score={progress.cefrScore} />
        </section>

        {weakRule && (
          <section className="block weak-sound">
            <div className="weak-photo">
              <Model subject={{ solid: solidOfSound(weakRule.id) }} />
            </div>
            <div className="block-top">
              <h2>{t.weakSoundTitle}</h2>
              <span className="small muted">
                <CountUp to={Math.round(weakest.avgScore)} text={(n) => `${n}%`} />
              </span>
            </div>
            <div className="sound-focus">
              <span className="ipa">{weakRule.ipa}</span>
              <span>{soundName(weakRule.title[props.uiLang])}</span>
            </div>
            <button
              type="button"
              className="btn small"
              onClick={() => props.onOpenSounds(weakRule.id)}
            >
              {t.weakSoundCta}
            </button>
          </section>
        )}
      </div>
    </div>
  );
}

import { useEffect, useState, type ReactNode } from 'react';
import { TRANSLATIONS } from '../i18n/translations.ts';
import { fetchChatThreads } from '../lib/apiClient.ts';
import { LEARNING_GOALS } from '../lib/profileHelpers.ts';
import { soundName } from '../lib/soundName.ts';
import { readStored, writeStored } from '../lib/storage.ts';
import type {
  ChatThreadSummary,
  DailyQuota,
  DailyVocabPayload,
  PhonemeStat,
  PhoneticRule,
  UiLang,
  UserProfile,
} from '../types.ts';
import { CountUp } from './CountUp.tsx';
import { Icon } from './Icon.tsx';
import { Model, type Subject } from './Model.tsx';
import { Silk } from './Silk.tsx';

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

export function TodayView(props: {
  token: string;
  user: UserProfile;
  uiLang: UiLang;
  quota: DailyQuota | null;
  vocab: DailyVocabPayload | null;
  rules: PhoneticRule[];
  stats: PhonemeStat[];
  accountButton: ReactNode;
  onTalk: () => void;
  onReviewWords: () => void;
  onOpenSounds: (ruleId?: number) => void;
  onPickGoal: (goal: string) => void;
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
  }, []);

  useEffect(() => {
    let mounted = true;
    fetchChatThreads(props.token, 'live_coach').then(
      (list) => mounted && setLastTalk(list[0] ?? null),
      () => undefined, // The page is useful without it
    );
    return () => {
      mounted = false;
    };
  }, [props.token]);

  const dueCount = props.vocab?.stats.dueTodayCount ?? 0;
  const tested = (props.quota?.accentTestsUsed ?? 0) > 0;
  const plan: Array<{
    picture: Subject;
    title: string;
    detail: string;
    done: boolean;
    onOpen: () => void;
  }> = [
    {
      picture: { solid: 'deck' },
      title: t.planWords,
      detail: dueCount > 0 ? t.planWordsTodo(dueCount) : t.planWordsDone,
      done: props.vocab !== null && dueCount === 0,
      onOpen: props.onReviewWords,
    },
    {
      picture: { solid: 'bubbles' },
      title: t.planTalk,
      detail: user.practicedToday ? t.planTalkDone : t.planTalkTodo,
      done: Boolean(user.practicedToday),
      onOpen: props.onTalk,
    },
    {
      picture: { mouth: 1, close: true },
      title: t.planSound,
      detail: tested ? t.planSoundDone : t.planSoundTodo,
      done: tested,
      onOpen: () => props.onOpenSounds(),
    },
  ];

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
        <div className="rows">
          {plan.map((step) => (
            <button
              key={step.title}
              type="button"
              className={step.done ? 'row is-done' : 'row'}
              onClick={step.onOpen}
            >
              <span className="plan-thing">
                <Model subject={step.picture} />
                {step.done && (
                  <span className="plan-mark done">
                    <Icon name="check" size={16} />
                  </span>
                )}
              </span>
              <span className="row-main">
                <strong>{step.title}</strong>
                <span>{step.detail}</span>
              </span>
              <Icon name="right" />
            </button>
          ))}
        </div>
      </section>

      <div className="today-pair">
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
              <Model subject={{ mouth: weakRule.id, close: true }} />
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

import { Suspense, useEffect, useRef, useState, type ReactNode } from 'react';
import { TRANSLATIONS, type TranslationPack } from '../i18n/translations.ts';
import { deleteScene, fetchChatThreads, fetchExam, fetchExams } from '../lib/apiClient.ts';
import { moveTo } from '../lib/motion.ts';
import { dayText } from '../lib/profileHelpers.ts';
import { split } from '../lib/split.tsx';
import { thingOf } from '../lib/things.ts';
import type {
  AccentTarget,
  ChatThreadSummary,
  DailyQuota,
  ExamAttempt,
  ExamKind,
  ExamSummary,
  ScenarioItem,
  SessionMode,
  UiLang,
  UserProfile,
  UserProgressSnapshot,
} from '../types.ts';
import { Icon } from './Icon.tsx';
import { Model } from './Model.tsx';
import { OwnScene } from './OwnScene.tsx';

const SceneRoom = split(() => import('./SceneRoom.tsx').then((m) => m.SceneRoom));
const ExamView = split(() => import('./ExamView.tsx').then((m) => m.ExamView));
const ExamReportView = split(() => import('./ExamReport.tsx').then((m) => m.ExamReportView));

interface ScenesViewProps {
  token: string;
  user: UserProfile;
  uiLang: UiLang;
  targetAccent: AccentTarget;
  scenarios: ScenarioItem[];
  /** Scenes the learner made, newest first. */
  ownScenes: ScenarioItem[];
  onOwnScenes: (scenes: ScenarioItem[]) => void;
  quota: DailyQuota | null;
  /** An exam asked for on another page. */
  startExam: ExamKind | null;
  onExamOpened: () => void;
  /** Scenes a teacher has given: they are open without Pro. */
  givenScenes: string[];
  /** One of them, asked for on another page. */
  startScene: string | null;
  onSceneOpened: () => void;
  accountButton: ReactNode;
  onQuotaUpdated: (q: DailyQuota) => void;
  onProgressUpdated: (p: UserProgressSnapshot) => void;
  onCallCounted: () => void;
  onPractiseSound: (ruleId: number) => void;
  onOpenWaitlist: () => void;
}

export function ScenesView(props: ScenesViewProps) {
  const t = TRANSLATIONS[props.uiLang];
  const [saved, setSaved] = useState<ChatThreadSummary[]>([]);
  const sceneOf = (slug: string | null) => props.scenarios.find((item) => item.slug === slug);
  const [active, setActive] = useState<ScenarioItem | null>(sceneOf(props.startScene) ?? null);
  /** The one card whose thing moves: there is one 3D canvas, and one place to look at. */
  const [liveSlug, setLiveSlug] = useState<string | null>(null);
  const [examKind, setExamKind] = useState<ExamKind | null>(props.startExam);
  const [report, setReport] = useState<ExamAttempt | null>(null);
  const [exams, setExams] = useState<{ results: ExamSummary[]; unfinished: ExamSummary[] }>({
    results: [],
    unfinished: [],
  });

  const refreshExams = () => fetchExams(props.token).then(setExams, () => undefined);
  const refreshSaved = () =>
    fetchChatThreads(props.token, 'roleplay').then(setSaved, () => undefined);
  useEffect(() => {
    void refreshSaved();
    void refreshExams();
  }, [props.token, props.user.id]);

  useEffect(() => {
    if (!props.startExam) return;
    setExamKind(props.startExam);
    props.onExamOpened();
  }, [props.startExam]);

  useEffect(() => {
    const asked = sceneOf(props.startScene);
    if (!asked) return;
    setActive(asked);
    props.onSceneOpened();
  }, [props.startScene, props.scenarios]);

  if (examKind || report) {
    const leave = () => {
      void refreshExams();
      moveTo(() => {
        setExamKind(null);
        setReport(null);
      });
    };
    const common = { token: props.token, uiLang: props.uiLang, targetAccent: props.targetAccent };
    return (
      <Suspense>
        {examKind ? (
          <ExamView
            {...common}
            kind={examKind}
            isContinued={exams.unfinished.some((exam) => exam.kind === examKind)}
            onQuotaUpdated={props.onQuotaUpdated}
            onProgressUpdated={props.onProgressUpdated}
            onOpenWaitlist={props.onOpenWaitlist}
            onBack={leave}
          />
        ) : (
          report && <ExamReportView {...common} exam={report} onBack={leave} />
        )}
      </Suspense>
    );
  }

  if (active) {
    const leave = () => moveTo(() => setActive(null));
    return (
      <Suspense>
        <SceneRoom
          key={active.slug}
          token={props.token}
          user={props.user}
          uiLang={props.uiLang}
          targetAccent={props.targetAccent}
          scenario={active}
          savedThreadId={saved.find((item) => item.contextPreset === active.slug)?.id ?? null}
          quota={props.quota}
          onSaved={() => void refreshSaved()}
          onBack={leave}
          onDelete={
            active.isOwn
              ? () => {
                  props.onOwnScenes(props.ownScenes.filter((own) => own.slug !== active.slug));
                  void deleteScene(props.token, active.slug).catch(() => undefined);
                  leave();
                }
              : undefined
          }
          onQuotaUpdated={props.onQuotaUpdated}
          onProgressUpdated={props.onProgressUpdated}
          onCallCounted={props.onCallCounted}
          onPractiseSound={props.onPractiseSound}
          onOpenWaitlist={props.onOpenWaitlist}
        />
      </Suspense>
    );
  }
  const open = (item: ScenarioItem) =>
    void SceneRoom.preload().then(
      () => moveTo(() => setActive(item)),
      () => undefined,
    );
  const strip = {
    uiLang: props.uiLang,
    isPro: props.user.isPro,
    given: props.givenScenes,
    liveSlug,
    onLook: setLiveSlug,
    onOpen: open,
    onLocked: props.onOpenWaitlist,
  };

  const groups: Array<{ title: string; modes: SessionMode[] }> = [
    { title: t.examPractice, modes: ['IELTS', 'DTM_CEFR'] },
    { title: t.groupDispatch, modes: ['DISPATCH'] },
    { title: t.groupVisa, modes: ['VISA'] },
    { title: t.groupOther, modes: ['ROLEPLAY', 'FREE_TALK'] },
  ];

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>{t.scenesTitle}</h1>
          <p>{t.scenesSub}</p>
        </div>
        {props.accountButton}
      </header>

      <ExamHall
        t={t}
        uiLang={props.uiLang}
        onLocked={props.onOpenWaitlist}
        quota={props.quota}
        exams={exams}
        onStart={(kind) => {
          void ExamView.preload().then(() => moveTo(() => setExamKind(kind)));
        }}
        onOpen={(id) => {
          void Promise.all([fetchExam(props.token, id), ExamReportView.preload()]).then(
            ([exam]) => moveTo(() => setReport(exam)),
            () => undefined,
          );
        }}
      />

      <section className="section">
        <OwnScene
          token={props.token}
          t={t}
          onMade={(scene) => {
            props.onOwnScenes([scene, ...props.ownScenes]);
            open(scene);
          }}
          onOpenWaitlist={props.onOpenWaitlist}
        />
        {props.ownScenes.length > 0 && (
          <div className="own-scenes">
            <SceneStrip items={props.ownScenes} {...strip} />
          </div>
        )}
      </section>

      {props.scenarios.length === 0 && (
        <div className="stack" role="status" aria-label={t.loading}>
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="skeleton" style={{ height: 76 }} />
          ))}
        </div>
      )}

      {groups.map((group) => {
        const items = props.scenarios.filter((item) => group.modes.includes(item.mode));
        if (items.length === 0) return null;
        return (
          <section key={group.title} className="section">
            <h2>{group.title}</h2>
            <SceneStrip items={items} {...strip} />
          </section>
        );
      })}
    </div>
  );
}

/** The two full exams, and what came out of the earlier ones. */
function ExamHall(props: {
  t: TranslationPack;
  uiLang: UiLang;
  quota: DailyQuota | null;
  exams: { results: ExamSummary[]; unfinished: ExamSummary[] };
  onStart: (kind: ExamKind) => void;
  onOpen: (id: string) => void;
  onLocked: () => void;
}) {
  const { t, exams } = props;
  const [showAll, setShowAll] = useState(false);
  const kinds = [
    ['MULTILEVEL', t.examCertificate, t.examCertificateSub, 'diploma'],
    ['IELTS', t.examIelts, t.examIeltsSub, 'headset'],
  ] as const;
  const usedUp = props.quota?.examsRemaining === 0;
  return (
    <section className="section">
      <h2>{t.examHall}</h2>
      <div className="exam-hall">
        {kinds.map(([kind, title, sub, solid]) => {
          const isOpen = exams.unfinished.some((exam) => exam.kind === kind);
          return (
            <button
              key={kind}
              type="button"
              onClick={() => (usedUp && !isOpen ? props.onLocked() : props.onStart(kind))}
            >
              <span className="exam-hall-thing">
                <Model subject={{ solid }} />
              </span>
              <strong>{title}</strong>
              <span>{sub}</span>
              <em>{isOpen ? t.examContinue : usedUp ? t.examTomorrow : t.examStart}</em>
            </button>
          );
        })}
      </div>
      {exams.results.length > 0 && (
        <div className="exam-results">
          <h3>{t.examResults}</h3>
          <div className="rows">
            {exams.results.slice(0, showAll ? 40 : 3).map((exam) => (
              <button
                key={exam.id}
                type="button"
                className="row"
                onClick={() => props.onOpen(exam.id)}
              >
                <b className="exam-result num">
                  {exam.kind === 'LEVEL'
                    ? exam.cefr
                    : exam.kind === 'IELTS'
                      ? exam.score?.toFixed(1)
                      : exam.score}
                </b>
                <span className="row-main">
                  <strong>
                    {
                      { LEVEL: t.levelTest, IELTS: t.examIelts, MULTILEVEL: t.examCertificate }[
                        exam.kind
                      ]
                    }
                  </strong>
                  <span>
                    {exam.kind !== 'LEVEL' && `${exam.cefr} · `}
                    {dayText(exam.finishedAt ?? exam.startedAt, props.uiLang)}
                  </span>
                </span>
                <Icon name="right" />
              </button>
            ))}
          </div>
          {exams.results.length > 3 && !showAll && (
            <button type="button" className="btn plain small" onClick={() => setShowAll(true)}>
              {t.filterAll}
            </button>
          )}
        </div>
      )}
    </section>
  );
}

/** Cards that turn towards the reader as they pass the middle; a plain grid on wide screens. */
function SceneStrip(props: {
  items: ScenarioItem[];
  uiLang: UiLang;
  isPro: boolean;
  given: string[];
  liveSlug: string | null;
  onLook: (slug: string) => void;
  onOpen: (item: ScenarioItem) => void;
  onLocked: () => void;
}) {
  const stripRef = useRef<HTMLDivElement | null>(null);
  const lookRef = useRef(props.onLook);
  lookRef.current = props.onLook;

  useEffect(() => {
    const strip = stripRef.current;
    if (!strip) return;
    const lookAtMiddle = () => {
      const cards = [...strip.children] as HTMLElement[];
      const middle = strip.scrollLeft + strip.clientWidth / 2;
      const distance = (card: HTMLElement) =>
        Math.abs(card.offsetLeft - strip.offsetLeft + card.offsetWidth / 2 - middle);
      const [nearest] = cards.sort((a, b) => distance(a) - distance(b));
      if (nearest?.dataset.slug) lookRef.current(nearest.dataset.slug);
    };
    let settled = 0;
    const onScroll = () => {
      window.clearTimeout(settled);
      settled = window.setTimeout(lookAtMiddle, 90);
    };
    // The strip in the middle of the page is the one being looked at
    const sight = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) lookAtMiddle();
      },
      { rootMargin: '-38% 0px -38% 0px' },
    );
    sight.observe(strip);
    strip.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      sight.disconnect();
      strip.removeEventListener('scroll', onScroll);
      window.clearTimeout(settled);
    };
  }, []);

  return (
    <div ref={stripRef} className="scene-strip">
      {props.items.map((item) => {
        const locked = !props.isPro && !item.isFreeTier && !props.given.includes(item.slug);
        return (
          <button
            key={item.slug}
            type="button"
            className="scene-card"
            data-slug={item.slug}
            onPointerEnter={(e) => e.pointerType === 'mouse' && props.onLook(item.slug)}
            onFocus={() => props.onLook(item.slug)}
            onClick={(e) => {
              if (locked) {
                props.onLocked();
                return;
              }
              // This card's window grows into the picture of the scene
              const view = e.currentTarget.querySelector<HTMLElement>('.scene-window');
              if (view) view.style.viewTransitionName = 'scene-window';
              props.onOpen(item);
            }}
          >
            <span className={locked ? 'scene-window locked' : 'scene-window'}>
              <Model subject={{ solid: thingOf(item) }} live={props.liveSlug === item.slug} />
              <span className="scene-badge">{item.cefrTarget}</span>
              {locked && (
                <span className="scene-badge pro">
                  <Icon name="lock" size={15} />
                  Pro
                </span>
              )}
            </span>
            <span className="scene-text">
              <strong>{item.titleJson[props.uiLang]}</strong>
              <span>{item.descriptionJson[props.uiLang]}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

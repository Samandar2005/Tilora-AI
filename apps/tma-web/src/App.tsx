import { Suspense, useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import type { Preferences } from './components/AccountSheet.tsx';
import { AuthGate } from './components/AuthGate.tsx';
import { BrandMark } from './components/BrandMark.tsx';
import { Icon, type IconName } from './components/Icon.tsx';
import { TodayView } from './components/TodayView.tsx';
import { Avatar } from './components/ui.tsx';
import type { ReviewStart } from './components/WordsView.tsx';
import { loadLanguage, TRANSLATIONS } from './i18n/translations.ts';
import {
  authenticateDevAccount,
  authenticateSession,
  fetchCurrentAccount,
  fetchDailyVocab,
  fetchDayPlan,
  fetchGroups,
  fetchHomework,
  fetchLearnerMemory,
  fetchPhoneticsAndRules,
  fetchScenarios,
  fetchWeekReport,
  forgetClips,
  getTelegramWebApp,
  onSessionEnded,
  saveAuthToken,
  updateAccountProfile,
} from './lib/apiClient.ts';
import { moveTo } from './lib/motion.ts';
import { split } from './lib/split.tsx';
import { LANGUAGE_STORAGE_KEY, readStored, writeStored } from './lib/storage.ts';
import type {
  AccentAnalysisResult,
  AccentTarget,
  CourseStep,
  DailyQuota,
  DailyVocabPayload,
  DayPlan,
  DiagnosticSentence,
  ExamKind,
  HomeworkItem,
  LearnerMemoryProfile,
  LearningGroup,
  PhonemeStat,
  PhoneticRule,
  ScenarioItem,
  TeachingGroup,
  UiLang,
  UserProfile,
  UserProgressSnapshot,
  WeekReport,
} from './types.ts';

/** `teach` and `mate` are not in the navigation bar: other pages lead to them. */
type Tab = 'today' | 'talk' | 'words' | 'sound' | 'scenes' | 'teach' | 'mate';
type Theme = 'light' | 'dark';
type AuthMode = 'telegram' | 'dev_preview' | 'local';

// Today and sign-in are in the first download; everything else follows when the page is idle
const TalkView = split(() => import('./components/TalkView.tsx').then((m) => m.TalkView));
const WordsView = split(() => import('./components/WordsView.tsx').then((m) => m.WordsView));
const SoundsView = split(() => import('./components/SoundsView.tsx').then((m) => m.SoundsView));
const ScenesView = split(() => import('./components/ScenesView.tsx').then((m) => m.ScenesView));
const TeacherView = split(() => import('./components/TeacherView.tsx').then((m) => m.TeacherView));
/** "?mate=temur": the bot has sent somebody here for a live talk in Uzbek. */
const WANTED_MATE = new URLSearchParams(window.location.search).get('mate');

const MateView = split(() => import('./components/MateView.tsx').then((m) => m.MateView));
const HomeworkSpeak = split(() =>
  import('./components/HomeworkSpeak.tsx').then((m) => m.HomeworkSpeak),
);
const AccountSheet = split(() =>
  import('./components/AccountSheet.tsx').then((m) => m.AccountSheet),
);
const ProSheet = split(() => import('./components/ProSheet.tsx').then((m) => m.ProSheet));
const StorySheet = split(() => import('./components/StorySheet.tsx').then((m) => m.StorySheet));
const SCREENS = {
  talk: TalkView,
  words: WordsView,
  sound: SoundsView,
  scenes: ScenesView,
  teach: TeacherView,
  mate: MateView,
};

const THEME_STORAGE_KEY = 'tilora_theme_v1';
const THEME_BACKGROUND: Record<Theme, string> = { light: '#F3F4FA', dark: '#0B0E22' };
const HTML_LANG: Record<UiLang, string> = {
  uz_latn: 'uz-Latn',
  uz_cyrl: 'uz-Cyrl',
  ru: 'ru',
  en: 'en',
};

/** Takes the token out of a password reset link, and out of the address bar and history. */
function takeResetToken(): string | null {
  const token = window.location.hash.match(/^#reset=([\w.-]+)$/)?.[1] ?? null;
  if (token) window.history.replaceState(null, '', window.location.pathname);
  return token;
}

function resolveInitialTheme(): Theme {
  const saved = readStored(THEME_STORAGE_KEY);
  if (saved === 'dark' || saved === 'light') return saved;
  const telegram = getTelegramWebApp();
  if (telegram?.initData && telegram.colorScheme) return telegram.colorScheme;
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function App() {
  const [theme, setTheme] = useState<Theme>(resolveInitialTheme);
  const [uiLang, setUiLang] = useState<UiLang>(() => {
    const saved = readStored(LANGUAGE_STORAGE_KEY) as UiLang | null;
    return saved && TRANSLATIONS[saved] ? saved : 'uz_latn'; // loaded in main.tsx
  });
  const [targetAccent, setTargetAccent] = useState<AccentTarget>('US');
  const [tab, setTab] = useState<Tab>(WANTED_MATE ? 'mate' : 'today');

  const [resetToken, setResetToken] = useState<string | null>(takeResetToken);
  const [booting, setBooting] = useState(true);
  const [bootError, setBootError] = useState(false);
  const [token, setToken] = useState<string | null>(null);
  const [authMode, setAuthMode] = useState<AuthMode>('local');
  const [user, setUser] = useState<UserProfile | null>(null);
  const [quota, setQuota] = useState<DailyQuota | null>(null);

  const [rules, setRules] = useState<PhoneticRule[]>([]);
  const [stats, setStats] = useState<PhonemeStat[]>([]);
  const [courses, setCourses] = useState<Array<{ ruleId: number; passed: CourseStep[] }>>([]);
  const [sentences, setSentences] = useState<DiagnosticSentence[]>([]);
  const [scenarios, setScenarios] = useState<ScenarioItem[]>([]);
  const [ownScenes, setOwnScenes] = useState<ScenarioItem[]>([]);
  const [vocab, setVocab] = useState<DailyVocabPayload | null>(null);
  const [memory, setMemory] = useState<LearnerMemoryProfile | null>(null);

  const [practicePrompt, setPracticePrompt] = useState<{ sentence: string; word: string } | null>(
    null,
  );
  const [startTopic, setStartTopic] = useState<string | null>(null);
  const [startReview, setStartReview] = useState<ReviewStart | null>(null);
  const [startScene, setStartScene] = useState<string | null>(null);
  const [startExam, setStartExam] = useState<ExamKind | null>(null);
  const [plan, setPlan] = useState<DayPlan | null | undefined>(undefined);
  const [week, setWeek] = useState<WeekReport | null>(null);
  const [groups, setGroups] = useState<{ teaching: TeachingGroup[]; learning: LearningGroup[] }>({
    teaching: [],
    learning: [],
  });
  const [homework, setHomework] = useState<HomeworkItem[]>([]);
  /** The question that is being answered. */
  const [speaking, setSpeaking] = useState<HomeworkItem | null>(null);
  const [focusRuleId, setFocusRuleId] = useState<number | null>(null);
  const [storyResult, setStoryResult] = useState<AccentAnalysisResult | null>(null);
  const [sheet, setSheet] = useState<'account' | 'pro' | null>(null);

  const t = TRANSLATIONS[uiLang];

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.style.colorScheme = theme;
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute('content', THEME_BACKGROUND[theme]);
    getTelegramWebApp()?.setHeaderColor?.(THEME_BACKGROUND[theme]);
  }, [theme]);

  useEffect(() => {
    document.documentElement.lang = HTML_LANG[uiLang];
  }, [uiLang]);

  const changeTheme = (next: Theme) => {
    setTheme(next);
    writeStored(THEME_STORAGE_KEY, next);
  };

  /** Loads the texts first. If that fails, the current language stays. */
  const changeLanguage = useCallback(async (next: UiLang) => {
    await loadLanguage(next);
    writeStored(LANGUAGE_STORAGE_KEY, next);
    setUiLang(next);
  }, []);

  const refreshVocab = (activeToken: string) =>
    void fetchDailyVocab(activeToken).then(setVocab, () => undefined);
  const refreshMemory = (activeToken: string) =>
    void fetchLearnerMemory(activeToken).then(
      (res) => setMemory(res.memory),
      () => undefined,
    );

  const openAccount = () => {
    setSheet('account');
    if (token) refreshMemory(token); // the AI may have learned something since the page was opened
  };

  const refreshGroups = (activeToken: string) => fetchGroups(activeToken).then(setGroups);
  /** Words given as homework arrive together with it, so the deck is loaded again after them. */
  const refreshHomework = (activeToken: string) =>
    void fetchHomework(activeToken).then(
      (list) => {
        setHomework(list);
        if (list.some((item) => item.task.kind === 'words' && !item.result)) {
          refreshVocab(activeToken);
        }
      },
      () => undefined,
    );
  const refreshToday = (activeToken: string) => {
    refreshHomework(activeToken);
    void fetchDayPlan(activeToken).then(setPlan, () => setPlan((prev) => prev ?? null));
    void fetchWeekReport(activeToken).then(setWeek, () => undefined);
  };

  const opened = useRef(false);
  const enter = useCallback(
    async (session: { token: string; user: UserProfile; quota: DailyQuota; mode: AuthMode }) => {
      await changeLanguage(session.user.uiLang).catch(() => undefined);
      const show = () => {
        setToken(session.token);
        setAuthMode(session.mode);
        setUser(session.user);
        setQuota(session.quota);
        setTargetAccent(session.user.targetAccent);
        setVocab(null);
        setMemory(null);
        setPlan(undefined);
        setWeek(null);
        setGroups({ teaching: [], learning: [] });
        setHomework([]);
        setBooting(false);
      };
      // After signing in, the curtain turns into the ribbon; the first screen just appears
      if (opened.current) moveTo(show);
      else show();
      opened.current = true;
      // The page is usable already: each of these fills in its own part when it arrives
      refreshVocab(session.token);
      refreshMemory(session.token);
      void refreshGroups(session.token).catch(() => undefined);
      const [phonetics, scenes] = await Promise.all([
        fetchPhoneticsAndRules(session.token),
        fetchScenarios(session.token),
      ]);
      setRules(phonetics.rules);
      setSentences(phonetics.diagnosticSentences);
      setStats(phonetics.stats);
      setCourses(phonetics.courses ?? []);
      setScenarios(scenes.scenarios);
      setOwnScenes(scenes.own);
    },
    [changeLanguage],
  );

  const boot = useCallback(async () => {
    setBooting(true);
    setBootError(false);
    try {
      const session = await authenticateSession(
        (readStored(LANGUAGE_STORAGE_KEY) as UiLang) ?? 'uz_latn',
      );
      if (session) await enter(session); // Without a session AuthGate is rendered below
    } catch {
      setBootError(true);
    } finally {
      setBooting(false);
      opened.current = true;
    }
  }, [enter]);

  const logout = useCallback(() => {
    saveAuthToken(null);
    setSheet(null);
    setTab('today');
    setToken(null);
    setUser(null);
    setQuota(null);
    setVocab(null);
    setMemory(null);
  }, []);

  // The API refused the session: it expired, or the password was changed on another device
  useEffect(
    () =>
      onSessionEnded(() => {
        logout();
        if (getTelegramWebApp()?.initData) void boot(); // Telegram can open a new one by itself
      }),
    [boot, logout],
  );

  useEffect(() => {
    getTelegramWebApp()?.disableVerticalSwipes?.(); // scrolling a chat must not close the app
    void boot();
  }, [boot]);

  useEffect(() => {
    if (!token) return;
    const preload = () => {
      for (const screen of [...Object.values(SCREENS), AccountSheet]) {
        void screen.preload().catch(() => undefined);
      }
    };
    const whenIdle =
      window.requestIdleCallback ?? ((run: () => void) => window.setTimeout(run, 1500));
    whenIdle(preload);
  }, [token]);

  const go = async (next: Tab, ruleId: number | null = null) => {
    if (next === tab) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    try {
      if (next !== 'today') await SCREENS[next].preload();
    } catch {
      setBootError(true); // offline before this screen was ever downloaded
      return;
    }
    moveTo(() => {
      setFocusRuleId(ruleId);
      setTab(next);
      window.scrollTo({ top: 0 });
    });
  };

  const applyProgress = (progress: UserProgressSnapshot) => {
    setUser(
      (prev) =>
        prev && {
          ...prev,
          cefrLevel: progress.currentCefr,
          cefrScore: progress.cefrScore,
          totalXp: progress.totalXp,
          sessionsCount: progress.sessionsCount,
          avgIntelligibility: progress.avgIntelligibility,
          currentStreak: progress.currentStreak ?? prev.currentStreak,
          lastActiveDate: progress.lastActiveDate ?? prev.lastActiveDate,
          practicedToday: progress.practicedToday ?? prev.practicedToday,
          progress,
        },
    );
    if (!token) return;
    void fetchPhoneticsAndRules(token).then(
      (res) => setStats(res.stats),
      () => undefined,
    );
    refreshMemory(token);
  };

  /** A call is counted on the server, some seconds after it. */
  const refreshProgress = () => {
    if (!token) return;
    void fetchCurrentAccount(token).then(
      (account) => {
        setUser(account.user);
        setQuota(account.quota);
      },
      () => undefined,
    );
    void fetchPhoneticsAndRules(token).then(
      (res) => setStats(res.stats),
      () => undefined,
    );
  };

  /** Applies a choice at once and saves it in the background, so it follows the learner around. */
  const savePreferences = (next: Preferences) => {
    if (next.uiLang) void changeLanguage(next.uiLang).catch(() => undefined);
    if (next.targetAccent) setTargetAccent(next.targetAccent);
    if (next.voices) forgetClips(); // the same words sound another way now
    setUser((prev) => prev && { ...prev, ...next, voices: { ...prev.voices, ...next.voices } });
    if (!token) return;
    void updateAccountProfile(token, next).then(
      () => next.examDate !== undefined && refreshToday(token),
      () => undefined,
    );
  };
  const openHomework = (item: HomeworkItem) => {
    const { task } = item;
    if (task.kind === 'speak') setSpeaking(item);
    else if (task.kind === 'exam') openExam(task.exam);
    else if (task.kind === 'sound') void go('sound', task.ruleId);
    else if (task.kind === 'scene') {
      setStartScene(task.slug);
      void go('scenes');
    } else {
      setStartReview({ only: task.words.map((item) => item.word) });
      void go('words');
    }
  };
  const openTeacher = () => {
    setSheet(null);
    void go('teach');
  };
  const openExam = (kind: ExamKind) => {
    setSheet(null);
    setStartExam(kind);
    if (tab !== 'scenes') void go('scenes');
  };

  const toggleDevTier = async () => {
    const session = await authenticateDevAccount(uiLang, !(user?.isPro ?? false));
    await enter(session);
  };

  if (resetToken) {
    return (
      <AuthGate
        uiLang={uiLang}
        onChangeUiLang={(next) => void changeLanguage(next).catch(() => undefined)}
        resetToken={resetToken}
        onLeaveReset={() => setResetToken(null)}
        onAuthenticated={(session) => {
          setResetToken(null);
          void enter({ ...session, mode: 'local' }).catch(() => setBootError(true));
        }}
      />
    );
  }

  if (booting) {
    return (
      <main className="boot" role="status" aria-label={t.loading}>
        <BrandMark size={64} />
        <p className="muted">{t.slogan}</p>
      </main>
    );
  }

  if (bootError) {
    return (
      <main className="boot">
        <BrandMark size={56} />
        <p role="alert">{t.connectionError}</p>
        <button type="button" className="btn primary" onClick={() => void boot()}>
          <Icon name="refresh" />
          {t.retry}
        </button>
      </main>
    );
  }

  if (!token || !user) {
    return (
      <AuthGate
        uiLang={uiLang}
        onChangeUiLang={(next) => void changeLanguage(next).catch(() => undefined)}
        onAuthenticated={(session) =>
          void enter({ ...session, mode: 'local' }).catch(() => setBootError(true))
        }
      />
    );
  }

  const nav: Array<{ tab: Tab; label: string; icon: IconName }> = [
    { tab: 'today', label: t.navToday, icon: 'today' },
    { tab: 'talk', label: t.navTalk, icon: 'talk' },
    { tab: 'words', label: t.navWords, icon: 'words' },
    { tab: 'sound', label: t.navSound, icon: 'sound' },
    { tab: 'scenes', label: t.navScenes, icon: 'scenes' },
  ];
  const isTeacher = groups.teaching.length > 0;
  const openWaitlist = () => setSheet('pro');
  const accountButton = (
    <button
      type="button"
      className="head-account"
      aria-label={t.accountTitle}
      onClick={openAccount}
    >
      <Avatar name={user.displayName} url={user.avatarUrl} />
    </button>
  );

  return (
    <div className="shell">
      <aside className="rail">
        <div className="rail-brand">
          <BrandMark size={34} />
          Tilora
        </div>
        <nav aria-label="Tilora">
          {nav.map((item) => (
            <button
              key={item.tab}
              type="button"
              aria-current={tab === item.tab ? 'page' : undefined}
              onClick={() => void go(item.tab)}
            >
              <Icon name={item.icon} size={22} />
              {item.label}
            </button>
          ))}
          <button
            type="button"
            className="rail-teacher"
            aria-current={tab === 'mate' ? 'page' : undefined}
            onClick={() => void go('mate')}
          >
            <Icon name="bubble" size={22} />
            {t.mateTitle}
          </button>
          {isTeacher && (
            <button
              type="button"
              className="rail-teacher"
              aria-current={tab === 'teach' ? 'page' : undefined}
              onClick={openTeacher}
            >
              <Icon name="group" size={22} />
              {t.teacherTitle}
            </button>
          )}
        </nav>
        <div className="rail-foot">
          {quota && !quota.isPro && (
            <>
              <p className="num">{t.voiceLeft(quota.voiceSecRemaining)}</p>
              <button type="button" className="btn small" onClick={openWaitlist}>
                {t.proCta}
              </button>
            </>
          )}
          <button type="button" className="rail-user" onClick={openAccount}>
            <Avatar name={user.displayName} url={user.avatarUrl} />
            <span>
              <b>{user.displayName}</b>
              <small>
                {user.cefrLevel}
                {user.currentStreak > 0 && ` · ${t.streak(user.currentStreak)}`}
              </small>
            </span>
          </button>
        </div>
      </aside>

      <main>
        <Suspense>
          {tab === 'today' && (
            <TodayView
              key={token}
              token={token}
              user={user}
              uiLang={uiLang}
              plan={plan}
              week={week}
              vocab={vocab}
              rules={rules}
              stats={stats}
              scenarios={scenarios}
              homework={homework}
              teaching={groups.teaching}
              accountButton={accountButton}
              onShown={() => refreshToday(token)}
              onOpenHomework={openHomework}
              onOpenTeacher={openTeacher}
              onTalk={() => void go('talk')}
              onMate={() => void go('mate')}
              onReview={(deck) => {
                setStartReview(deck);
                void go('words');
              }}
              onOpenExam={openExam}
              onPickDay={(examDate) => savePreferences({ examDate })}
              onOpenSounds={(ruleId) => void go('sound', ruleId)}
              onPickGoal={(learningGoal) => savePreferences({ learningGoal })}
            />
          )}
          {tab === 'talk' && (
            <TalkView
              key={token}
              token={token}
              user={user}
              uiLang={uiLang}
              targetAccent={targetAccent}
              sentences={sentences}
              quota={quota}
              targetVocab={vocab?.targetForChat ?? []}
              practicePrompt={practicePrompt}
              onClearPracticePrompt={() => setPracticePrompt(null)}
              startTopic={startTopic}
              onTopicTaken={() => setStartTopic(null)}
              onMate={() => void go('mate')}
              onVocabUsedInChat={() => refreshVocab(token)}
              onQuotaUpdated={setQuota}
              onProgressUpdated={applyProgress}
              onPartnerChosen={(partner) => setUser((prev) => prev && { ...prev, partner })}
              onVoiceChosen={(voices) => savePreferences({ voices })}
              onCallCounted={refreshProgress}
              onPractiseSound={(ruleId) => void go('sound', ruleId)}
              onOpenWaitlist={openWaitlist}
            />
          )}
          {tab === 'words' && (
            <WordsView
              token={token}
              uiLang={uiLang}
              targetAccent={targetAccent}
              vocab={vocab}
              startReview={startReview}
              onReviewStarted={() => setStartReview(null)}
              accountButton={accountButton}
              onVocabUpdated={setVocab}
              onQuotaUpdated={setQuota}
              onProgressUpdated={applyProgress}
              onPractise={(sentence, word) => {
                setPracticePrompt({ sentence, word });
                void go('talk');
              }}
              onTalk={() => void go('talk')}
            />
          )}
          {tab === 'sound' && (
            <SoundsView
              token={token}
              uiLang={uiLang}
              targetAccent={targetAccent}
              sentences={sentences}
              rules={rules}
              stats={stats}
              courses={courses}
              quota={quota}
              focusRuleId={focusRuleId}
              accountButton={accountButton}
              onQuotaUpdated={setQuota}
              onProgressUpdated={applyProgress}
              onShare={setStoryResult}
              onOpenWaitlist={openWaitlist}
              onCourseProgress={(ruleId, passed) =>
                setCourses((list) => [
                  ...list.filter((course) => course.ruleId !== ruleId),
                  { ruleId, passed },
                ])
              }
              onTalk={(question) => {
                setStartTopic(question);
                void go('talk');
              }}
            />
          )}
          {tab === 'scenes' && (
            <ScenesView
              token={token}
              user={user}
              uiLang={uiLang}
              targetAccent={targetAccent}
              scenarios={scenarios}
              ownScenes={ownScenes}
              onOwnScenes={setOwnScenes}
              quota={quota}
              startExam={startExam}
              onExamOpened={() => setStartExam(null)}
              givenScenes={homework.flatMap(({ task }) =>
                task.kind === 'scene' ? [task.slug] : [],
              )}
              startScene={startScene}
              onSceneOpened={() => setStartScene(null)}
              accountButton={accountButton}
              onQuotaUpdated={setQuota}
              onProgressUpdated={applyProgress}
              onCallCounted={refreshProgress}
              onPractiseSound={(ruleId) => void go('sound', ruleId)}
              onOpenWaitlist={openWaitlist}
            />
          )}
          {tab === 'mate' && (
            <MateView
              token={token}
              uiLang={uiLang}
              targetAccent={targetAccent}
              isPro={user.isPro}
              quota={quota}
              startPerson={WANTED_MATE}
              onOpenWaitlist={openWaitlist}
              onBack={() => void go('today')}
              onQuotaUpdated={setQuota}
              onEnglish={(topic) => {
                setStartTopic(topic || null);
                void go('talk');
              }}
            />
          )}
          {tab === 'teach' && (
            <TeacherView
              token={token}
              uiLang={uiLang}
              groups={groups.teaching}
              rules={rules}
              scenarios={scenarios}
              onGroupsChanged={() => refreshGroups(token)}
              onBack={() => void go('today')}
            />
          )}
        </Suspense>
      </main>

      <nav
        className="tabbar"
        aria-label="Tilora"
        data-elsewhere={tab === 'teach' || tab === 'mate' || undefined}
        style={
          {
            '--at': Math.max(
              0,
              nav.findIndex((item) => item.tab === tab),
            ),
          } as CSSProperties
        }
      >
        {nav.map((item) => (
          <button
            key={item.tab}
            type="button"
            aria-current={tab === item.tab ? 'page' : undefined}
            onClick={() => void go(item.tab)}
          >
            <Icon name={item.icon} size={24} />
            <span>{item.label}</span>
          </button>
        ))}
      </nav>

      <Suspense>
        {storyResult && (
          <StorySheet
            result={storyResult}
            rules={rules}
            uiLang={uiLang}
            onClose={() => setStoryResult(null)}
          />
        )}
        {speaking && (
          <HomeworkSpeak
            token={token}
            homework={speaking}
            targetAccent={targetAccent}
            t={t}
            onClose={() => setSpeaking(null)}
            onDone={() => refreshHomework(token)}
            onQuotaUpdated={setQuota}
            onProgressUpdated={applyProgress}
          />
        )}
        {sheet === 'pro' && (
          <ProSheet token={token} uiLang={uiLang} onClose={() => setSheet(null)} />
        )}
        {sheet === 'account' && (
          <AccountSheet
            key={user.id}
            token={token}
            user={user}
            uiLang={uiLang}
            targetAccent={targetAccent}
            theme={theme}
            memory={memory}
            authMode={authMode}
            groups={groups.learning}
            isTeacher={isTeacher}
            onGroupsChanged={() => {
              void refreshGroups(token).catch(() => undefined);
              refreshHomework(token);
            }}
            onOpenTeacher={openTeacher}
            onClose={() => setSheet(null)}
            onPreferences={savePreferences}
            onThemeChange={changeTheme}
            onAuthenticated={(session) => void enter(session).catch(() => setBootError(true))}
            onProfileUpdated={(next) => {
              setUser(next.user);
              setQuota(next.quota);
            }}
            onMemoryUpdated={setMemory}
            onOpenWaitlist={openWaitlist}
            onTestLevel={() => openExam('LEVEL')}
            onLogout={logout}
            onSessionReplaced={(session) => {
              setToken(session.token);
              setUser(session.user);
            }}
            onDeleted={() => {
              logout();
              getTelegramWebApp()?.close?.(); // opening the app again would start a new account
            }}
            onToggleDevTier={() => void toggleDevTier()}
          />
        )}
      </Suspense>
    </div>
  );
}

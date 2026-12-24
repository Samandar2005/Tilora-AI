import { type ReactNode, useEffect, useState } from 'react';
import { AccentXRay } from './components/AccentXRay.tsx';
import { AccountModal } from './components/AccountModal.tsx';
import { AuthGate } from './components/AuthGate.tsx';
import { BrandMark } from './components/BrandMark.tsx';
import { LiveVoiceCoach } from './components/LiveVoiceCoach.tsx';
import {
  ArenaChatIcon,
  BookSparkIcon,
  MicWaveIcon,
  RulesGridIcon,
  ScanPulseIcon,
} from './components/NavIcons.tsx';
import { PhoneticsLibrary } from './components/PhoneticsLibrary.tsx';
import { ProWaitlistModal } from './components/ProWaitlistModal.tsx';
import { RoleplayArena } from './components/RoleplayArena.tsx';
import { ViralStoryCard } from './components/ViralStoryCard.tsx';
import { VocabularyLab } from './components/VocabularyLab.tsx';
import { LANG_LABELS, TRANSLATIONS } from './i18n/translations.ts';
import {
  authenticateDevAccount,
  authenticateSession,
  fetchDailyVocab,
  fetchLearnerMemory,
  fetchPhoneticsAndRules,
  fetchScenarios,
} from './lib/apiClient.ts';
import { getInitials } from './lib/profileHelpers.ts';
import type {
  AccentAnalysisResult,
  AccentTarget,
  DailyQuota,
  DailyVocabPayload,
  DiagnosticSentence,
  LearnerMemoryProfile,
  PhonemeStat,
  PhoneticRule,
  ScenarioItem,
  UiLang,
  UserProfile,
  UserProgressSnapshot,
} from './types.ts';

type TabKey = 'live' | 'vocab' | 'xray' | 'phonetics' | 'roleplay';
type ThemeMode = 'light' | 'dark';

const THEME_STORAGE_KEY = 'tilora_theme_v1';

function resolveInitialTheme(): ThemeMode {
  if (typeof window === 'undefined') return 'light';
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'dark' || saved === 'light') return saved;
  } catch {
    // Ignore storage access errors
  }
  const tgScheme = window.Telegram?.WebApp?.colorScheme;
  if (tgScheme === 'dark' || tgScheme === 'light') return tgScheme;
  if (window.matchMedia?.('(prefers-color-scheme: dark)')?.matches) {
    return 'dark';
  }
  return 'light';
}

export function App() {
  const [theme, setTheme] = useState<ThemeMode>(resolveInitialTheme);
  const [uiLang, setUiLang] = useState<UiLang>('uz_latn');
  const [targetAccent, setTargetAccent] = useState<AccentTarget>('US');
  const [tab, setTab] = useState<TabKey>('live');
  const [token, setToken] = useState<string | null>(null);
  const [authMode, setAuthMode] = useState<'telegram' | 'dev_preview' | 'local'>('dev_preview');
  const [switchingTier, setSwitchingTier] = useState(false);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [quota, setQuota] = useState<DailyQuota | null>(null);
  const [rules, setRules] = useState<PhoneticRule[]>([]);
  const [stats, setStats] = useState<PhonemeStat[]>([]);
  const [sentences, setSentences] = useState<DiagnosticSentence[]>([]);
  const [scenarios, setScenarios] = useState<ScenarioItem[]>([]);
  const [vocabPayload, setVocabPayload] = useState<DailyVocabPayload | null>(null);
  const [learnerMemory, setLearnerMemory] = useState<LearnerMemoryProfile | null>(null);
  const [practicePrompt, setPracticePrompt] = useState<{ sentence: string; word: string } | null>(
    null,
  );
  const [loading, setLoading] = useState(true);
  const [bootError, setBootError] = useState<string | null>(null);
  const [storyResult, setStoryResult] = useState<AccentAnalysisResult | null>(null);
  const [showWaitlist, setShowWaitlist] = useState(false);
  const [showAccount, setShowAccount] = useState(false);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    document.documentElement.dataset.theme = theme;
    document.documentElement.style.colorScheme = theme;
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', theme === 'dark' ? '#0B1220' : '#1B365D');
    }
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Ignore storage access errors
    }
  }, [theme]);

  const toggleTheme = () => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  };

  const t = TRANSLATIONS[uiLang];

  const navItems: Array<{
    key: TabKey;
    label: string;
    title: string;
    subtitle: string;
    icon: ReactNode;
  }> = [
    {
      key: 'live',
      label: t.navLiveCoach,
      title: t.liveTitle,
      subtitle: t.liveSubtitle,
      icon: <MicWaveIcon size={18} />,
    },
    {
      key: 'vocab',
      label: t.navVocab,
      title: t.vocabTitle,
      subtitle: t.vocabSubtitle,
      icon: <BookSparkIcon size={18} />,
    },
    {
      key: 'xray',
      label: t.navXray,
      title: t.xrayTitle,
      subtitle: t.xraySubtitle,
      icon: <ScanPulseIcon size={18} />,
    },
    {
      key: 'phonetics',
      label: t.navPhonetics,
      title: t.phoneticsTitle,
      subtitle: t.phoneticsSubtitle,
      icon: <RulesGridIcon size={18} />,
    },
    {
      key: 'roleplay',
      label: t.navRoleplay,
      title: t.roleplayTitle,
      subtitle: t.roleplaySubtitle,
      icon: <ArenaChatIcon size={18} />,
    },
  ];

  const activeNavItem = navItems.find((item) => item.key === tab) ?? navItems[0];

  const loadUserCatalogs = async (activeToken: string) => {
    // These two may wait for AI generation, so the rest of the app must not wait for them
    void fetchDailyVocab(activeToken).then(setVocabPayload, () => setVocabPayload(null));
    void fetchLearnerMemory(activeToken).then(
      (res) => setLearnerMemory(res.memory),
      () => setLearnerMemory(null),
    );
    const [phoneticsData, scenariosData] = await Promise.all([
      fetchPhoneticsAndRules(activeToken),
      fetchScenarios(activeToken),
    ]);
    setRules(phoneticsData.rules);
    setSentences(phoneticsData.diagnosticSentences);
    setStats(phoneticsData.stats);
    setScenarios(scenariosData);
  };

  useEffect(() => {
    let active = true;

    async function init() {
      try {
        const auth = await authenticateSession('uz_latn');
        if (!active || !auth) return; // No session yet: AuthGate is rendered below

        setToken(auth.token);
        setAuthMode(auth.mode);
        setUser(auth.user);
        setQuota(auth.quota);
        setUiLang(auth.user.uiLang);
        setTargetAccent(auth.user.targetAccent);

        const [phoneticsData, scenariosData, vocabData, memoryData] = await Promise.all([
          fetchPhoneticsAndRules(auth.token),
          fetchScenarios(auth.token),
          fetchDailyVocab(auth.token).catch(() => null),
          fetchLearnerMemory(auth.token).catch(() => ({ memory: null })),
        ]);
        if (!active) return;

        setRules(phoneticsData.rules);
        setSentences(phoneticsData.diagnosticSentences);
        setStats(phoneticsData.stats);
        setScenarios(scenariosData);
        setVocabPayload(vocabData);
        setLearnerMemory(memoryData.memory);
      } catch (err) {
        if (active) {
          setBootError(err instanceof Error ? err.message : 'Serverga ulanib bo‘lmadi');
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    void init();
    return () => {
      active = false;
    };
  }, []);

  const handleToggleDevPro = async () => {
    if (authMode === 'telegram' || switchingTier) return;
    setSwitchingTier(true);
    try {
      const nextPro = !(user?.isPro ?? false);
      const auth = await authenticateDevAccount(uiLang, nextPro);
      setToken(auth.token);
      setAuthMode(auth.mode);
      setUser(auth.user);
      setQuota(auth.quota);
      await loadUserCatalogs(auth.token);
    } finally {
      setSwitchingTier(false);
    }
  };

  const handleProgressUpdated = (p: UserProgressSnapshot) => {
    setUser((prev) =>
      prev
        ? {
            ...prev,
            cefrLevel: p.currentCefr,
            cefrScore: p.cefrScore,
            totalXp: p.totalXp,
            sessionsCount: p.sessionsCount,
            avgIntelligibility: p.avgIntelligibility,
            currentStreak: typeof p.currentStreak === 'number' ? p.currentStreak : prev.currentStreak,
            lastActiveDate:
              p.lastActiveDate !== undefined ? p.lastActiveDate : prev.lastActiveDate,
            practicedToday:
              p.practicedToday !== undefined ? p.practicedToday : prev.practicedToday,
            progress: p,
          }
        : prev,
    );
    if (token) {
      void fetchPhoneticsAndRules(token)
        .then((d) => setStats(d.stats))
        .catch(() => undefined);
      void fetchLearnerMemory(token)
        .then((res) => setLearnerMemory(res.memory))
        .catch(() => undefined);
    }
  };

  const refreshVocabAndMemory = () => {
    if (!token) return;
    void fetchDailyVocab(token)
      .then((d) => setVocabPayload(d))
      .catch(() => undefined);
    void fetchLearnerMemory(token)
      .then((res) => setLearnerMemory(res.memory))
      .catch(() => undefined);
  };

  const handleAuthenticated = async (payload: {
    token: string;
    user: UserProfile;
    quota: DailyQuota;
    mode: 'telegram' | 'dev_preview' | 'local';
  }) => {
    setToken(payload.token);
    setUser(payload.user);
    setQuota(payload.quota);
    setAuthMode(payload.mode);
    setUiLang(payload.user.uiLang);
    setTargetAccent(payload.user.targetAccent);
    await loadUserCatalogs(payload.token);
  };

  if (loading) {
    return (
      <main className="app-shell boot-center">
        <BrandMark size={56} />
        <p className="boot-title">Tilora AI</p>
        <p className="boot-sub">{t.slogan}</p>
      </main>
    );
  }

  if (bootError) {
    return (
      <main className="app-shell boot-center">
        <BrandMark size={48} />
        <p className="error-banner">{bootError}</p>
      </main>
    );
  }

  if (!token) {
    return (
      <AuthGate
        uiLang={uiLang}
        onChangeUiLang={setUiLang}
        onAuthenticated={(session) => {
          handleAuthenticated({ ...session, mode: 'local' }).catch((err: unknown) => {
            setBootError(err instanceof Error ? err.message : 'Serverga ulanib bo‘lmadi');
          });
        }}
      />
    );
  }

  return (
    <div className="app-shell">
      <aside className="desktop-sidebar" aria-label="Workspace sidebar">
        <div className="sidebar-brand">
          <BrandMark size={38} />
          <div className="sidebar-brand-text">
            <span className="brand-name">Tilora AI</span>
            <span className="brand-slogan">{t.slogan}</span>
          </div>
        </div>

        <nav className="sidebar-nav" aria-label="Primary workspace navigation">
          {navItems.map((item) => (
            <button
              key={item.key}
              type="button"
              className={tab === item.key ? 'sidebar-nav-btn active' : 'sidebar-nav-btn'}
              onClick={() => setTab(item.key)}
            >
              <span className="nav-icon-wrap">{item.icon}</span>
              <span className="nav-text-wrap">{item.label}</span>
            </button>
          ))}
        </nav>

        <div className="sidebar-footer">
          {user && (
            <button
              type="button"
              className="sidebar-learner-card"
              onClick={() => setShowAccount(true)}
            >
              <div className="sidebar-learner-top">
                {user.avatarUrl ? (
                  <img src={user.avatarUrl} alt={user.displayName} className="avatar-img-sm" />
                ) : (
                  <span className="avatar-fallback-sm">{getInitials(user.displayName)}</span>
                )}
                <div className="sidebar-learner-meta">
                  <strong>{user.displayName}</strong>
                  <span>{user.learningGoal}</span>
                </div>
                <span className="profile-pill-cefr">{user.cefrLevel}</span>
              </div>
              <div className="sidebar-cefr-bar">
                <div
                  className="sidebar-cefr-fill"
                  style={{
                    width: `${Math.max(8, user.progress?.progressWithinLevelPct ?? 20)}%`,
                  }}
                />
              </div>
              <div className="sidebar-learner-metrics">
                <span
                  className={
                    user.currentStreak > 0 ? 'sidebar-streak-badge is-hot' : 'sidebar-streak-badge'
                  }
                  title={t.accountStreakLabel}
                >
                  🔥 {t.streakDays(user.currentStreak)}
                </span>
                <span className="sidebar-xp-badge">⚡ {user.totalXp} XP</span>
              </div>
            </button>
          )}

          {quota && (
            <div className="sidebar-quota-box">
              <div className="sidebar-quota-row">
                <span>{t.quotaTestsLeft}</span>
                <strong>{quota.isPro ? '∞' : quota.accentTestsRemaining}</strong>
              </div>
              <div className="sidebar-quota-row">
                <span>{t.quotaVoiceLeft}</span>
                <strong>{quota.isPro ? '∞' : `${quota.voiceSecRemaining}s`}</strong>
              </div>
            </div>
          )}

          <div className="sidebar-lang-grid" role="group" aria-label="Language">
            {(Object.keys(LANG_LABELS) as UiLang[]).map((code) => (
              <button
                key={code}
                type="button"
                className={uiLang === code ? 'lang-btn active' : 'lang-btn'}
                onClick={() => setUiLang(code)}
              >
                {LANG_LABELS[code]}
              </button>
            ))}
          </div>

          <div className="sidebar-cta-row">
            <button
              type="button"
              className={user?.isPro ? 'btn-pro-pill is-active-pro sidebar-pro-btn' : 'btn-pro-pill sidebar-pro-btn'}
              onClick={() => (user?.isPro ? setShowAccount(true) : setShowWaitlist(true))}
            >
              {user?.isPro ? '✓ PRO ∞' : t.proCta}
            </button>
            {authMode === 'dev_preview' && (
              <button
                type="button"
                className="btn-dev-switch"
                disabled={switchingTier}
                onClick={() => void handleToggleDevPro()}
                title="Dev QA: PRO / Free almashtirish"
              >
                {user?.isPro ? 'Free' : 'PRO'}
              </button>
            )}
          </div>
        </div>
      </aside>

      <div className="workspace-main">
        <header className="top-bar mobile-only-bar">
          <div className="brand-row">
            <div className="brand-left">
              <BrandMark size={34} />
              <div>
                <span className="brand-name">Tilora AI</span>
                <span className="brand-slogan">{t.slogan}</span>
              </div>
            </div>

            <div className="brand-actions">
              <button
                type="button"
                className="btn-theme-toggle"
                onClick={toggleTheme}
                title={theme === 'dark' ? t.themeLightLabel : t.themeDarkLabel}
                aria-label={theme === 'dark' ? t.themeLightLabel : t.themeDarkLabel}
              >
                {theme === 'dark' ? '☀️' : '🌙'}
              </button>
              {user && (
                <button
                  type="button"
                  className="btn-profile-pill"
                  onClick={() => setShowAccount(true)}
                  title={t.accountTitle}
                >
                  {user.avatarUrl ? (
                    <img src={user.avatarUrl} alt={user.displayName} className="avatar-img-xs" />
                  ) : (
                    <span className="avatar-fallback-xs">{getInitials(user.displayName)}</span>
                  )}
                  <span className="profile-pill-name">{user.displayName.split(' ')[0]}</span>
                  <span
                    className={
                      user.currentStreak > 0 ? 'profile-pill-streak is-hot' : 'profile-pill-streak'
                    }
                    title={t.accountStreakLabel}
                  >
                    🔥{user.currentStreak}
                  </span>
                  <span className="profile-pill-cefr">{user.cefrLevel}</span>
                </button>
              )}
              <button
                type="button"
                className={user?.isPro ? 'btn-pro-pill is-active-pro' : 'btn-pro-pill'}
                onClick={() => (user?.isPro ? setShowAccount(true) : setShowWaitlist(true))}
              >
                {user?.isPro ? '✓ PRO ∞' : t.proCta}
              </button>
              {authMode === 'dev_preview' && (
                <button
                  type="button"
                  className="btn-dev-switch"
                  disabled={switchingTier}
                  onClick={() => void handleToggleDevPro()}
                  title="Dev QA: PRO / Free almashtirish"
                >
                  {user?.isPro ? 'Free' : 'PRO'}
                </button>
              )}
            </div>
          </div>

          <div className="meta-row">
            <div className="lang-switcher" role="group" aria-label="Language">
              {(Object.keys(LANG_LABELS) as UiLang[]).map((code) => (
                <button
                  key={code}
                  type="button"
                  className={uiLang === code ? 'lang-btn active' : 'lang-btn'}
                  onClick={() => setUiLang(code)}
                >
                  {LANG_LABELS[code]}
                </button>
              ))}
            </div>

            {quota && (
              <div className="quota-pill">
                <span>
                  {t.quotaTestsLeft} <strong>{quota.isPro ? '∞' : quota.accentTestsRemaining}</strong>
                </span>
                <span>
                  {t.quotaVoiceLeft} <strong>{quota.isPro ? '∞' : `${quota.voiceSecRemaining}s`}</strong>
                </span>
              </div>
            )}
          </div>
        </header>

        <header className="desktop-topbar">
          <div className="desktop-topbar-left">
            <span className="desktop-view-kicker">Tilora Studio</span>
            <h2 className="desktop-view-title">{activeNavItem.title}</h2>
          </div>

          <div className="desktop-topbar-right">
            <button
              type="button"
              className="btn-theme-toggle"
              onClick={toggleTheme}
              title={theme === 'dark' ? t.themeLightLabel : t.themeDarkLabel}
              aria-label={theme === 'dark' ? t.themeLightLabel : t.themeDarkLabel}
            >
              {theme === 'dark' ? '☀️' : '🌙'}
            </button>

            {learnerMemory && (
              <button
                type="button"
                className="desktop-memory-pill"
                onClick={() => setShowAccount(true)}
                title={learnerMemory.personaSummary}
              >
                <span className="memory-dot" />
                <span>{t.memoryTitle}</span>
              </button>
            )}

            <div className="accent-toggle" role="group" aria-label="Target Accent">
              <button
                type="button"
                className={targetAccent === 'US' ? 'pill active' : 'pill'}
                onClick={() => setTargetAccent('US')}
              >
                US
              </button>
              <button
                type="button"
                className={targetAccent === 'UK' ? 'pill active' : 'pill'}
                onClick={() => setTargetAccent('UK')}
              >
                UK
              </button>
            </div>

            {user && (
              <button
                type="button"
                className="btn-profile-pill"
                onClick={() => setShowAccount(true)}
                title={t.accountTitle}
              >
                {user.avatarUrl ? (
                  <img src={user.avatarUrl} alt={user.displayName} className="avatar-img-xs" />
                ) : (
                  <span className="avatar-fallback-xs">{getInitials(user.displayName)}</span>
                )}
                <span className="profile-pill-name">{user.displayName.split(' ')[0]}</span>
                <span
                  className={
                    user.currentStreak > 0 ? 'profile-pill-streak is-hot' : 'profile-pill-streak'
                  }
                  title={t.accountStreakLabel}
                >
                  🔥{user.currentStreak}
                </span>
                <span className="profile-pill-cefr">{user.cefrLevel}</span>
              </button>
            )}
          </div>
        </header>

        <main className="content-area">
        {tab === 'live' && user && (
          <LiveVoiceCoach
            token={token}
            user={user}
            uiLang={uiLang}
            targetAccent={targetAccent}
            onChangeAccent={setTargetAccent}
            sentences={sentences}
            learnerMemory={learnerMemory}
            targetVocab={vocabPayload?.targetForChat ?? []}
            practicePrompt={practicePrompt}
            onClearPracticePrompt={() => setPracticePrompt(null)}
            onVocabUsedInChat={refreshVocabAndMemory}
            onOpenAccount={() => setShowAccount(true)}
            onQuotaUpdated={setQuota}
            onProgressUpdated={handleProgressUpdated}
            onOpenWaitlist={() => setShowWaitlist(true)}
          />
        )}

        {tab === 'vocab' && user && (
          <VocabularyLab
            token={token}
            user={user}
            uiLang={uiLang}
            targetAccent={targetAccent}
            vocab={vocabPayload}
            onVocabUpdated={setVocabPayload}
            onPracticeSentenceInChat={(sentence, word) => {
              setPracticePrompt({ sentence, word });
              setTab('live');
            }}
          />
        )}

        {tab === 'xray' && (
          <AccentXRay
            token={token}
            uiLang={uiLang}
            targetAccent={targetAccent}
            onChangeAccent={setTargetAccent}
            sentences={sentences}
            rules={rules}
            quota={quota}
            onQuotaUpdated={setQuota}
            onProgressUpdated={handleProgressUpdated}
            onOpenStoryCard={setStoryResult}
            onOpenWaitlist={() => setShowWaitlist(true)}
          />
        )}

        {tab === 'phonetics' && (
          <PhoneticsLibrary
            token={token}
            uiLang={uiLang}
            targetAccent={targetAccent}
            rules={rules}
            stats={stats}
          />
        )}

        {tab === 'roleplay' && user && (
          <RoleplayArena
            token={token}
            user={user}
            uiLang={uiLang}
            targetAccent={targetAccent}
            isPro={user.isPro}
            scenarios={scenarios}
            onQuotaUpdated={setQuota}
            onProgressUpdated={handleProgressUpdated}
            onOpenWaitlist={() => setShowWaitlist(true)}
          />
        )}
        </main>
      </div>

      <nav className="bottom-nav bottom-nav-5" aria-label="Primary navigation">
        {navItems.map((item) => (
          <button
            key={item.key}
            type="button"
            className={tab === item.key ? 'nav-btn active' : 'nav-btn'}
            onClick={() => setTab(item.key)}
          >
            <span className="mobile-nav-icon">{item.icon}</span>
            <span className="mobile-nav-lbl">{item.label}</span>
          </button>
        ))}
      </nav>

      {storyResult && (
        <ViralStoryCard
          result={storyResult}
          rules={rules}
          uiLang={uiLang}
          onClose={() => setStoryResult(null)}
        />
      )}

      {showWaitlist && (
        <ProWaitlistModal
          token={token}
          uiLang={uiLang}
          onClose={() => setShowWaitlist(false)}
        />
      )}

      {showAccount && user && (
        <AccountModal
          token={token}
          user={user}
          uiLang={uiLang}
          targetAccent={targetAccent}
          rules={rules}
          stats={stats}
          memory={learnerMemory}
          authMode={authMode}
          onClose={() => setShowAccount(false)}
          onAuthenticated={(payload) => void handleAuthenticated(payload)}
          onProfileUpdated={({ user: updatedUser, quota: updatedQuota }) => {
            setUser(updatedUser);
            setQuota(updatedQuota);
            setTargetAccent(updatedUser.targetAccent);
          }}
          onMemoryUpdated={setLearnerMemory}
        />
      )}
    </div>
  );
}

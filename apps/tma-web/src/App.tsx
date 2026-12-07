import { useEffect, useState } from 'react';
import { AccentXRay } from './components/AccentXRay.tsx';
import { AccountModal, getInitials } from './components/AccountModal.tsx';
import { BrandMark } from './components/BrandMark.tsx';
import { LiveVoiceCoach } from './components/LiveVoiceCoach.tsx';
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

export function App() {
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

  const t = TRANSLATIONS[uiLang];

  const loadUserCatalogs = async (activeToken: string) => {
    const [phoneticsData, scenariosData, vocabData, memoryData] = await Promise.all([
      fetchPhoneticsAndRules(activeToken),
      fetchScenarios(activeToken),
      fetchDailyVocab(activeToken).catch(() => null),
      fetchLearnerMemory(activeToken).catch(() => ({ memory: null })),
    ]);
    setRules(phoneticsData.rules);
    setSentences(phoneticsData.diagnosticSentences);
    setStats(phoneticsData.stats);
    setScenarios(scenariosData);
    setVocabPayload(vocabData);
    setLearnerMemory(memoryData.memory);
  };

  useEffect(() => {
    let active = true;

    async function init() {
      try {
        const auth = await authenticateSession('uz_latn');
        if (!active) return;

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

  if (bootError || !token) {
    return (
      <main className="app-shell boot-center">
        <BrandMark size={48} />
        <p className="error-banner">{bootError ?? 'Auth error'}</p>
      </main>
    );
  }

  return (
    <div className="app-shell">
      <header className="top-bar">
        <div className="brand-row">
          <div className="brand-left">
            <BrandMark size={34} />
            <div>
              <span className="brand-name">Tilora AI</span>
              <span className="brand-slogan">{t.slogan}</span>
            </div>
          </div>

          <div className="brand-actions">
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

      <nav className="bottom-nav bottom-nav-5" aria-label="Primary navigation">
        <button
          type="button"
          className={tab === 'live' ? 'nav-btn active' : 'nav-btn'}
          onClick={() => setTab('live')}
        >
          {t.navLiveCoach}
        </button>
        <button
          type="button"
          className={tab === 'vocab' ? 'nav-btn active' : 'nav-btn'}
          onClick={() => setTab('vocab')}
        >
          {t.navVocab}
        </button>
        <button
          type="button"
          className={tab === 'xray' ? 'nav-btn active' : 'nav-btn'}
          onClick={() => setTab('xray')}
        >
          {t.navXray}
        </button>
        <button
          type="button"
          className={tab === 'phonetics' ? 'nav-btn active' : 'nav-btn'}
          onClick={() => setTab('phonetics')}
        >
          {t.navPhonetics}
        </button>
        <button
          type="button"
          className={tab === 'roleplay' ? 'nav-btn active' : 'nav-btn'}
          onClick={() => setTab('roleplay')}
        >
          {t.navRoleplay}
        </button>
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

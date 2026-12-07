import { useEffect, useState } from 'react';
import { AccentXRay } from './components/AccentXRay.tsx';
import { BrandMark } from './components/BrandMark.tsx';
import { LiveVoiceCoach } from './components/LiveVoiceCoach.tsx';
import { PhoneticsLibrary } from './components/PhoneticsLibrary.tsx';
import { ProWaitlistModal } from './components/ProWaitlistModal.tsx';
import { RoleplayArena } from './components/RoleplayArena.tsx';
import { ViralStoryCard } from './components/ViralStoryCard.tsx';
import { LANG_LABELS, TRANSLATIONS } from './i18n/translations.ts';
import {
  authenticateDevAccount,
  authenticateSession,
  fetchPhoneticsAndRules,
  fetchScenarios,
} from './lib/apiClient.ts';
import type {
  AccentAnalysisResult,
  AccentTarget,
  DailyQuota,
  DiagnosticSentence,
  PhonemeStat,
  PhoneticRule,
  ScenarioItem,
  UiLang,
  UserProfile,
} from './types.ts';

type TabKey = 'live' | 'xray' | 'phonetics' | 'roleplay';

export function App() {
  const [uiLang, setUiLang] = useState<UiLang>('uz_latn');
  const [targetAccent, setTargetAccent] = useState<AccentTarget>('US');
  const [tab, setTab] = useState<TabKey>('live');
  const [token, setToken] = useState<string | null>(null);
  const [authMode, setAuthMode] = useState<'telegram' | 'dev_preview'>('dev_preview');
  const [switchingTier, setSwitchingTier] = useState(false);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [quota, setQuota] = useState<DailyQuota | null>(null);
  const [rules, setRules] = useState<PhoneticRule[]>([]);
  const [stats, setStats] = useState<PhonemeStat[]>([]);
  const [sentences, setSentences] = useState<DiagnosticSentence[]>([]);
  const [scenarios, setScenarios] = useState<ScenarioItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [bootError, setBootError] = useState<string | null>(null);
  const [storyResult, setStoryResult] = useState<AccentAnalysisResult | null>(null);
  const [showWaitlist, setShowWaitlist] = useState(false);

  const t = TRANSLATIONS[uiLang];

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

        const [phoneticsData, scenariosData] = await Promise.all([
          fetchPhoneticsAndRules(auth.token),
          fetchScenarios(auth.token),
        ]);
        if (!active) return;

        setRules(phoneticsData.rules);
        setSentences(phoneticsData.diagnosticSentences);
        setStats(phoneticsData.stats);
        setScenarios(scenariosData);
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
    if (authMode !== 'dev_preview' || switchingTier) return;
    setSwitchingTier(true);
    try {
      const nextPro = !(user?.isPro ?? false);
      const auth = await authenticateDevAccount(uiLang, nextPro);
      setToken(auth.token);
      setUser(auth.user);
      setQuota(auth.quota);
      const [phoneticsData, scenariosData] = await Promise.all([
        fetchPhoneticsAndRules(auth.token),
        fetchScenarios(auth.token),
      ]);
      setRules(phoneticsData.rules);
      setSentences(phoneticsData.diagnosticSentences);
      setStats(phoneticsData.stats);
      setScenarios(scenariosData);
    } finally {
      setSwitchingTier(false);
    }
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
            {authMode === 'dev_preview' && (
              <button
                type="button"
                className="btn-dev-switch"
                disabled={switchingTier}
                onClick={() => void handleToggleDevPro()}
                title="Dev QA: PRO / Free almashtirish"
              >
                {user?.isPro ? 'PRO QA ⇄ Free' : 'Free ⇄ PRO QA'}
              </button>
            )}
            <button
              type="button"
              className={user?.isPro ? 'btn-pro-pill is-active-pro' : 'btn-pro-pill'}
              onClick={() => setShowWaitlist(true)}
            >
              {user?.isPro ? '✓ PRO QA ∞' : t.proCta}
            </button>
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
        {tab === 'live' && (
          <LiveVoiceCoach
            token={token}
            uiLang={uiLang}
            targetAccent={targetAccent}
            onChangeAccent={setTargetAccent}
            sentences={sentences}
            onQuotaUpdated={setQuota}
            onOpenWaitlist={() => setShowWaitlist(true)}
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

        {tab === 'roleplay' && (
          <RoleplayArena
            token={token}
            uiLang={uiLang}
            targetAccent={targetAccent}
            isPro={user?.isPro ?? false}
            scenarios={scenarios}
            onQuotaUpdated={setQuota}
            onOpenWaitlist={() => setShowWaitlist(true)}
          />
        )}
      </main>

      <nav className="bottom-nav bottom-nav-4" aria-label="Primary navigation">
        <button
          type="button"
          className={tab === 'live' ? 'nav-btn active' : 'nav-btn'}
          onClick={() => setTab('live')}
        >
          {t.navLiveCoach}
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
    </div>
  );
}

import { useRef, useState, type ChangeEvent } from 'react';
import { TRANSLATIONS } from '../i18n/translations.ts';
import {
  loginAccount,
  refreshLearnerMemory,
  registerAccount,
  updateAccountProfile,
} from '../lib/apiClient.ts';
import type {
  AccentTarget,
  DailyQuota,
  LearnerMemoryProfile,
  PhonemeStat,
  PhoneticRule,
  UiLang,
  UserProfile,
} from '../types.ts';

interface AccountModalProps {
  token: string;
  user: UserProfile;
  uiLang: UiLang;
  targetAccent: AccentTarget;
  rules: PhoneticRule[];
  stats: PhonemeStat[];
  memory: LearnerMemoryProfile | null;
  authMode: 'telegram' | 'dev_preview' | 'local';
  onClose: () => void;
  onAuthenticated: (payload: {
    token: string;
    user: UserProfile;
    quota: DailyQuota;
    mode: 'telegram' | 'dev_preview' | 'local';
  }) => void;
  onProfileUpdated: (payload: { user: UserProfile; quota: DailyQuota }) => void;
  onMemoryUpdated: (memory: LearnerMemoryProfile | null) => void;
}

type ModalTab = 'profile' | 'login' | 'register';

const LEARNING_GOALS = [
  { id: 'IELTS', label: 'IELTS Speaking' },
  { id: 'DTM_C1', label: 'DTM B2 / C1' },
  { id: 'IT', label: 'IT / Upwork' },
  { id: 'DISPATCH', label: 'US Dispatch' },
  { id: 'VISA', label: 'US Visa / Travel' },
];

async function resizeImageToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Rasmni o‘qib bo‘lmadi'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Yaroqsiz rasm formati'));
      img.onload = () => {
        const size = 220;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas mavjud emas'));
          return;
        }
        const minSide = Math.min(img.width, img.height);
        const sx = (img.width - minSide) / 2;
        const sy = (img.height - minSide) / 2;
        ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
        resolve(canvas.toDataURL('image/jpeg', 0.85));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'T';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

export function AccountModal(props: AccountModalProps) {
  const t = TRANSLATIONS[props.uiLang];
  const [modalTab, setModalTab] = useState<ModalTab>('profile');

  // Profile state
  const [displayName, setDisplayName] = useState(props.user.displayName);
  const [avatarUrl, setAvatarUrl] = useState<string | null>(props.user.avatarUrl);
  const [learningGoal, setLearningGoal] = useState(props.user.learningGoal || 'IELTS');
  const [profileAccent, setProfileAccent] = useState<AccentTarget>(props.user.targetAccent);
  const [savingProfile, setSavingProfile] = useState(false);
  const [refreshingMemory, setRefreshingMemory] = useState(false);
  const [profileSavedMsg, setProfileSavedMsg] = useState<string | null>(null);

  // Login state
  const [loginIdentifier, setLoginIdentifier] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [authLoading, setAuthLoading] = useState(false);

  // Register state
  const [regDisplayName, setRegDisplayName] = useState('');
  const [regUsername, setRegUsername] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regGoal, setRegGoal] = useState('IELTS');
  const [regAccent, setRegAccent] = useState<AccentTarget>(props.targetAccent);
  const [regAvatar, setRegAvatar] = useState<string | null>(null);
  const [regPro, setRegPro] = useState(true);

  const [errMsg, setErrMsg] = useState<string | null>(null);

  const profileFileRef = useRef<HTMLInputElement | null>(null);
  const regFileRef = useRef<HTMLInputElement | null>(null);

  const progress = props.user.progress;

  const handleRefreshMemory = async () => {
    if (refreshingMemory) return;
    setRefreshingMemory(true);
    setErrMsg(null);
    try {
      const res = await refreshLearnerMemory(props.token);
      props.onMemoryUpdated(res.memory);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'AI tahlilida xato');
    } finally {
      setRefreshingMemory(false);
    }
  };

  const handleAvatarSelected = async (
    e: ChangeEvent<HTMLInputElement>,
    target: 'profile' | 'register',
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrMsg(null);
    try {
      const dataUrl = await resizeImageToDataUrl(file);
      if (target === 'profile') {
        setAvatarUrl(dataUrl);
        setSavingProfile(true);
        const updated = await updateAccountProfile(props.token, { avatarUrl: dataUrl });
        props.onProfileUpdated(updated);
        setProfileSavedMsg(t.accountSavedOk);
      } else {
        setRegAvatar(dataUrl);
      }
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Rasm yuklashda xato');
    } finally {
      setSavingProfile(false);
      e.target.value = '';
    }
  };

  const handleSaveProfile = async () => {
    if (!displayName.trim() || savingProfile) return;
    setSavingProfile(true);
    setErrMsg(null);
    setProfileSavedMsg(null);
    try {
      const updated = await updateAccountProfile(props.token, {
        displayName: displayName.trim(),
        avatarUrl,
        learningGoal,
        targetAccent: profileAccent,
        uiLang: props.uiLang,
      });
      props.onProfileUpdated(updated);
      setProfileSavedMsg(t.accountSavedOk);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Saqlashda xato');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleRemoveAvatar = async () => {
    setAvatarUrl(null);
    setSavingProfile(true);
    setErrMsg(null);
    try {
      const updated = await updateAccountProfile(props.token, { avatarUrl: null });
      props.onProfileUpdated(updated);
      setProfileSavedMsg(t.accountSavedOk);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Xato');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleLogin = async (identifier: string, password: string) => {
    if (!identifier.trim() || !password || authLoading) return;
    setAuthLoading(true);
    setErrMsg(null);
    try {
      const res = await loginAccount(identifier, password);
      props.onAuthenticated({ ...res, mode: 'local' });
      props.onClose();
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Kirishda xato');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleRegister = async () => {
    if (!regUsername.trim() || !regPassword || !regDisplayName.trim() || authLoading) return;
    setAuthLoading(true);
    setErrMsg(null);
    try {
      const res = await registerAccount({
        username: regUsername.trim(),
        email: regEmail.trim() || undefined,
        displayName: regDisplayName.trim(),
        password: regPassword,
        uiLang: props.uiLang,
        targetAccent: regAccent,
        learningGoal: regGoal,
        avatarUrl: regAvatar,
        enablePro: props.authMode !== 'telegram' ? regPro : false,
      });
      props.onAuthenticated({ ...res, mode: 'local' });
      props.onClose();
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Ro‘yxatdan o‘tishda xato');
    } finally {
      setAuthLoading(false);
    }
  };

  const topStats = [...props.stats]
    .filter((s) => s.attempts > 0)
    .sort((a, b) => a.avgScore - b.avgScore)
    .slice(0, 4);

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true">
      <div className="modal-sheet account-sheet">
        <div className="modal-head">
          <h3>{t.accountTitle}</h3>
          <button type="button" className="btn-ghost btn-sm" onClick={props.onClose}>
            {t.closeBtn}
          </button>
        </div>

        <div className="account-tabs">
          <button
            type="button"
            className={modalTab === 'profile' ? 'pill active' : 'pill'}
            onClick={() => {
              setModalTab('profile');
              setErrMsg(null);
            }}
          >
            {t.accountTabProfile}
          </button>
          <button
            type="button"
            className={modalTab === 'login' ? 'pill active' : 'pill'}
            onClick={() => {
              setModalTab('login');
              setErrMsg(null);
            }}
          >
            {t.accountTabLogin}
          </button>
          <button
            type="button"
            className={modalTab === 'register' ? 'pill active' : 'pill'}
            onClick={() => {
              setModalTab('register');
              setErrMsg(null);
            }}
          >
            {t.accountTabRegister}
          </button>
        </div>

        {errMsg && <div className="error-banner">{errMsg}</div>}

        {modalTab === 'profile' && (
          <div className="account-section account-profile-grid">
            <div className="account-col">
            <div className="profile-header-card">
              <div className="avatar-column">
                {avatarUrl ? (
                  <img src={avatarUrl} alt={displayName} className="avatar-img-lg" />
                ) : (
                  <div className="avatar-fallback-lg">{getInitials(displayName)}</div>
                )}
              </div>

              <div className="profile-meta-col">
                <div className="profile-name-row">
                  <strong>{props.user.displayName}</strong>
                  <span className={props.user.isPro ? 'tier-badge pro' : 'tier-badge free'}>
                    {props.user.isPro ? t.accountProActive : t.accountFreePlan}
                  </span>
                </div>
                {props.user.username && (
                  <span className="profile-handle">@{props.user.username}</span>
                )}
                <div className="avatar-btn-row">
                  <input
                    ref={profileFileRef}
                    type="file"
                    accept="image/*"
                    style={{ display: 'none' }}
                    onChange={(e) => void handleAvatarSelected(e, 'profile')}
                  />
                  <button
                    type="button"
                    className="btn-secondary btn-compact"
                    disabled={savingProfile}
                    onClick={() => profileFileRef.current?.click()}
                  >
                    📷 {t.accountAvatarUpload}
                  </button>
                  {avatarUrl && (
                    <button
                      type="button"
                      className="btn-ghost btn-sm"
                      disabled={savingProfile}
                      onClick={() => void handleRemoveAvatar()}
                    >
                      {t.accountAvatarRemove}
                    </button>
                  )}
                </div>
              </div>
            </div>

            <div className="cefr-card">
              <div className="cefr-card-top">
                <div>
                  <span className="cefr-kicker">{t.accountLevelTitle}</span>
                  <div className="cefr-score-row">
                    <span className="cefr-big-badge">{progress.currentCefr}</span>
                    <span className="cefr-points">{progress.cefrScore}/100</span>
                  </div>
                </div>
                <div className="cefr-card-pills">
                  <span
                    className={
                      props.user.currentStreak > 0 ? 'streak-pill is-hot' : 'streak-pill'
                    }
                    title={t.accountStreakLabel}
                  >
                    🔥 {t.streakDays(props.user.currentStreak)}
                  </span>
                  <span className="xp-pill">⚡ {props.user.totalXp} XP</span>
                </div>
              </div>

              <div className="cefr-bar-track">
                <div
                  className="cefr-bar-fill"
                  style={{ width: `${Math.max(6, progress.progressWithinLevelPct)}%` }}
                />
              </div>
              <p className="cefr-next-label">
                {progress.nextLevel
                  ? t.accountCefrNext(progress.nextLevel, progress.pointsToNextLevel)
                  : t.accountCefrMax}
              </p>

              <div className="cefr-mini-stats">
                <div>
                  <strong>{Math.round(progress.avgIntelligibility)}%</strong>
                  <span>{t.accountAvgIntell}</span>
                </div>
                <div>
                  <strong>{progress.sessionsCount}</strong>
                  <span>{t.accountSessionsCount}</span>
                </div>
                <div>
                  <strong>🔥 {props.user.currentStreak}</strong>
                  <span>{t.accountStreakLabel}</span>
                </div>
                <div>
                  <strong>{props.user.learningGoal}</strong>
                  <span>{t.accountGoalLabel}</span>
                </div>
              </div>
            </div>

            {topStats.length > 0 && (
              <div className="phoneme-progress-card">
                <strong className="section-label">{t.accountWeakPhonemes}</strong>
                {topStats.map((st) => {
                  const rule = props.rules.find((r) => r.id === st.ruleId);
                  return (
                    <div key={st.ruleId} className="phoneme-stat-row">
                      <span>{rule ? rule.title[props.uiLang] : `#${st.ruleId}`}</span>
                      <strong>{Math.round(st.avgScore)}%</strong>
                    </div>
                  );
                })}
              </div>
            )}
            </div>

            <div className="account-col">
              <div className="memory-card">
              <div className="memory-card-head">
                <strong>🧠 {t.memoryTitle}</strong>
                <button
                  type="button"
                  className="btn-secondary btn-compact"
                  disabled={refreshingMemory}
                  onClick={() => void handleRefreshMemory()}
                >
                  {refreshingMemory ? '...' : `↺ ${t.memoryRefreshBtn}`}
                </button>
              </div>
              {props.memory ? (
                <div className="memory-body">
                  <p className="memory-summary-text">
                    {props.memory.summaryLocalized || props.memory.personaSummary}
                  </p>
                  {props.memory.knownFacts.length > 0 && (
                    <div className="memory-group">
                      <span className="memory-group-lbl">{t.memoryFactsLabel}:</span>
                      <div className="memory-tags">
                        {props.memory.knownFacts.map((fact, idx) => (
                          <span key={idx} className="memory-tag">
                            {fact}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                  {props.memory.weaknesses.length > 0 && (
                    <div className="memory-group">
                      <span className="memory-group-lbl">{t.memoryWeaknessesLabel}:</span>
                      <div className="memory-tags">
                        {props.memory.weaknesses.map((w, idx) => (
                          <span key={idx} className="memory-tag warn">
                            {w}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                  {props.memory.recommendedFocus.length > 0 && (
                    <div className="memory-group">
                      <span className="memory-group-lbl">{t.memoryFocusLabel}:</span>
                      <ul className="memory-focus-list">
                        {props.memory.recommendedFocus.slice(0, 3).map((item, idx) => (
                          <li key={idx}>{item}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              ) : (
                <p className="memory-summary-text">{t.liveNoSavedChats}</p>
              )}
            </div>

            <div className="form-grid">
              <label className="field-label">
                <span>{t.accountDisplayName}</span>
                <input
                  type="text"
                  className="field-input"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                />
              </label>

              <div className="field-row-2">
                <label className="field-label">
                  <span>{t.accountGoalLabel}</span>
                  <select
                    className="field-input"
                    value={learningGoal}
                    onChange={(e) => setLearningGoal(e.target.value)}
                  >
                    {LEARNING_GOALS.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="field-label">
                  <span>Accent</span>
                  <select
                    className="field-input"
                    value={profileAccent}
                    onChange={(e) => setProfileAccent(e.target.value as AccentTarget)}
                  >
                    <option value="US">US</option>
                    <option value="UK">UK</option>
                  </select>
                </label>
              </div>
            </div>

            {profileSavedMsg && <div className="success-banner">{profileSavedMsg}</div>}

            <button
              type="button"
              className="btn-teal btn-big"
              disabled={savingProfile}
              onClick={() => void handleSaveProfile()}
            >
              {savingProfile ? '...' : t.accountSaveBtn}
            </button>

              <button
                type="button"
                className="btn-secondary btn-big"
                onClick={() => setModalTab('register')}
              >
                + {t.accountSwitchBtn}
              </button>
            </div>
          </div>
        )}

        {modalTab === 'login' && (
          <div className="account-section">
            <div className="form-grid">
              <label className="field-label">
                <span>{t.accountUsername} / Email</span>
                <input
                  type="text"
                  className="field-input"
                  value={loginIdentifier}
                  onChange={(e) => setLoginIdentifier(e.target.value)}
                  placeholder="samandar_pro"
                />
              </label>
              <label className="field-label">
                <span>{t.accountPassword}</span>
                <input
                  type="password"
                  className="field-input"
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                  placeholder="••••••••"
                />
              </label>
            </div>

            <button
              type="button"
              className="btn-primary btn-big"
              disabled={authLoading}
              onClick={() => void handleLogin(loginIdentifier, loginPassword)}
            >
              {authLoading ? '...' : t.accountSignInBtn}
            </button>

            <div className="pro-seed-box">
              <div className="pro-seed-meta">
                <strong>Samandar (PRO)</strong>
                <span>samandar_pro · TiloraPro2026!</span>
              </div>
              <button
                type="button"
                className="btn-teal btn-compact"
                disabled={authLoading}
                onClick={() => void handleLogin('samandar_pro', 'TiloraPro2026!')}
              >
                {t.accountQuickProBtn}
              </button>
            </div>
          </div>
        )}

        {modalTab === 'register' && (
          <div className="account-section">
            <div className="reg-avatar-row">
              {regAvatar ? (
                <img src={regAvatar} alt="Avatar" className="avatar-img-md" />
              ) : (
                <div className="avatar-fallback-md">{getInitials(regDisplayName || 'U')}</div>
              )}
              <input
                ref={regFileRef}
                type="file"
                accept="image/*"
                style={{ display: 'none' }}
                onChange={(e) => void handleAvatarSelected(e, 'register')}
              />
              <button
                type="button"
                className="btn-secondary btn-compact"
                onClick={() => regFileRef.current?.click()}
              >
                📷 {t.accountAvatarUpload}
              </button>
            </div>

            <div className="form-grid">
              <label className="field-label">
                <span>{t.accountDisplayName}</span>
                <input
                  type="text"
                  className="field-input"
                  value={regDisplayName}
                  onChange={(e) => setRegDisplayName(e.target.value)}
                  placeholder="Samandar"
                />
              </label>
              <label className="field-label">
                <span>{t.accountUsername}</span>
                <input
                  type="text"
                  className="field-input"
                  value={regUsername}
                  onChange={(e) => setRegUsername(e.target.value)}
                  placeholder="samandar_uz"
                />
              </label>
              <label className="field-label">
                <span>{t.accountEmailOptional}</span>
                <input
                  type="email"
                  className="field-input"
                  value={regEmail}
                  onChange={(e) => setRegEmail(e.target.value)}
                  placeholder="name@example.uz"
                />
              </label>
              <label className="field-label">
                <span>{t.accountPassword}</span>
                <input
                  type="password"
                  className="field-input"
                  value={regPassword}
                  onChange={(e) => setRegPassword(e.target.value)}
                  placeholder="••••••"
                />
              </label>

              <div className="field-row-2">
                <label className="field-label">
                  <span>{t.accountGoalLabel}</span>
                  <select
                    className="field-input"
                    value={regGoal}
                    onChange={(e) => setRegGoal(e.target.value)}
                  >
                    {LEARNING_GOALS.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="field-label">
                  <span>Accent</span>
                  <select
                    className="field-input"
                    value={regAccent}
                    onChange={(e) => setRegAccent(e.target.value as AccentTarget)}
                  >
                    <option value="US">US</option>
                    <option value="UK">UK</option>
                  </select>
                </label>
              </div>

              {props.authMode !== 'telegram' && (
                <label className="optin-row">
                  <input
                    type="checkbox"
                    checked={regPro}
                    onChange={(e) => setRegPro(e.target.checked)}
                  />
                  <span>PRO rejimda yaratish (QA / Sinov ∞)</span>
                </label>
              )}
            </div>

            <button
              type="button"
              className="btn-teal btn-big"
              disabled={authLoading}
              onClick={() => void handleRegister()}
            >
              {authLoading ? '...' : t.accountCreateBtn}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

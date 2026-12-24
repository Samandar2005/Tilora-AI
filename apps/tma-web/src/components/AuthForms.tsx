import { useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { TRANSLATIONS } from '../i18n/translations.ts';
import { loginAccount, registerAccount } from '../lib/apiClient.ts';
import { getInitials, LEARNING_GOALS, resizeImageToDataUrl } from '../lib/profileHelpers.ts';
import type { AccentTarget, DailyQuota, UiLang, UserProfile } from '../types.ts';

export interface AuthSession {
  token: string;
  user: UserProfile;
  quota: DailyQuota;
}

export function LoginForm(props: {
  uiLang: UiLang;
  onAuthenticated: (session: AuthSession) => void;
}) {
  const t = TRANSLATIONS[props.uiLang];
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!identifier.trim() || !password || loading) return;
    setLoading(true);
    setErrMsg(null);
    try {
      props.onAuthenticated(await loginAccount(identifier, password));
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Kirishda xato');
    } finally {
      setLoading(false);
    }
  };

  return (
    <form className="account-section" onSubmit={(e) => void handleSubmit(e)}>
      {errMsg && <div className="error-banner">{errMsg}</div>}
      <div className="form-grid">
        <label className="field-label">
          <span>{t.accountUsername} / Email</span>
          <input
            type="text"
            className="field-input"
            autoComplete="username"
            required
            value={identifier}
            onChange={(e) => setIdentifier(e.target.value)}
            placeholder="username"
          />
        </label>
        <label className="field-label">
          <span>{t.accountPassword}</span>
          <input
            type="password"
            className="field-input"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="••••••••"
          />
        </label>
      </div>

      <button type="submit" className="btn-primary btn-big" disabled={loading}>
        {loading ? '...' : t.accountSignInBtn}
      </button>
    </form>
  );
}

export function RegisterForm(props: {
  uiLang: UiLang;
  defaultAccent: AccentTarget;
  /** Local dev server only: the API ignores `enablePro` outside APP_ENV=development. */
  offerDevPro: boolean;
  onAuthenticated: (session: AuthSession) => void;
}) {
  const t = TRANSLATIONS[props.uiLang];
  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [goal, setGoal] = useState('IELTS');
  const [accent, setAccent] = useState<AccentTarget>(props.defaultAccent);
  const [avatar, setAvatar] = useState<string | null>(null);
  const [devPro, setDevPro] = useState(true);
  const [loading, setLoading] = useState(false);
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const handleAvatarSelected = async (e: ChangeEvent<HTMLInputElement>) => {
    const input = e.target;
    const file = input.files?.[0];
    if (!file) return;
    setErrMsg(null);
    try {
      setAvatar(await resizeImageToDataUrl(file));
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Rasm yuklashda xato');
    } finally {
      input.value = '';
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!username.trim() || !password || !displayName.trim() || loading) return;
    setLoading(true);
    setErrMsg(null);
    try {
      props.onAuthenticated(
        await registerAccount({
          username: username.trim(),
          email: email.trim() || undefined,
          displayName: displayName.trim(),
          password,
          uiLang: props.uiLang,
          targetAccent: accent,
          learningGoal: goal,
          avatarUrl: avatar,
          enablePro: props.offerDevPro && devPro,
        }),
      );
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Ro‘yxatdan o‘tishda xato');
    } finally {
      setLoading(false);
    }
  };

  return (
    <form className="account-section" onSubmit={(e) => void handleSubmit(e)}>
      {errMsg && <div className="error-banner">{errMsg}</div>}
      <div className="reg-avatar-row">
        {avatar ? (
          <img src={avatar} alt="Avatar" className="avatar-img-md" />
        ) : (
          <div className="avatar-fallback-md">{getInitials(displayName || 'U')}</div>
        )}
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          style={{ display: 'none' }}
          onChange={(e) => void handleAvatarSelected(e)}
        />
        <button
          type="button"
          className="btn-secondary btn-compact"
          onClick={() => fileRef.current?.click()}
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
            autoComplete="name"
            required
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            placeholder="Dilnoza"
          />
        </label>
        <label className="field-label">
          <span>{t.accountUsername}</span>
          <input
            type="text"
            className="field-input"
            autoComplete="username"
            required
            minLength={3}
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder="dilnoza_uz"
          />
        </label>
        <label className="field-label">
          <span>{t.accountEmailOptional}</span>
          <input
            type="email"
            className="field-input"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="name@example.uz"
          />
        </label>
        <label className="field-label">
          <span>{t.accountPassword}</span>
          <input
            type="password"
            className="field-input"
            autoComplete="new-password"
            required
            minLength={6}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="••••••"
          />
        </label>

        <div className="field-row-2">
          <label className="field-label">
            <span>{t.accountGoalLabel}</span>
            <select className="field-input" value={goal} onChange={(e) => setGoal(e.target.value)}>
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
              value={accent}
              onChange={(e) => setAccent(e.target.value as AccentTarget)}
            >
              <option value="US">US</option>
              <option value="UK">UK</option>
            </select>
          </label>
        </div>

        {props.offerDevPro && (
          <label className="optin-row">
            <input
              type="checkbox"
              checked={devPro}
              onChange={(e) => setDevPro(e.target.checked)}
            />
            <span>PRO rejimda yaratish (QA / Sinov ∞)</span>
          </label>
        )}
      </div>

      <button type="submit" className="btn-teal btn-big" disabled={loading}>
        {loading ? '...' : t.accountCreateBtn}
      </button>
    </form>
  );
}

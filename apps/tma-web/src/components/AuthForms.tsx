import { useState, type FormEvent } from 'react';
import { TRANSLATIONS, type TranslationPack } from '../i18n/translations.ts';
import {
  loginAccount,
  registerAccount,
  requestPasswordReset,
  resetPassword,
} from '../lib/apiClient.ts';
import { errorText } from '../lib/errorText.ts';
import type { DailyQuota, UiLang, UserProfile } from '../types.ts';

export interface AuthSession {
  token: string;
  user: UserProfile;
  quota: DailyQuota;
}

/** Runs one submit at a time and keeps its error next to the button. */
export function useSubmit(t: TranslationPack) {
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const submit = async (e: FormEvent, work: () => Promise<void>) => {
    e.preventDefault();
    if (loading) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      await work();
    } catch (err) {
      setErrorMsg(errorText(err, t));
    } finally {
      setLoading(false);
    }
  };
  return { loading, errorMsg, submit, clearError: () => setErrorMsg(null) };
}

export function LoginForm(props: {
  uiLang: UiLang;
  onAuthenticated: (session: AuthSession) => void;
}) {
  const t = TRANSLATIONS[props.uiLang];
  const { loading, errorMsg, submit } = useSubmit(t);
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');

  return (
    <form
      className="stack"
      onSubmit={(e) =>
        void submit(e, async () => props.onAuthenticated(await loginAccount(identifier, password)))
      }
    >
      <label className="field">
        {t.usernameOrEmail}
        <input
          type="text"
          autoComplete="username"
          autoCapitalize="none"
          required
          value={identifier}
          onChange={(e) => setIdentifier(e.target.value)}
        />
      </label>
      <label className="field">
        {t.password}
        <input
          type="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
      </label>
      {errorMsg && (
        <p className="note bad" role="alert">
          {errorMsg}
        </p>
      )}
      <button type="submit" className="btn primary" disabled={loading}>
        {loading && <span className="spinner" />}
        {t.signIn}
      </button>
    </form>
  );
}

export function RegisterForm(props: {
  uiLang: UiLang;
  /** Local dev server only: the API ignores `enablePro` outside APP_ENV=development. */
  offerDevPro: boolean;
  onAuthenticated: (session: AuthSession) => void;
}) {
  const t = TRANSLATIONS[props.uiLang];
  const { loading, errorMsg, submit } = useSubmit(t);
  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [devPro, setDevPro] = useState(true);

  return (
    <form
      className="stack"
      onSubmit={(e) =>
        void submit(e, async () =>
          props.onAuthenticated(
            await registerAccount({
              username: username.trim(),
              email: email.trim() || undefined,
              displayName: displayName.trim(),
              password,
              uiLang: props.uiLang,
              enablePro: props.offerDevPro && devPro,
            }),
          ),
        )
      }
    >
      <label className="field">
        {t.displayName}
        <input
          type="text"
          autoComplete="name"
          required
          maxLength={60}
          value={displayName}
          onChange={(e) => setDisplayName(e.target.value)}
        />
      </label>
      <label className="field">
        {t.username}
        <input
          type="text"
          autoComplete="username"
          autoCapitalize="none"
          required
          minLength={3}
          maxLength={32}
          value={username}
          onChange={(e) => setUsername(e.target.value)}
        />
      </label>
      <label className="field">
        {t.emailOptional}
        <input
          type="email"
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
      </label>
      <label className="field">
        {t.passwordNew}
        <input
          type="password"
          autoComplete="new-password"
          required
          minLength={6}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
      </label>
      {props.offerDevPro && (
        <label className="check">
          <input type="checkbox" checked={devPro} onChange={(e) => setDevPro(e.target.checked)} />
          Dev: Pro
        </label>
      )}
      {errorMsg && (
        <p className="note bad" role="alert">
          {errorMsg}
        </p>
      )}
      <button type="submit" className="btn primary" disabled={loading}>
        {loading && <span className="spinner" />}
        {t.createAccount}
      </button>
    </form>
  );
}

export function ForgotPasswordForm({ uiLang }: { uiLang: UiLang }) {
  const t = TRANSLATIONS[uiLang];
  const { loading, errorMsg, submit } = useSubmit(t);
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);

  if (sent) {
    return (
      <p className="note good" role="status">
        {t.forgotSent}
      </p>
    );
  }
  return (
    <form
      className="stack"
      onSubmit={(e) =>
        void submit(e, async () => {
          await requestPasswordReset(email.trim());
          setSent(true);
        })
      }
    >
      <p className="muted">{t.forgotIntro}</p>
      <label className="field">
        Email
        <input
          type="email"
          autoComplete="email"
          required
          maxLength={120}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
      </label>
      {errorMsg && (
        <p className="note bad" role="alert">
          {errorMsg}
        </p>
      )}
      <button type="submit" className="btn primary" disabled={loading}>
        {loading && <span className="spinner" />}
        {t.forgotSend}
      </button>
    </form>
  );
}

export function ResetPasswordForm(props: {
  uiLang: UiLang;
  resetToken: string;
  onAuthenticated: (session: AuthSession) => void;
}) {
  const t = TRANSLATIONS[props.uiLang];
  const { loading, errorMsg, submit } = useSubmit(t);
  const [password, setPassword] = useState('');

  return (
    <form
      className="stack"
      onSubmit={(e) =>
        void submit(e, async () =>
          props.onAuthenticated(await resetPassword(props.resetToken, password)),
        )
      }
    >
      <h2>{t.resetTitle}</h2>
      <label className="field">
        {t.passwordNewLabel}
        <input
          type="password"
          autoComplete="new-password"
          required
          minLength={6}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
      </label>
      {errorMsg && (
        <p className="note bad" role="alert">
          {errorMsg}
        </p>
      )}
      <button type="submit" className="btn primary" disabled={loading}>
        {loading && <span className="spinner" />}
        {t.resetSave}
      </button>
    </form>
  );
}

import { useState } from 'react';
import { TRANSLATIONS } from '../i18n/translations.ts';
import { changeEmail, changePassword, deleteAccount } from '../lib/apiClient.ts';
import type { DailyQuota, UiLang, UserProfile } from '../types.ts';
import { useSubmit, type AuthSession } from './AuthForms.tsx';
import { Icon } from './Icon.tsx';

type Action = 'email' | 'password' | 'delete';

/** Email for recovery, password, and deleting the account. Each asks for the current password. */
export function SecuritySection(props: {
  token: string;
  user: UserProfile;
  uiLang: UiLang;
  onSessionReplaced: (session: AuthSession) => void;
  onProfileUpdated: (payload: { user: UserProfile; quota: DailyQuota }) => void;
  onDeleted: () => void;
}) {
  const t = TRANSLATIONS[props.uiLang];
  const { user, token } = props;
  const { loading, errorMsg, submit, clearError } = useSubmit(t);
  const [open, setOpen] = useState<Action | null>(null);
  const [doneMsg, setDoneMsg] = useState<string | null>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');

  const toggle = (action: Action) => {
    setOpen((current) => (current === action ? null : action));
    setPassword('');
    setNewPassword('');
    setEmail('');
    setDoneMsg(null);
    clearError();
  };
  const finish = (message: string) => {
    setOpen(null);
    setPassword('');
    setNewPassword('');
    setDoneMsg(message);
  };

  const work: Record<Action, () => Promise<void>> = {
    email: async () => {
      props.onProfileUpdated(await changeEmail(token, email.trim(), password));
      finish(t.saved);
    },
    password: async () => {
      props.onSessionReplaced(await changePassword(token, password, newPassword));
      finish(t.passwordChanged);
    },
    delete: async () => {
      await deleteAccount(token, user.hasPassword ? password : undefined);
      props.onDeleted();
    },
  };

  const actions: Array<{ id: Action; label: string }> = [
    ...(user.hasPassword
      ? [
          { id: 'email' as const, label: user.email ? t.emailChange : t.emailAdd },
          { id: 'password' as const, label: t.passwordChange },
        ]
      : []),
    { id: 'delete', label: t.deleteAccount },
  ];

  return (
    <section className="stack" style={{ gap: 10 }}>
      <h3>{t.securityTitle}</h3>
      {user.hasPassword && (
        <p className="small muted">{user.email ?? t.emailMissing}</p>
      )}
      {doneMsg && (
        <p className="note good" role="status">
          <Icon name="check" />
          {doneMsg}
        </p>
      )}
      <div className="rows">
        {actions.map(({ id, label }) => (
          <div key={id} className="security-item">
            <button
              type="button"
              className="row"
              aria-expanded={open === id}
              onClick={() => toggle(id)}
            >
              <span className="row-main">
                <strong>{label}</strong>
              </span>
              <Icon name={open === id ? 'down' : 'right'} />
            </button>
            {open === id && (
              <form className="stack" onSubmit={(e) => void submit(e, work[id])}>
                {id === 'delete' && <p>{t.deleteWarning}</p>}
                {id === 'email' && (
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
                )}
                {user.hasPassword && (
                  <label className="field">
                    {t.passwordCurrent}
                    <input
                      type="password"
                      autoComplete="current-password"
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                    />
                  </label>
                )}
                {id === 'password' && (
                  <label className="field">
                    {t.passwordNewLabel}
                    <input
                      type="password"
                      autoComplete="new-password"
                      required
                      minLength={6}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                    />
                  </label>
                )}
                {errorMsg && (
                  <p className="note bad" role="alert">
                    {errorMsg}
                  </p>
                )}
                <button
                  type="submit"
                  className={id === 'delete' ? 'btn danger' : 'btn primary'}
                  disabled={loading}
                >
                  {loading && <span className="spinner" />}
                  {id === 'delete' ? t.deleteConfirm : t.save}
                </button>
              </form>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}

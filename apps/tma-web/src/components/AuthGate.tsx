import { useState } from 'react';
import { LANG_LABELS, TRANSLATIONS } from '../i18n/translations.ts';
import type { UiLang } from '../types.ts';
import { LoginForm, RegisterForm, type AuthSession } from './AuthForms.tsx';
import { BrandMark } from './BrandMark.tsx';

/**
 * Full-page sign-in for browser visitors who have neither Telegram `initData` nor a saved session.
 */
export function AuthGate(props: {
  uiLang: UiLang;
  onChangeUiLang: (lang: UiLang) => void;
  onAuthenticated: (session: AuthSession) => void;
}) {
  const t = TRANSLATIONS[props.uiLang];
  const [view, setView] = useState<'login' | 'register'>('login');

  return (
    <main className="auth-gate">
      <section className="auth-gate-card">
        <div className="auth-gate-brand">
          <BrandMark size={48} />
          <h1 className="boot-title">Tilora AI</h1>
          <p className="boot-sub">{t.slogan}</p>
        </div>

        <div className="auth-gate-langs" role="group" aria-label="Language">
          {(Object.keys(LANG_LABELS) as UiLang[]).map((code) => (
            <button
              key={code}
              type="button"
              className={props.uiLang === code ? 'pill active' : 'pill'}
              aria-pressed={props.uiLang === code}
              onClick={() => props.onChangeUiLang(code)}
            >
              {LANG_LABELS[code]}
            </button>
          ))}
        </div>

        <div className="account-tabs">
          <button
            type="button"
            className={view === 'login' ? 'pill active' : 'pill'}
            aria-pressed={view === 'login'}
            onClick={() => setView('login')}
          >
            {t.accountTabLogin}
          </button>
          <button
            type="button"
            className={view === 'register' ? 'pill active' : 'pill'}
            aria-pressed={view === 'register'}
            onClick={() => setView('register')}
          >
            {t.accountTabRegister}
          </button>
        </div>

        {view === 'login' ? (
          <LoginForm uiLang={props.uiLang} onAuthenticated={props.onAuthenticated} />
        ) : (
          <RegisterForm
            uiLang={props.uiLang}
            defaultAccent="US"
            offerDevPro={import.meta.env.DEV}
            onAuthenticated={props.onAuthenticated}
          />
        )}
      </section>
    </main>
  );
}

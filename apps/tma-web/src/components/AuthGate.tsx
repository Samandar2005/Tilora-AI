import { useState } from 'react';
import { LANG_LABELS, TRANSLATIONS } from '../i18n/translations.ts';
import type { UiLang } from '../types.ts';
import {
  ForgotPasswordForm,
  LoginForm,
  RegisterForm,
  ResetPasswordForm,
  type AuthSession,
} from './AuthForms.tsx';
import { BrandMark } from './BrandMark.tsx';
import { Icon } from './Icon.tsx';
import { Silk } from './Silk.tsx';
import { TelegramDoor } from './TelegramDoor.tsx';
import { Segmented } from './ui.tsx';

/**
 * Full-page sign-in for browser visitors who have neither Telegram `initData` nor a saved session.
 */
export function AuthGate(props: {
  uiLang: UiLang;
  onChangeUiLang: (lang: UiLang) => void;
  /** From the link in a password reset letter. */
  resetToken?: string | null;
  onLeaveReset?: () => void;
  onAuthenticated: (session: AuthSession) => void;
}) {
  const t = TRANSLATIONS[props.uiLang];
  const [view, setView] = useState<'login' | 'register' | 'forgot'>('login');
  const [atDoor, setAtDoor] = useState(false);

  return (
    <main className="gate">
      <div className="gate-cloth">
        <Silk pose="curtain" />
      </div>
      <div className="gate-form">
        <div className="gate-brand">
          <BrandMark size={48} />
          <div>
            <h1>Tilora</h1>
            <p>{t.slogan}</p>
          </div>
        </div>

        {props.resetToken ? (
          <>
            <ResetPasswordForm
              uiLang={props.uiLang}
              resetToken={props.resetToken}
              onAuthenticated={props.onAuthenticated}
            />
            <button
              type="button"
              className="btn plain"
              onClick={() => {
                props.onLeaveReset?.();
                setView('forgot');
              }}
            >
              {t.resetNewLink}
            </button>
          </>
        ) : view === 'forgot' ? (
          <>
            <ForgotPasswordForm uiLang={props.uiLang} />
            <button type="button" className="btn plain" onClick={() => setView('login')}>
              <Icon name="back" />
              {t.accountTabLogin}
            </button>
          </>
        ) : (
          <TelegramDoor t={t} onOpened={props.onAuthenticated} onWaiting={setAtDoor} />
        )}
        {!props.resetToken && view !== 'forgot' && !atDoor && (
          <>
            <p className="or">{t.or}</p>
            <Segmented
              label={t.accountTitle}
              value={view}
              onChange={setView}
              options={[
                { value: 'login', label: t.accountTabLogin },
                { value: 'register', label: t.accountTabRegister },
              ]}
            />
            {view === 'login' ? (
              <>
                <LoginForm uiLang={props.uiLang} onAuthenticated={props.onAuthenticated} />
                <button type="button" className="btn plain" onClick={() => setView('forgot')}>
                  {t.forgotPassword}
                </button>
              </>
            ) : (
              <RegisterForm
                uiLang={props.uiLang}
                offerDevPro={import.meta.env.DEV}
                onAuthenticated={props.onAuthenticated}
              />
            )}
          </>
        )}

        <label className="field">
          {t.languageLabel}
          <select
            value={props.uiLang}
            onChange={(e) => props.onChangeUiLang(e.target.value as UiLang)}
          >
            {(Object.keys(LANG_LABELS) as UiLang[]).map((code) => (
              <option key={code} value={code}>
                {LANG_LABELS[code]}
              </option>
            ))}
          </select>
        </label>
      </div>
    </main>
  );
}

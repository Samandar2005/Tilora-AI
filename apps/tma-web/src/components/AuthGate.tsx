import { useState } from 'react';
import { LANG_LABELS, TRANSLATIONS } from '../i18n/translations.ts';
import type { UiLang } from '../types.ts';
import { AbrWave } from './AbrWave.tsx';
import { LoginForm, RegisterForm, type AuthSession } from './AuthForms.tsx';
import { BrandMark } from './BrandMark.tsx';
import { Segmented } from './ui.tsx';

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
    <main className="gate">
      <div className="gate-cloth">
        <AbrWave />
      </div>
      <div className="gate-form">
        <div className="gate-brand">
          <BrandMark size={48} />
          <div>
            <h1>Tilora</h1>
            <p>{t.slogan}</p>
          </div>
        </div>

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
          <LoginForm uiLang={props.uiLang} onAuthenticated={props.onAuthenticated} />
        ) : (
          <RegisterForm
            uiLang={props.uiLang}
            offerDevPro={import.meta.env.DEV}
            onAuthenticated={props.onAuthenticated}
          />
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

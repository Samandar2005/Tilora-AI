import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { loadLanguage } from './i18n/translations.ts';
import { followNewVersions } from './lib/newVersion.ts';
import { LANGUAGE_STORAGE_KEY, readStored } from './lib/storage.ts';
import './fonts.css';
import './styles.css';
import type { UiLang } from './types.ts';

declare global {
  interface Window {
    /** Settles when Telegram's own script has loaded; only set inside Telegram (index.html). */
    telegramReady?: Promise<unknown>;
  }
}

async function start(): Promise<void> {
  const lang = readStored(LANGUAGE_STORAGE_KEY) as UiLang | null;
  await Promise.all([
    window.telegramReady,
    lang && loadLanguage(lang).catch(() => undefined), // Uzbek is always there
  ]);
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}

followNewVersions();
void start();

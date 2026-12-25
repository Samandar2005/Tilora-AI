import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthGate } from '../src/components/AuthGate.tsx';
import { SecuritySection } from '../src/components/SecuritySection.tsx';
import { loadLanguage, TRANSLATIONS } from '../src/i18n/translations.ts';
import {
  ApiError,
  authenticateSession,
  fetchScenarios,
  onSessionEnded,
  readSavedAuthToken,
  saveAuthToken,
} from '../src/lib/apiClient.ts';
import { errorText } from '../src/lib/errorText.ts';
import type { UiLang, UserProfile } from '../src/types.ts';

await Promise.all((['uz_cyrl', 'ru', 'en'] as const).map(loadLanguage));

const calls: string[] = [];

function stubApi(respond: (path: string) => { status: number; body: unknown }): void {
  vi.stubGlobal('fetch', async (path: string) => {
    calls.push(path);
    const { status, body } = respond(path);
    return new Response(JSON.stringify(body), { status });
  });
}

beforeEach(() => {
  calls.length = 0;
  const storage = new Map<string, string>();
  vi.stubGlobal('window', {
    location: { search: '' },
    localStorage: {
      getItem: (k: string) => storage.get(k) ?? null,
      setItem: (k: string, v: string) => void storage.set(k, v),
      removeItem: (k: string) => void storage.delete(k),
    },
  });
});

afterEach(() => vi.unstubAllGlobals());

describe('Browser visitors never share an account', () => {
  it('asks a new production visitor to sign in without calling any auth endpoint', async () => {
    stubApi(() => ({ status: 200, body: { token: 'shared', user: {}, quota: {} } }));
    expect(await authenticateSession('uz_latn', false)).toBeNull();
    expect(calls).toEqual([]);
    expect(readSavedAuthToken()).toBeNull();
  });

  it('restores the visitor own saved session', async () => {
    saveAuthToken('mine');
    stubApi(() => ({ status: 200, body: { user: { username: null }, quota: {} } }));
    const session = await authenticateSession('uz_latn', false);
    expect(session).toMatchObject({ token: 'mine', mode: 'local' });
    expect(calls).toEqual(['/api/v1/account/me']);
  });

  it('uses the answer that index.html asked for early, once, and asks again if it failed', async () => {
    saveAuthToken('mine');
    stubApi(() => ({ status: 200, body: { user: { username: 'asked-again' }, quota: {} } }));
    const early = (answer: Promise<Response>) => {
      answer.catch(() => undefined);
      window.earlyAccount = answer;
    };
    early(
      Promise.resolve(new Response(JSON.stringify({ user: { username: 'early' }, quota: {} }))),
    );
    expect((await authenticateSession('uz_latn', false))?.user.username).toBe('early');
    expect(calls).toEqual([]);
    expect((await authenticateSession('uz_latn', false))?.user.username).toBe('asked-again');

    early(Promise.reject(new TypeError('network')));
    expect((await authenticateSession('uz_latn', false))?.user.username).toBe('asked-again');

    early(Promise.resolve(new Response('{}', { status: 401 })));
    expect(await authenticateSession('uz_latn', false)).toBeNull();
    expect(readSavedAuthToken()).toBeNull();
  });

  it('drops a rejected token but keeps it when the server is down', async () => {
    saveAuthToken('expired');
    stubApi(() => ({ status: 401, body: {} }));
    expect(await authenticateSession('uz_latn', false)).toBeNull();
    expect(readSavedAuthToken()).toBeNull();

    saveAuthToken('mine');
    stubApi(() => ({ status: 503, body: {} }));
    await expect(authenticateSession('uz_latn', false)).rejects.toThrow();
    expect(readSavedAuthToken()).toBe('mine');
  });

  it('uses the preview user only when the local dev server allows it', async () => {
    stubApi(() => ({ status: 200, body: { token: 'dev', user: {}, quota: {} } }));
    expect(await authenticateSession('uz_latn', true)).toMatchObject({ mode: 'dev_preview' });
    expect(calls).toEqual(['/api/v1/auth/dev']);
  });

  it('ships no account name or password literal in the web source', () => {
    const src = fileURLToPath(new URL('../src', import.meta.url));
    const files = readdirSync(src, { recursive: true, encoding: 'utf8' }).filter((f) =>
      /\.tsx?$/.test(f),
    );
    expect(files.length).toBeGreaterThan(10);
    for (const file of files) {
      const text = readFileSync(join(src, file), 'utf8');
      expect(text, file).not.toMatch(/samandar_pro|TiloraPro|loginAccount\(\s*['"`]/);
    }
  });

  it('renders the sign-in page in all four interface languages', () => {
    for (const uiLang of ['uz_latn', 'uz_cyrl', 'ru', 'en'] as UiLang[]) {
      const html = renderToStaticMarkup(
        createElement(AuthGate, {
          uiLang,
          onChangeUiLang: () => undefined,
          onAuthenticated: () => undefined,
        }),
      );
      expect(html).toContain('type="password"');
      expect(html).toContain(TRANSLATIONS[uiLang].accountTabRegister);
    }
  });
});

describe('Ended sessions', () => {
  it('reports a refused session once, however many requests fail with it', async () => {
    let reported = 0;
    const stop = onSessionEnded(() => {
      reported += 1;
    });
    saveAuthToken('old');
    stubApi(() => ({ status: 401, body: { error: 'REQUEST_ERROR' } }));
    await Promise.allSettled([fetchScenarios('old'), fetchScenarios('old'), fetchScenarios('old')]);
    expect(reported).toBe(1);
    expect(readSavedAuthToken()).toBeNull();

    // A late answer to the old session must not end the new one
    saveAuthToken('new');
    await fetchScenarios('old').catch(() => undefined);
    expect([reported, readSavedAuthToken()]).toEqual([1, 'new']);
    stop();
  });

  it('keeps the session when only the password was wrong', async () => {
    saveAuthToken('mine');
    stubApi(() => ({ status: 403, body: { error: 'INVALID_PASSWORD' } }));
    await fetchScenarios('mine').catch(() => undefined);
    expect(readSavedAuthToken()).toBe('mine');
  });
});

describe('Password recovery and account settings', () => {
  const nothing = () => undefined;

  it('offers recovery next to sign-in and asks for a new password after a reset link', () => {
    for (const uiLang of ['uz_latn', 'uz_cyrl', 'ru', 'en'] as UiLang[]) {
      const gate = (resetToken: string | null) =>
        renderToStaticMarkup(
          createElement(AuthGate, {
            uiLang,
            onChangeUiLang: nothing,
            onAuthenticated: nothing,
            resetToken,
          }),
        );
      const t = TRANSLATIONS[uiLang];
      expect(gate(null)).toContain(t.forgotPassword);
      expect(gate('abc.def')).toContain(t.resetTitle);
      expect(gate('abc.def')).toContain('autoComplete="new-password"');
      expect(gate('abc.def')).not.toContain(t.accountTabRegister);
    }
  });

  it('shows Telegram-only learners no password settings, but lets everyone delete', () => {
    const t = TRANSLATIONS.en;
    const section = (hasPassword: boolean, email: string | null) =>
      renderToStaticMarkup(
        createElement(SecuritySection, {
          token: 't',
          user: { hasPassword, email } as UserProfile,
          uiLang: 'en',
          onSessionReplaced: nothing,
          onProfileUpdated: nothing,
          onDeleted: nothing,
        }),
      );
    expect(section(true, null)).toContain(t.emailMissing);
    expect(section(true, 'a@b.example')).toContain('a@b.example');
    expect(section(true, null)).toContain(t.passwordChange);
    expect(section(false, null)).not.toContain(t.passwordChange);
    expect(section(false, null)).toContain(t.deleteAccount);
  });
});

describe('Error messages', () => {
  const t = TRANSLATIONS.uz_latn;

  it('explains failures in the learner language and hides server internals', () => {
    expect(errorText(new TypeError('Failed to fetch'), t)).toBe(t.connectionError);
    expect(errorText(new ApiError(502, 'HTTP_ERROR', 'Request failed (502)'), t)).toBe(
      t.connectionError,
    );
    expect(errorText(new ApiError(500, 'INTERNAL_ERROR', 'ECONNREFUSED 10.0.0.4'), t)).toBe(
      t.error,
    );
    expect(errorText(new Error('x is not iterable'), t)).toBe(t.error);
    expect(errorText(new ApiError(413, 'REQUEST_ERROR', 'Audio juda uzun'), t)).toBe(
      'Audio juda uzun',
    );
  });

  it('tells apart a silent microphone and a voice that could not be rated', () => {
    for (const lang of ['ru', 'en'] as const) {
      const pack = TRANSLATIONS[lang];
      const text = (status: number, code: string) =>
        errorText(new ApiError(status, code, 'O‘zbekcha matn'), pack);
      expect(text(422, 'REQUEST_ERROR')).toBe(pack.errNoSpeech);
      expect(text(503, 'PRONUNCIATION_UNAVAILABLE')).toBe(pack.errNotRated);
      expect(text(503, 'INTERNAL_ERROR')).toBe(pack.error);
    }
  });

  it('translates account errors, which the API writes in Uzbek', () => {
    const ru = TRANSLATIONS.ru;
    const text = (status: number, code: string) =>
      errorText(new ApiError(status, code, 'O‘zbekcha matn'), ru);
    expect(text(401, 'INVALID_CREDENTIALS')).toBe(ru.errCredentials);
    expect(text(403, 'INVALID_PASSWORD')).toBe(ru.errPassword);
    expect(text(429, 'TOO_MANY_ATTEMPTS')).toBe(ru.errTooMany);
    expect(text(409, 'REQUEST_ERROR')).toBe(ru.errTaken);
    expect(text(400, 'RESET_LINK_INVALID')).toBe(ru.errResetLink);
    expect(text(503, 'MAIL_NOT_CONFIGURED')).toBe(ru.errMailOff);
  });
});

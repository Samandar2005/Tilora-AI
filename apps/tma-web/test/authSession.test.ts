import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthGate } from '../src/components/AuthGate.tsx';
import { TRANSLATIONS } from '../src/i18n/translations.ts';
import {
  ApiError,
  authenticateSession,
  readSavedAuthToken,
  saveAuthToken,
} from '../src/lib/apiClient.ts';
import { errorText } from '../src/lib/errorText.ts';
import type { UiLang } from '../src/types.ts';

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

describe('Error messages', () => {
  const t = TRANSLATIONS.uz_latn;

  it('explains failures in the learner language and hides server internals', () => {
    expect(errorText(new TypeError('Failed to fetch'), t)).toBe(t.connectionError);
    expect(errorText(new ApiError(502, 'HTTP_ERROR', 'Request failed (502)'), t)).toBe(
      t.connectionError,
    );
    expect(errorText(new ApiError(500, 'INTERNAL_ERROR', 'ECONNREFUSED 10.0.0.4'), t)).toBe(t.error);
    expect(errorText(new Error('x is not iterable'), t)).toBe(t.error);
    expect(errorText(new ApiError(401, 'INVALID_LOGIN', 'Parol noto‘g‘ri'), t)).toBe(
      'Parol noto‘g‘ri',
    );
  });
});

import { afterEach, describe, expect, it, vi } from 'vitest';
import { isReplaced } from '../src/lib/newVersion.ts';

afterEach(() => vi.unstubAllGlobals());

describe('A page that was opened before an update', () => {
  const own = 'https://tilora.test/assets/index-old.js';
  const site = (html: string, status = 200) =>
    vi.stubGlobal('fetch', async () => new Response(html, { status }));

  it('knows that the site has other files now', async () => {
    site('<script type="module" src="/assets/index-new.js"></script>');
    expect(await isReplaced(own)).toBe(true);
    site('<script type="module" src="/assets/index-old.js"></script>');
    expect(await isReplaced(own)).toBe(false);
  });

  it('is not opened anew because of a bad connection', async () => {
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('offline');
    });
    expect(await isReplaced(own)).toBe(false);
    site('Bad gateway', 502);
    expect(await isReplaced(own)).toBe(false);
    site('<h1>Sign in to this Wi-Fi</h1>'); // somebody else answers
    expect(await isReplaced(own)).toBe(false);
    expect(await isReplaced(undefined)).toBe(false); // the development server
  });
});

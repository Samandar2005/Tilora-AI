/**
 * Whether the site has been replaced by a newer one since this page was opened: its files have other
 * names then, and the old ones are gone. Without a connection nobody can tell, so the answer is no.
 */
export async function isReplaced(ownScript: string | undefined): Promise<boolean> {
  if (!ownScript) return false;
  try {
    const res = await fetch('/', { cache: 'no-store' });
    const page = res.ok ? await res.text() : '';
    return page.includes('/assets/') && !page.includes(new URL(ownScript).pathname);
  } catch {
    return false;
  }
}

/** Opens the page anew when it misses one of its files because there is a newer version. */
export function followNewVersions(): void {
  window.addEventListener('vite:preloadError', () => {
    const own = document.querySelector<HTMLScriptElement>('script[type="module"][src]')?.src;
    void isReplaced(own).then((yes) => yes && window.location.reload());
  });
}

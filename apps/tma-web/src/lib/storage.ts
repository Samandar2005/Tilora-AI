export const LANGUAGE_STORAGE_KEY = 'tilora_lang_v1';

/** Reads a saved choice. Storage may be blocked (private mode, embedded views), which is no error. */
export function readStored(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** Saves a choice for the next visit; without storage it simply applies to this one. */
export function writeStored(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Nothing to do: the caller keeps the value in memory
  }
}

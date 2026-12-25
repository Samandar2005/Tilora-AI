import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import { findIntroducedNames, isCommonWord, nameSpellings, splitDisplayName } from './personNames.js';

const EMAIL_RE = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;
const TELEGRAM_HANDLE_RE = /(?<=^|[\s(,])@[a-zA-Z0-9_]{4,32}\b/g;
const TELEGRAM_ID_TEXT_RE = /\b(?:telegram[_\s]?id|tg[_\s]?id|chat[_\s]?id)\s*[:=]\s*\d{5,15}\b/gi;

/** Uzbek-style passport/ID numbers (AA1234567), but not freight references such as MC1234567. */
const DOCUMENT_ID_RE =
  /\b(?!(?:MC|PO|BO|DO|SO|PU|RC|mc|po|bo|do|so|pu|rc)\s?\d)(?:[A-Za-z]{2}\d{7}|[A-Z]{2}\s\d{7})\b|(?<=\b[Pp]assport\s+(?:(?:number|no\.?|#)\s*)?(?:is\s+)?)(?:[A-Z]{2}\s?)?\d{6,9}\b/g;

/** Digit runs that look like a phone, unless the learner just called them a load/order reference. */
const PHONE_RE =
  /(?<!\b(?:load|reference|ref|confirmation|order|pickup|tracking|bol|po|mc|dot)(?:\s+(?:number|no\.?|#))?(?:\s+is)?[\s:#]*)(?<!\d)\+?\d[\d\s\-()]{7,16}\d/gi;
const MIN_PHONE_DIGITS = 9;

const HOME_ADDRESS_RE =
  /(\b(?:i\s+live\s+(at|on|in)|i(?:['’]m|\s+am)\s+living\s+(at|on|in)|my\s+(?:home\s+)?address\s+is|(?:uy\s+)?manzilim)|(?:мой\s+адрес|манзилим|я\s+живу\s+(?:на|по)))\s+([^.,;!?\n]+)/giu;
const ADDRESS_END_RE = /\s+(?:and|but|because|with|near|so|va|lekin|и|но)\s/i;
const STREET_WORD_RE =
  /(?<!\p{L})(?:street|st|avenue|ave|road|rd|lane|boulevard|blvd|mahalla\p{L}*|mavze\p{L}*|kvartal|ko['’‘ʻʼ]?cha\p{L}*|улиц\p{L}*|ул|кўча\p{L}*|маҳалла\p{L}*|мавзе\p{L}*)(?!\p{L})/iu;

type PiiKind = 'NAME' | 'REDACTED_EMAIL' | 'REDACTED_TG_ID' | 'REDACTED_HANDLE' | 'REDACTED_ID' | 'REDACTED_ADDRESS' | 'REDACTED_PHONE';

const PII_TOKEN_SOURCE = String.raw`\[(?:NAME|REDACTED_(?:EMAIL|TG_ID|HANDLE|ID|ADDRESS|PHONE))(?:_\d+)?\]`;

/** Remembers which token stands for which original value, so answers can be restored locally. */
class PiiVault {
  private readonly tokens = new Map<string, string>();
  private readonly originals = new Map<string, string>();
  private readonly counts = new Map<PiiKind, number>();
  /** Names to replace wherever they occur, longest first. */
  private names: Array<{ pattern: RegExp; token: string }> = [];

  public tokenFor(kind: PiiKind, original: string): string {
    const key = `${kind}:${original.toLowerCase()}`;
    const known = this.tokens.get(key);
    if (known) return known;
    const n = (this.counts.get(kind) ?? 0) + 1;
    this.counts.set(kind, n);
    const token = n === 1 ? `[${kind}]` : `[${kind}_${n}]`;
    this.tokens.set(key, token);
    this.originals.set(token, original);
    return token;
  }

  public addName(name: string): string {
    const token = this.tokenFor('NAME', name);
    // Names that are also everyday words ("Will", "Said") are only hidden where they introduce someone
    if (name.length >= 3 && !isCommonWord(name)) {
      for (const pattern of nameSpellings(name)) this.names.push({ pattern, token });
    }
    return token;
  }

  public replaceNames(
    text: string,
    onReplace: () => void,
    isPublic: (name: string) => boolean = () => false,
  ): string {
    const introduced = findIntroducedNames(text)
      .filter(({ name }) => !isPublic(name))
      .map((found) => ({ ...found, token: this.addName(found.name) }));
    let out = text;
    for (const { start, end, token } of introduced.reverse()) {
      out = out.slice(0, start) + token + out.slice(end);
      onReplace();
    }
    for (const { pattern, token } of this.names) {
      out = out.replace(pattern, () => {
        onReplace();
        return token;
      });
    }
    return out;
  }

  public restore(text: string, insideJson: boolean): string {
    return text.replace(new RegExp(PII_TOKEN_SOURCE, 'gi'), (token) => {
      const original = this.originals.get(token.toUpperCase());
      if (original === undefined) return token;
      return insideJson ? JSON.stringify(original).slice(1, -1) : original;
    });
  }
}

const vaultStorage = new AsyncLocalStorage<PiiVault>();

/**
 * Runs `work` with its own token vault. Everything sanitized inside shares the tokens, so an AI
 * answer that repeats `[NAME]` can be turned back with `restorePii` before the learner sees it.
 */
export function runWithPiiVault<T>(work: () => T): T {
  return vaultStorage.run(new PiiVault(), work);
}

/** Makes the filter recognise the current learner's own name and username anywhere in a text. */
export function registerPiiIdentity(user: { displayName: string; username: string | null }): void {
  const vault = vaultStorage.getStore();
  if (!vault) return;
  for (const name of splitDisplayName(user.displayName)) vault.addName(name);
  // A plain-word username ("english") is not identifying and would damage ordinary sentences
  if (user.username && /[\d_.-]/.test(user.username)) vault.addName(user.username);
}

/** Puts the original values back into an AI answer. Call only on text that stays on our side. */
export function restorePii(text: string, options: { insideJson?: boolean } = {}): string {
  return vaultStorage.getStore()?.restore(text, options.insideJson ?? false) ?? text;
}

/** Drops PII tokens from a sentence and tidies the punctuation around the gap. */
export function removePiiTokens(text: string, nameReplacement = ''): string {
  return text
    .replace(/\[NAME(?:_\d+)?\](?:\s+\[NAME(?:_\d+)?\])*/gi, nameReplacement || '$&')
    .replace(new RegExp(String.raw`(?:,\s*)?${PII_TOKEN_SOURCE}(?:['’]s\b)?`, 'gi'), '')
    .replace(/\s+([,.!?;:])/g, '$1')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

const FORBIDDEN_PII_KEYS = new Set([
  'telegramid',
  'telegram_id',
  'phone',
  'phonenumber',
  'phone_number',
  'email',
  'username',
  'displayname',
  'display_name',
  'avatarurl',
  'avatar_url',
  'avatardataurl',
  'password',
  'passwordhash',
  'password_hash',
  'firstname',
  'first_name',
  'lastname',
  'last_name',
  'fullname',
  'full_name',
  'userid',
]);

export interface SanitizedAiPayload {
  sessionUuid: string;
  sanitizedText: string;
  redactionsCount: number;
}

/**
 * Generates an anonymous per-session UUID for external free-tier AI requests
 * so real user identifiers (DB userId, telegramId, phone) never leave the server.
 */
export function createAnonymousSessionUuid(): string {
  return randomUUID();
}

/**
 * Replaces PII (names, home addresses, document numbers, emails, phones, @handles, Telegram IDs)
 * with tokens before a prompt or transcript is sent to an external AI API (Section 6.2).
 */
export function sanitizeTextForFreeAi(
  input: string,
  sessionUuid: string = createAnonymousSessionUuid(),
  /** Names that belong to nobody real, as those of the partners. The learner's own is hidden anyway. */
  publicNames?: ReadonlySet<string>,
): SanitizedAiPayload {
  const vault = vaultStorage.getStore() ?? new PiiVault();
  let redactionsCount = 0;
  const redact = (kind: PiiKind) => (match: string) => {
    redactionsCount += 1;
    return vault.tokenFor(kind, match);
  };

  let sanitized = input
    .replace(EMAIL_RE, redact('REDACTED_EMAIL'))
    .replace(TELEGRAM_ID_TEXT_RE, redact('REDACTED_TG_ID'))
    .replace(TELEGRAM_HANDLE_RE, redact('REDACTED_HANDLE'))
    .replace(DOCUMENT_ID_RE, redact('REDACTED_ID'))
    .replace(PHONE_RE, (match) =>
      match.replace(/\D/g, '').length >= MIN_PHONE_DIGITS ? redact('REDACTED_PHONE')(match) : match,
    )
    .replace(
      HOME_ADDRESS_RE,
      (match: string, intro: string, prepA: string | undefined, prepB: string | undefined, rest: string) => {
        const address = rest.split(ADDRESS_END_RE)[0];
        const hasNumber = /\d/.test(address);
        const hasStreet = STREET_WORD_RE.test(address);
        // "I live in Tashkent for 5 years" is not an address; "at 12 Navoiy" is
        const isBroad = /^(?:in|on)$/i.test(prepA ?? prepB ?? '');
        if (isBroad ? !(hasNumber && hasStreet) : !(hasNumber || hasStreet)) return match;
        return (
          match.slice(0, match.length - rest.length) +
          redact('REDACTED_ADDRESS')(address) +
          rest.slice(address.length)
        );
      },
    );
  sanitized = vault.replaceNames(
    sanitized,
    () => {
      redactionsCount += 1;
    },
    (name) => publicNames?.has(name) ?? false,
  );

  return {
    sessionUuid,
    sanitizedText: sanitized,
    redactionsCount,
  };
}

/**
 * Strips forbidden PII object fields recursively and ensures only anonymous
 * metadata is serialized into AI provider payloads.
 */
export function assertAndStripPiiObject<T extends Record<string, unknown>>(
  payload: T,
): Record<string, unknown> {
  const clean: Record<string, unknown> = {};

  for (const [key, value] of Object.entries(payload)) {
    if (FORBIDDEN_PII_KEYS.has(key.toLowerCase())) {
      continue;
    }
    if (typeof value === 'string') {
      clean[key] = sanitizeTextForFreeAi(value).sanitizedText;
    } else if (Array.isArray(value)) {
      clean[key] = value.map((item) =>
        typeof item === 'string'
          ? sanitizeTextForFreeAi(item).sanitizedText
          : item && typeof item === 'object'
            ? assertAndStripPiiObject(item as Record<string, unknown>)
            : item,
      );
    } else if (value && typeof value === 'object') {
      clean[key] = assertAndStripPiiObject(value as Record<string, unknown>);
    } else {
      clean[key] = value;
    }
  }

  return clean;
}

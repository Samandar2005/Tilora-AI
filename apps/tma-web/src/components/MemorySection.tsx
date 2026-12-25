import { useState } from 'react';
import type { TranslationPack } from '../i18n/translations.ts';
import { correctMemory, refreshLearnerMemory, type MemoryCorrection } from '../lib/apiClient.ts';
import { errorText } from '../lib/errorText.ts';
import { nearDayText } from '../lib/profileHelpers.ts';
import type { LearnerMemoryProfile, UiLang } from '../types.ts';
import { Icon } from './Icon.tsx';

/** What the AI remembers. Every fact can be corrected or deleted, and all of it wiped. */
export function MemorySection(props: {
  token: string;
  t: TranslationPack;
  uiLang: UiLang;
  memory: LearnerMemoryProfile | null;
  onMemoryUpdated: (memory: LearnerMemoryProfile | null) => void;
}) {
  const { memory, t } = props;
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<{ fact: string; text: string } | null>(null);
  const [clearing, setClearing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const run = async (work: () => Promise<{ memory: LearnerMemoryProfile | null }>) => {
    setBusy(true);
    setErrorMsg(null);
    try {
      props.onMemoryUpdated((await work()).memory);
      setEditing(null);
      setClearing(false);
    } catch (err) {
      setErrorMsg(errorText(err, t));
    } finally {
      setBusy(false);
    }
  };
  const correct = (change: MemoryCorrection) => run(() => correctMemory(props.token, change));

  const lists: Array<[string, string[]]> = memory
    ? [
        [t.memoryWeak, memory.weaknesses],
        [t.memoryFocus, memory.recommendedFocus.slice(0, 3)],
      ]
    : [];
  const summary = memory && (memory.summaryLocalized || memory.personaSummary);
  const events = memory?.events ?? [];
  const isEmpty = !memory || (memory.knownFacts.length === 0 && events.length === 0 && !summary);

  return (
    <section className="memory stack">
      <div className="block-top" style={{ alignItems: 'center' }}>
        <h3>{t.memoryTitle}</h3>
        <button
          type="button"
          className="btn plain small"
          disabled={busy}
          onClick={() => void run(() => refreshLearnerMemory(props.token))}
        >
          {busy && <span className="spinner" />}
          {t.memoryRefresh}
        </button>
      </div>
      <p>{summary || (isEmpty ? t.memoryEmpty : t.memoryRewriting)}</p>
      {errorMsg && (
        <p className="note bad" role="alert">
          {errorMsg}
        </p>
      )}

      {memory && memory.knownFacts.length > 0 && (
        <div>
          <h3 className="muted">{t.memoryFacts}</h3>
          <ul className="memory-facts">
            {memory.knownFacts.map((fact) =>
              editing?.fact === fact ? (
                <li key={fact}>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const by = editing.text.trim();
                      if (by.length > 1 && by !== fact) void correct({ replace: fact, by });
                      else setEditing(null);
                    }}
                  >
                    <input
                      type="text"
                      className="text-input"
                      autoFocus
                      maxLength={200}
                      aria-label={t.memoryEdit}
                      value={editing.text}
                      onChange={(e) => setEditing({ fact, text: e.target.value })}
                    />
                    <button type="submit" className="btn small primary" disabled={busy}>
                      {t.save}
                    </button>
                  </form>
                </li>
              ) : (
                <li key={fact}>
                  <span>{fact}</span>
                  <button
                    type="button"
                    className="icon-btn"
                    disabled={busy}
                    aria-label={`${t.memoryEdit}: ${fact}`}
                    title={t.memoryEdit}
                    onClick={() => setEditing({ fact, text: fact })}
                  >
                    <Icon name="edit" size={18} />
                  </button>
                  <button
                    type="button"
                    className="icon-btn"
                    disabled={busy}
                    aria-label={`${t.memoryForget}: ${fact}`}
                    title={t.memoryForget}
                    onClick={() => void correct({ forget: fact })}
                  >
                    <Icon name="trash" size={18} />
                  </button>
                </li>
              ),
            )}
          </ul>
        </div>
      )}

      {events.length > 0 && (
        <div>
          <h3 className="muted">{t.memoryEvents}</h3>
          <ul className="memory-facts">
            {events.map((event) => (
              <li key={`${event.what} ${event.date}`}>
                <span>
                  <span lang="en">{event.what}</span>,{' '}
                  <span className="muted">{nearDayText(event.date, props.uiLang)}</span>
                </span>
                <button
                  type="button"
                  className="icon-btn"
                  disabled={busy}
                  aria-label={`${t.memoryForget}: ${event.what}`}
                  title={t.memoryForget}
                  onClick={() =>
                    void correct({ forgetEvent: { what: event.what, date: event.date } })
                  }
                >
                  <Icon name="trash" size={18} />
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {lists.map(
        ([title, items]) =>
          items.length > 0 && (
            <div key={title}>
              <h3 className="muted">{title}</h3>
              <ul>
                {items.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>
          ),
      )}

      {!isEmpty &&
        (clearing ? (
          <div className="stack" style={{ gap: 8 }}>
            <p className="small">{t.memoryClearAsk}</p>
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                type="button"
                className="btn small danger"
                disabled={busy}
                onClick={() => void correct({ clear: true })}
              >
                {t.memoryClear}
              </button>
              <button type="button" className="btn small" onClick={() => setClearing(false)}>
                {t.close}
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            className="btn plain small"
            style={{ justifySelf: 'start', marginLeft: -10 }}
            onClick={() => setClearing(true)}
          >
            {t.memoryClear}
          </button>
        ))}
    </section>
  );
}

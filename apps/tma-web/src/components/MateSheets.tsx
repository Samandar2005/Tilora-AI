import { useEffect, useState } from 'react';
import type { TranslationPack } from '../i18n/translations.ts';
import { recapMate } from '../lib/apiClient.ts';
import { errorText } from '../lib/errorText.ts';
import { nearDayText } from '../lib/profileHelpers.ts';
import type { MateFact, MateRecap, MateThread, UiLang } from '../types.ts';
import { CountUp } from './CountUp.tsx';
import { Icon } from './Icon.tsx';
import { Sheet } from './ui.tsx';

export function HistorySheet(props: {
  t: TranslationPack;
  uiLang: UiLang;
  threads: MateThread[];
  onOpen: (id: string) => void;
  onDelete: (id: string) => Promise<void>;
  onClose: () => void;
}) {
  const { t } = props;
  const [problem, setProblem] = useState<string | null>(null);
  return (
    <Sheet title={t.mateHistory} closeLabel={t.close} onClose={props.onClose}>
      {props.threads.length === 0 && <p className="muted">{t.mateHistoryEmpty}</p>}
      <ul className="rows">
        {props.threads.map((thread) => (
          <li key={thread.id} className="row">
            <button type="button" className="row-main" onClick={() => props.onOpen(thread.id)}>
              <strong>{thread.title}</strong>
              <span>{thread.lastLine}</span>
            </button>
            <button
              type="button"
              className="icon-btn"
              aria-label={`${t.talkDelete}: ${thread.title}`}
              onClick={() =>
                void props
                  .onDelete(thread.id)
                  .catch((err: unknown) => setProblem(errorText(err, t)))
              }
            >
              <Icon name="trash" />
            </button>
          </li>
        ))}
      </ul>
      {problem && (
        <p className="note bad" role="alert">
          {problem}
        </p>
      )}
    </Sheet>
  );
}

/** What the companion has been told. Each of it, or everything, can be forgotten. */
export function FactsSheet(props: {
  t: TranslationPack;
  uiLang: UiLang;
  facts: MateFact[];
  onForget: (id: string) => Promise<void>;
  onClose: () => void;
}) {
  const { t, facts } = props;
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const forget = async (id: string) => {
    setBusy(true);
    setProblem(null);
    try {
      await props.onForget(id);
    } catch (err) {
      setProblem(errorText(err, t));
    } finally {
      setBusy(false);
      setAsking(false);
    }
  };
  return (
    <Sheet title={t.mateFacts} closeLabel={t.close} onClose={props.onClose}>
      <div className="memory stack">
        <p className={facts.length > 0 ? 'small muted' : undefined}>
          {facts.length > 0 ? t.mateFactsSub : t.mateFactsEmpty}
        </p>
        {facts.length > 0 && (
          <ul className="memory-facts">
            {facts.map((fact) => (
              <li key={fact.id}>
                <span>
                  {fact.text}
                  {fact.date && (
                    <span className="muted">, {nearDayText(fact.date, props.uiLang)}</span>
                  )}
                </span>
                <button
                  type="button"
                  className="icon-btn"
                  disabled={busy}
                  aria-label={`${t.mateForget}: ${fact.text}`}
                  title={t.mateForget}
                  onClick={() => void forget(fact.id)}
                >
                  <Icon name="trash" size={18} />
                </button>
              </li>
            ))}
          </ul>
        )}
        {problem && (
          <p className="note bad" role="alert">
            {problem}
          </p>
        )}
        {facts.length > 1 && (
          <button
            type="button"
            className={asking ? 'btn small danger' : 'btn plain small'}
            style={{ justifySelf: 'start' }}
            disabled={busy}
            onBlur={() => setAsking(false)}
            onClick={() => (asking ? void forget('all') : setAsking(true))}
          >
            {asking ? t.mateForgetSure : t.mateForgetAll}
          </button>
        )}
      </div>
    </Sheet>
  );
}

/** A look back on the talk; after a debate also how well it was argued. */
export function RecapSheet(props: {
  token: string;
  t: TranslationPack;
  uiLang: UiLang;
  threadId: string;
  onEnglish: () => void;
  onNew: () => void;
  onClose: () => void;
}) {
  const { token, t, uiLang, threadId } = props;
  const [recap, setRecap] = useState<MateRecap | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    let isOpen = true;
    recapMate(token, threadId, uiLang).then(
      (res) => isOpen && setRecap(res.recap),
      (err: unknown) => isOpen && setProblem(errorText(err, t)),
    );
    return () => {
      isOpen = false;
    };
  }, [threadId]);

  const debate = recap?.debate;
  const marks = debate && [
    [t.mateArgument, debate.marks.argument],
    [t.mateProof, debate.marks.proof],
    [t.mateAnswering, debate.marks.answering],
    [t.mateManner, debate.marks.manner],
  ] as const; // prettier-ignore
  return (
    <Sheet title={t.mateRecap} closeLabel={t.close} onClose={props.onClose}>
      <div className="stack mate-recap">
        {!recap && !problem && (
          <div className="skeleton" role="status" aria-label={t.loading} style={{ height: 220 }} />
        )}
        {problem && (
          <p className="note bad" role="alert">
            {problem}
          </p>
        )}
        {debate && marks && (
          <section className="mate-score">
            <div>
              <h3>{t.mateScore}</h3>
              <strong className="num">
                <CountUp to={debate.total} text={(n) => `${n} / 100`} />
              </strong>
            </div>
            {marks.map(([label, mark]) => (
              <div key={label} className="mate-mark">
                <span>{label}</span>
                <i aria-hidden="true">
                  <i style={{ width: `${mark * 10}%` }} />
                </i>
                <b className="num">{mark}</b>
              </div>
            ))}
            <p className="small muted">{t.mateScoreNote}</p>
          </section>
        )}
        {recap && (
          <>
            <p>{recap.summary}</p>
            {(debate
              ? [
                  [t.mateBest, debate.best],
                  [t.mateWeak, debate.weak],
                  [t.mateStronger, debate.stronger],
                ]
              : [[t.mateView, recap.view]]
            )
              .concat([[t.mateThink, recap.question]])
              .map(([title, text]) => (
                <section key={title}>
                  <h3 className="muted">{title}</h3>
                  <p>{text}</p>
                </section>
              ))}
          </>
        )}
        <div className="mate-next">
          <button type="button" className="btn primary" onClick={props.onEnglish}>
            {t.mateToEnglish}
          </button>
          <button type="button" className="btn" onClick={props.onNew}>
            {t.talkNew}
          </button>
        </div>
      </div>
    </Sheet>
  );
}

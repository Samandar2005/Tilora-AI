import { useEffect, useRef, useState } from 'react';
import type { TranslationPack } from '../i18n/translations.ts';
import { ApiError, fetchTalkSummary } from '../lib/apiClient.ts';
import { errorText } from '../lib/errorText.ts';
import { celebrate } from '../lib/motion.ts';
import type { Say } from '../lib/useSay.ts';
import { averageClarity } from '../lib/clarity.ts';
import type { ChatTurnItem, TalkSummary } from '../types.ts';
import { KeepPhrase, MistakeCard } from './Correction.tsx';
import { Icon } from './Icon.tsx';
import { TalkSounds } from './TalkSounds.tsx';
import { ListenButton, Sheet } from './ui.tsx';

/** Looks back on the talk: how it went and sounded, three mistakes, phrases, one next step. */
export function TalkSummarySheet(props: {
  token: string;
  t: TranslationPack;
  say: Say;
  threadId: string;
  /** How many times the learner spoke. */
  turnsCount: number;
  /** The talk itself, with what was measured of the voice. */
  turns: ChatTurnItem[];
  /** After a call: whether the voice is still being listened to, or could not be rated. */
  rating: 'coming' | 'failed' | null;
  /** What the learner wanted to get done in a scene. */
  goals?: Array<{ text: string; isDone: boolean }>;
  againLabel: string;
  onPractise: (ruleId: number) => void;
  onKept: () => void;
  onNewTalk: () => void;
  onClose: () => void;
}) {
  const { t, say, turns, rating, goals = [] } = props;
  const clarity = averageClarity(turns);
  const [summary, setSummary] = useState<TalkSummary | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const topRef = useRef<HTMLDivElement | null>(null);

  const load = () => {
    setErrorMsg(null);
    fetchTalkSummary(props.token, props.threadId).then(setSummary, (err: unknown) =>
      setErrorMsg(
        err instanceof ApiError && err.status === 429 ? t.quotaReached : errorText(err, t),
      ),
    );
  };
  useEffect(load, [props.threadId]);
  useEffect(() => {
    if (summary) celebrate(topRef.current);
  }, [summary]);

  return (
    <Sheet title={t.summaryTitle} closeLabel={t.close} onClose={props.onClose}>
      <div ref={topRef} className="summary-top">
        <p>
          <strong className="num">{props.turnsCount}</strong>
          <span>{t.statTurns}</span>
        </p>
        {clarity !== null && (
          <p>
            <strong className="num">{clarity}%</strong>
            <span>{t.statClarity}</span>
          </p>
        )}
        {goals.length > 0 && (
          <p>
            <strong className="num">
              {goals.filter((goal) => goal.isDone).length}/{goals.length}
            </strong>
            <span>{t.sceneGoals}</span>
          </p>
        )}
      </div>
      {goals.length > 0 && (
        <section className="summary-goals">
          <ul className="goals">
            {goals.map((goal) => (
              <li key={goal.text} className={goal.isDone ? 'done' : undefined}>
                <i>{goal.isDone && <Icon name="check" size={15} />}</i>
                <span>{goal.text}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {errorMsg ? (
        <div className="stack">
          <p className="note bad" role="alert">
            {errorMsg}
          </p>
          <button type="button" className="btn" onClick={load}>
            {t.retry}
          </button>
        </div>
      ) : !summary ? (
        <p className="pending-line" role="status">
          <span className="spinner" />
          {t.summaryLoading}
        </p>
      ) : (
        <>
          <p className="summary-text">{summary.summary}</p>

          <section>
            <h3>{t.summaryMistakes}</h3>
            {summary.mistakes.length === 0 ? (
              <p className="muted">{t.summaryNoMistakes}</p>
            ) : (
              summary.mistakes.map((mistake) => (
                <MistakeCard
                  key={mistake.said}
                  token={props.token}
                  t={t}
                  say={say}
                  mistake={mistake}
                />
              ))
            )}
          </section>

          {summary.phrases.length > 0 && (
            <section>
              <h3>{t.summaryPhrases}</h3>
              {summary.phrases.map((phrase) => (
                <div key={phrase.english} className="phrase">
                  <div>
                    <p className="read" lang="en">
                      {phrase.english}
                    </p>
                    <p className="small muted">{phrase.meaning}</p>
                  </div>
                  <ListenButton text={phrase.english} say={say} t={t} />
                  <KeepPhrase
                    token={props.token}
                    t={t}
                    text={phrase.english}
                    meaning={phrase.meaning}
                    onKept={props.onKept}
                  />
                </div>
              ))}
            </section>
          )}
        </>
      )}

      {(clarity !== null || rating) && (
        <TalkSounds
          t={t}
          say={say}
          turns={turns}
          isRating={rating === 'coming'}
          onPractise={props.onPractise}
        />
      )}

      {summary && (
        <>
          <section className="summary-next">
            <h3>{t.summaryNext}</h3>
            <p>{summary.nextStep}</p>
          </section>
          <button type="button" className="btn primary block" onClick={props.onNewTalk}>
            {props.againLabel}
          </button>
        </>
      )}
    </Sheet>
  );
}

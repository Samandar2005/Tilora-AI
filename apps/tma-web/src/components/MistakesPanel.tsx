import { useEffect, useState } from 'react';
import type { TranslationPack } from '../i18n/translations.ts';
import { deleteMistake, fetchMistakes, reviewMistake } from '../lib/apiClient.ts';
import { errorText } from '../lib/errorText.ts';
import type { Say } from '../lib/useSay.ts';
import type { MistakeEntry, MistakeNotebook } from '../types.ts';
import { CardReview } from './CardReview.tsx';
import { Icon } from './Icon.tsx';
import { Model } from './Model.tsx';
import { ListenButton } from './ui.tsx';

/** The learner's own mistakes: what was said, what is right, and why. Reviewed like words. */
export function MistakesPanel(props: {
  token: string;
  t: TranslationPack;
  say: Say;
  /** Goes straight to the cards once they have arrived. */
  startReview: boolean;
  onReviewStarted: () => void;
  /** The cards fill the screen: what stands around this panel steps back. */
  onReviewing: (reviewing: boolean) => void;
  onTalk: () => void;
}) {
  const { t, say } = props;
  const [notebook, setNotebook] = useState<MistakeNotebook | null>(null);
  const [deck, setDeck] = useState<MistakeEntry[] | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const load = () =>
    fetchMistakes(props.token).then(setNotebook, (err: unknown) => setErrorMsg(errorText(err, t)));
  useEffect(() => {
    void load();
  }, [props.token]);

  const cards =
    notebook?.toReview.flatMap((id) => notebook.mistakes.find((item) => item.id === id) ?? []) ??
    [];
  const open = () => {
    setDeck(cards);
    props.onReviewing(true);
  };
  useEffect(() => {
    if (!props.startReview || !notebook) return;
    if (cards.length > 0) open();
    props.onReviewStarted();
  }, [props.startReview, notebook]);

  if (deck) {
    return (
      <CardReview
        t={t}
        revealLabel={t.mistakeReveal}
        cards={deck.map((item) => ({
          id: item.id,
          schedule: item,
          front: (
            <>
              <p className="flash-ipa ui">{t.mistakeAsk}</p>
              <p className="flash-phrase read" lang="en">
                {item.said}
              </p>
            </>
          ),
          back: (
            <>
              <p className="flash-ipa read" lang="en">
                <s>{item.said}</s>
              </p>
              <p className="flash-phrase read" lang="en">
                {item.correct}
              </p>
              {item.why && <p className="flash-why">{item.why}</p>}
              <ListenButton text={item.correct} say={say} t={t} />
            </>
          ),
        }))}
        onGrade={async (id, grade) => {
          await reviewMistake(props.token, id, grade);
        }}
        onClose={() => {
          setDeck(null);
          props.onReviewing(false);
          void load();
        }}
        done={{
          title: t.mistakesDone(deck.length),
          text: t.mistakesDoneSub,
          action: t.reviewDoneCta,
          onAction: props.onTalk,
        }}
      />
    );
  }

  const remove = async (id: string) => {
    if (!notebook) return;
    const before = notebook;
    setNotebook({
      mistakes: before.mistakes.filter((item) => item.id !== id),
      toReview: before.toReview.filter((item) => item !== id),
    });
    try {
      await deleteMistake(props.token, id);
    } catch (err) {
      setNotebook(before);
      setErrorMsg(errorText(err, t));
    }
  };

  return (
    <>
      {cards.length > 0 && (
        <div className="review-call">
          <div className="review-deck">
            <Model subject={{ solid: 'notebook' }} live />
          </div>
          <div>
            <h2>{t.mistakesTitle(cards.length)}</h2>
            <p>{t.mistakesSub}</p>
          </div>
          <button type="button" className="btn" onClick={open}>
            {t.reviewStart}
          </button>
        </div>
      )}
      {errorMsg && (
        <p className="note bad" role="alert">
          {errorMsg}
        </p>
      )}
      {!notebook ? (
        !errorMsg && (
          <div className="stack" role="status" aria-label={t.loading}>
            {[0, 1, 2].map((i) => (
              <div key={i} className="skeleton" style={{ height: 88 }} />
            ))}
          </div>
        )
      ) : notebook.mistakes.length === 0 ? (
        <p className="muted" style={{ padding: '22px 4px' }}>
          {t.mistakesEmpty}
        </p>
      ) : (
        <ul className="rows mistakes">
          {notebook.mistakes.map((item) => (
            <li key={item.id}>
              <div>
                <p className="read muted" lang="en">
                  <s>{item.said}</s>
                </p>
                <p className="read" lang="en">
                  {item.correct}
                </p>
                {item.why && <p className="small muted">{item.why}</p>}
                {item.seenCount > 1 && <p className="tag">{t.mistakeTimes(item.seenCount)}</p>}
              </div>
              <ListenButton text={item.correct} say={say} t={t} />
              <button
                type="button"
                className="icon-btn"
                aria-label={`${t.mistakeRemove}: ${item.said}`}
                title={t.mistakeRemove}
                onClick={() => void remove(item.id)}
              >
                <Icon name="trash" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

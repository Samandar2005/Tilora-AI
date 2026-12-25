import { useState } from 'react';
import type { TranslationPack } from '../i18n/translations.ts';
import type { Say } from '../lib/useSay.ts';
import type { ChatTurnItem, HowToSay } from '../types.ts';
import { KeepPhrase } from './Correction.tsx';
import { Icon } from './Icon.tsx';
import { ListenButton } from './ui.tsx';

/** Longer ones are no phrases to learn by heart. */
const LONGEST_KEPT = 120;

/** While the learner asks how to say something in their own language. */
export function AskingStrip(props: { t: TranslationPack; typing: boolean; onClose: () => void }) {
  const { t } = props;
  return (
    <div className="dock-strip" role="status">
      <div>
        <strong>{t.howAsk}</strong>
        <small>{props.typing ? t.howType : t.howSpeak}</small>
      </div>
      <button type="button" className="icon-btn" aria-label={t.close} onClick={props.onClose}>
        <Icon name="close" />
      </button>
    </div>
  );
}

/** How to say it: heard with a tap, and then said by the learner or sent as it is. */
export function GivenPhrases(props: {
  token: string;
  t: TranslationPack;
  say: Say;
  given: HowToSay;
  busy: boolean;
  onSend: (text: string) => void;
  onKept: () => void;
  onClose: () => void;
}) {
  const { t, given } = props;
  return (
    <div className="ideas" aria-live="polite">
      <div className="ideas-head">
        <p>
          <strong>{t.howNow}</strong>
          {given.heard}
        </p>
        <button type="button" className="icon-btn" aria-label={t.close} onClick={props.onClose}>
          <Icon name="close" />
        </button>
      </div>
      <div className="ideas-list">
        {given.phrases.map(({ english }) => (
          <div key={english} className="idea">
            <button
              type="button"
              lang="en"
              aria-label={`${t.listen}: ${english}`}
              onClick={() => void props.say.say(english)}
            >
              {english}
            </button>
            {english.length <= LONGEST_KEPT && (
              <KeepPhrase
                token={props.token}
                t={t}
                text={english}
                meaning={given.heard.slice(0, 200)}
                onKept={props.onKept}
              />
            )}
            <button
              type="button"
              className="icon-btn brand"
              aria-label={`${t.ideaSend}: ${english}`}
              disabled={props.busy}
              onClick={() => props.onSend(english)}
            >
              <Icon name="send" />
            </button>
          </div>
        ))}
      </div>
      {given.note && <p className="ideas-note">{given.note}</p>}
    </div>
  );
}

/** Under the partner's last line: the same in easier words, and what it means on request. */
export function SimplerLines(props: {
  token: string;
  t: TranslationPack;
  say: Say;
  turn: ChatTurnItem;
  busy: boolean;
  onAsk: () => void;
  onKept: () => void;
}) {
  const { t, turn } = props;
  const { simpler } = turn;
  const [showsMeaning, setShowsMeaning] = useState(false);
  if (!simpler) {
    return (
      <button
        type="button"
        className="btn plain small simpler-ask"
        disabled={props.busy}
        onClick={props.onAsk}
      >
        {t.simplerAsk}
      </button>
    );
  }
  return (
    <div className="simpler" aria-live="polite">
      <div className="simpler-line">
        <p className="read" lang="en">
          {simpler.text}
        </p>
        <ListenButton text={simpler.text} say={props.say} t={t} speed={0.75} />
      </div>
      {simpler.words.map((word) => (
        <div key={word.english} className="simpler-word">
          <span>
            <span className="read" lang="en">
              {word.english}
            </span>{' '}
            {word.meaning}
          </span>
          <KeepPhrase
            token={props.token}
            t={t}
            text={word.english}
            meaning={word.meaning}
            context={turn.aiReply}
            onKept={props.onKept}
          />
        </div>
      ))}
      {showsMeaning ? (
        <p>{simpler.meaning}</p>
      ) : (
        <button
          type="button"
          className="btn plain small"
          style={{ marginLeft: -10 }}
          onClick={() => setShowsMeaning(true)}
        >
          {t.simplerMeaning}
        </button>
      )}
    </div>
  );
}

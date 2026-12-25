import type { TranslationPack } from '../i18n/translations.ts';
import type { ChatTurnItem, SpottedMistake } from '../types.ts';
import { Icon } from './Icon.tsx';

/** A hint, and the choice between finding the answer and seeing it. */
export function FindMistake(props: {
  t: TranslationPack;
  turn: ChatTurnItem;
  mistake: SpottedMistake;
  disabled: boolean;
  /** Being put right just now, in the dock. */
  isFixing: boolean;
  onFix: () => void;
  onShow: () => void;
}) {
  const { t, turn } = props;
  return (
    <div className="find-mistake" aria-live="polite">
      <p>{turn.nextHint || props.mistake.hint}</p>
      {!props.isFixing && (
        <div>
          <button
            type="button"
            className="btn small primary"
            disabled={props.disabled}
            onClick={props.onFix}
          >
            {t.fixMine}
          </button>
          <button
            type="button"
            className="btn plain small"
            disabled={props.disabled}
            onClick={props.onShow}
          >
            {t.fixShow}
          </button>
        </div>
      )}
    </div>
  );
}

/** What was wrong and what is right, once the learner has found it or asked for it. */
export function SettledMistake(props: {
  t: TranslationPack;
  turn: ChatTurnItem;
  mistake: SpottedMistake;
}) {
  const { t, mistake } = props;
  return (
    <div className="learner-fix">
      <p>
        <s lang="en">{mistake.said}</s> <b lang="en">{mistake.correct}</b>
      </p>
      {props.turn.fix?.by === 'self' ? (
        <p className="found">
          <Icon name="check" size={17} />
          {t.fixSelf}
        </p>
      ) : (
        props.turn.fix?.by === 'shown' && mistake.why && <p>{mistake.why}</p>
      )}
    </div>
  );
}

/** While the learner puts a mistake right. */
export function FixingStrip(props: {
  t: TranslationPack;
  typing: boolean;
  said: string;
  hint: string;
  onClose: () => void;
}) {
  const { t } = props;
  return (
    <div className="dock-strip" role="status">
      <div>
        <small>{props.typing ? t.fixType : t.fixSpeak}</small>
        <p className="read" lang="en">
          {props.said}
        </p>
        <small>{props.hint}</small>
      </div>
      <button type="button" className="icon-btn" aria-label={t.close} onClick={props.onClose}>
        <Icon name="close" />
      </button>
    </div>
  );
}

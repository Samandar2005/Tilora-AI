import type { TranslationPack } from '../i18n/translations.ts';
import { averageClarity, unclearIn } from '../lib/clarity.ts';
import { poseOf } from '../lib/soundName.ts';
import { solidOfSound } from '../lib/soundThings.ts';
import type { Say } from '../lib/useSay.ts';
import type { ChatTurnItem } from '../types.ts';
import { Icon } from './Icon.tsx';
import { Model } from './Model.tsx';

/** How a talk sounded: which sounds to practise, and the words in which they slipped. */
export function TalkSounds(props: {
  t: TranslationPack;
  say: Say;
  turns: ChatTurnItem[];
  /** The voice of a call is still being listened to. */
  isRating: boolean;
  onPractise: (ruleId: number) => void;
}) {
  const { t, say, turns } = props;
  const { slips, others } = unclearIn(turns);
  const words = (list: string[]) => (
    <div className="examples">
      {list.map((word) => (
        <button
          key={word}
          type="button"
          className="btn small"
          lang="en"
          aria-label={`${t.listen}: ${word}`}
          onClick={() => void say.say(word, 0.75)}
        >
          <Icon name={say.isSaying(word, 0.75) ? 'playing' : 'play'} size={18} />
          {word}
        </button>
      ))}
    </div>
  );

  return (
    <section>
      <h3>{t.critPronunciation}</h3>
      {props.isRating ? (
        <p className="pending-line" role="status">
          <span className="spinner" />
          {t.voiceChecking}
        </p>
      ) : averageClarity(turns) === null ? (
        <p className="muted">{t.voiceNotRated}</p>
      ) : (
        <>
          <p className="small muted">
            {turns.some((turn) => turn.live) && `${t.voiceFrom} `}
            {slips.length + others.length > 0 ? t.voiceTap : t.voiceClear}
          </p>
          {slips.map((slip) => (
            <div key={slip.ruleId} className="slip">
              <span className="slip-thing">
                <Model
                  subject={{
                    solid: solidOfSound(slip.ruleId, poseOf(slip.ruleId, slip.sound) ?? 0),
                  }}
                />
                {slip.sound && <b className="read">{`/${slip.sound}/`}</b>}
              </span>
              <div>
                {words(slip.words)}
                <p className="small">{slip.tip}</p>
                <button
                  type="button"
                  className="btn plain small"
                  onClick={() => props.onPractise(slip.ruleId)}
                >
                  {t.practiseSound}
                  <Icon name="right" size={16} />
                </button>
              </div>
            </div>
          ))}
          {others.length > 0 && (
            <div className="unclear">
              <p className="small muted">{t.voiceUnclear}</p>
              {words(others)}
            </div>
          )}
        </>
      )}
    </section>
  );
}

import { useState, type CSSProperties, type ReactNode } from 'react';
import type { TranslationPack } from '../i18n/translations.ts';
import { clarityOf } from '../lib/clarity.ts';
import { markWords } from '../lib/markWords.ts';
import type { Say } from '../lib/useSay.ts';
import type { ChatTurnItem, WordAssessment } from '../types.ts';
import { KeepPhrase, MistakeCard, Why } from './Correction.tsx';
import { Icon } from './Icon.tsx';
import { ListenButton } from './ui.tsx';

/** A spoken sentence whose words show how clearly each one came out. */
export function SpokenLine(props: {
  text: string;
  words?: WordAssessment[];
  className?: string;
  /** Places of words the learner is to look at again, see `wrongWords`. */
  marked?: ReadonlySet<number>;
  selected?: WordAssessment | null;
  onPick?: (word: WordAssessment | null, text: string) => void;
}) {
  return (
    <p className={`read ${props.className ?? ''}`} lang="en">
      {markWords(props.text, props.words).map(({ text, assessment }, idx) => {
        const className = ['w', assessment?.color, props.marked?.has(idx) && 'marked']
          .filter(Boolean)
          .join(' ');
        return (
          <span key={idx} style={{ '--i': idx } as CSSProperties}>
            {idx > 0 && ' '}
            {props.onPick ? (
              <button
                type="button"
                className={className}
                aria-pressed={props.selected ? props.selected === assessment : undefined}
                onClick={() => props.onPick?.(assessment, text)}
              >
                {text}
              </button>
            ) : (
              <span className={className}>{text}</span>
            )}
          </span>
        );
      })}
    </p>
  );
}

/** Everything the coach has to say about one turn, most useful first. */
export function Feedback(props: {
  token: string;
  turn: ChatTurnItem;
  t: TranslationPack;
  say: Say;
  onReplayFeedback: (text: string) => Promise<void>;
  onPlayMine: (url: string) => void;
  onKept: () => void;
  /** The mistake as long as the learner may still find it: then nothing here tells the answer. */
  find: ReactNode;
}) {
  const { turn, t, say } = props;
  const isOpen = Boolean(props.find);
  const [replaying, setReplaying] = useState(false);
  const clarity = clarityOf(turn);
  const fixes = clarity === null ? [] : (turn.pinpointFixes ?? []);
  const model = turn.betterVariant || turn.intendedEnglish || turn.heardText;

  return (
    <div className="feedback">
      <section>
        <SpokenLine
          className="feedback-line"
          text={turn.heardText || turn.intendedEnglish}
          words={clarity === null ? [] : turn.words}
          onPick={(_word, text) => void say.say(text.replace(/[^\p{L}\p{N}' -]/gu, ''))}
        />
        {turn.pending ? (
          <p className="pending-line" role="status">
            <span className="spinner" />
            {t.analysing}
          </p>
        ) : (
          !turn.typed && (
            <p className="small muted">
              {clarity !== null
                ? `${t.understood(clarity)}. ${t.tapWord}`
                : turn.live
                  ? t.liveNoDetail
                  : t.notRated}
            </p>
          )
        )}
      </section>

      {isOpen && (
        <section>
          <h3>{t.mistakesHere}</h3>
          {props.find}
        </section>
      )}
      {!isOpen && (turn.mistakes?.length ?? 0) > 0 && (
        <section>
          <h3>{t.mistakesHere}</h3>
          {turn.mistakes?.map((mistake) => (
            <MistakeCard key={mistake.said} token={props.token} t={t} say={say} mistake={mistake} />
          ))}
        </section>
      )}

      {!isOpen && turn.spokenFeedbackLocalized && (
        <section>
          <p>{turn.spokenFeedbackLocalized}</p>
          <button
            type="button"
            className="btn plain small"
            disabled={replaying}
            onClick={() => {
              setReplaying(true);
              void props
                .onReplayFeedback(turn.spokenFeedbackLocalized ?? '')
                .finally(() => setReplaying(false));
            }}
          >
            <Icon name={replaying ? 'playing' : 'play'} size={18} />
            {t.replayFeedback}
          </button>
        </section>
      )}

      {fixes.length > 0 && (
        <section>
          <h3>{t.fixesTitle}</h3>
          {fixes.map((fix) => (
            <div key={`${fix.word}-${fix.wrong_part}`} className="fix">
              <div>
                <strong lang="en">{fix.word}</strong>
                <em>{fix.wrong_part}</em>
                <p className="small">{fix.how_to_fix_uz}</p>
              </div>
              <ListenButton text={fix.word} say={say} t={t} />
              <ListenButton text={fix.word} say={say} t={t} speed={0.75} />
            </div>
          ))}
        </section>
      )}

      {!isOpen && turn.betterVariant && turn.betterVariant !== turn.heardText && (
        <section>
          <h3>{t.betterTitle}</h3>
          <div className="phrase">
            <div>
              <p className="read" lang="en">
                {turn.betterVariant}
              </p>
              {turn.upgradeReasonUz && <p className="small muted">{turn.upgradeReasonUz}</p>}
            </div>
            <ListenButton text={turn.betterVariant} say={say} t={t} />
            <ListenButton text={turn.betterVariant} say={say} t={t} speed={0.75} />
          </div>
          <Why
            token={props.token}
            t={t}
            said={turn.heardText || turn.intendedEnglish}
            better={turn.betterVariant}
          />
        </section>
      )}

      {!isOpen && (turn.alternativeVariants?.length ?? 0) > 0 && (
        <section>
          <h3>{t.variantsTitle}</h3>
          {turn.alternativeVariants?.map((variant) => (
            <div key={variant.english} className="phrase">
              <div>
                <p className="read" lang="en">
                  {variant.english}
                </p>
                <p className="small muted">{variant.style}</p>
              </div>
              <ListenButton text={variant.english} say={say} t={t} />
              <KeepPhrase
                token={props.token}
                t={t}
                text={variant.english.slice(0, 120)}
                onKept={props.onKept}
              />
            </div>
          ))}
        </section>
      )}

      {!isOpen && turn.userAudioUrl && (
        <section>
          <h3>{t.compareTitle}</h3>
          <div className="compare">
            <button
              type="button"
              className="btn small outline"
              onClick={() => props.onPlayMine(turn.userAudioUrl!)}
            >
              <Icon name="play" size={18} />
              {t.myVoice}
            </button>
            <button type="button" className="btn small outline" onClick={() => void say.say(model)}>
              <Icon name={say.isSaying(model) ? 'playing' : 'play'} size={18} />
              {t.sample}
            </button>
          </div>
        </section>
      )}
    </div>
  );
}

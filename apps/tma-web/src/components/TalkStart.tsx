import type { ReactNode } from 'react';
import type { TranslationPack } from '../i18n/translations.ts';
import type { ChatThreadSummary, Partner, UiLang } from '../types.ts';
import { Icon } from './Icon.tsx';
import { Model } from './Model.tsx';

/** Before a talk: who with, and what about. The partner can then say the first word. */
export function TalkStart<Topic extends string>(props: {
  t: TranslationPack;
  uiLang: UiLang;
  partners: Partner[];
  partnerId: string;
  onPartner: (partner: Partner) => void;
  /** Opens the voices the chosen partner can have. */
  onVoice?: () => void;
  topics: Array<{ id: Topic; label: string }>;
  /** The one that is chosen, or none when the learner wrote a topic of their own. */
  topic: Topic | null;
  ownTopic: string;
  onTopic: (topic: Topic) => void;
  /** The last talk, which can be gone on with. */
  last: ChatThreadSummary | undefined;
  onGoOn: (threadId: string) => void;
  children?: ReactNode;
}) {
  const { t, last } = props;
  const lastPartner = props.partners.find((partner) => partner.id === last?.partner);
  return (
    <div className="feed-inner">
      {props.partners.length > 0 && (
        <section>
          <h1 className="start-who">{t.partnerPickTitle}</h1>
          <div className="partners">
            {props.partners.map((partner) => {
              const isChosen = partner.id === props.partnerId;
              return (
                <div key={partner.id}>
                  <button
                    type="button"
                    className="who"
                    aria-pressed={isChosen}
                    onClick={() => props.onPartner(partner)}
                  >
                    <span className="partner-thing">
                      <Model subject={{ solid: partner.thing }} />
                    </span>
                    <strong>{partner.name}</strong>
                    <span>{partner.about[props.uiLang]}</span>
                  </button>
                  {isChosen && props.onVoice && (
                    <button
                      type="button"
                      className="who-voice"
                      aria-label={t.voiceOf(partner.name)}
                      onClick={props.onVoice}
                    >
                      <Icon name="talk" size={16} />
                      {t.voiceWord}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      <section>
        <h2 className="start-about">{t.talkPickTitle}</h2>
        <div className="topics">
          {props.ownTopic && (
            <button type="button" aria-pressed="true">
              {props.ownTopic}
            </button>
          )}
          {props.topics.map(({ id, label }) => (
            <button
              key={id}
              type="button"
              aria-pressed={id === props.topic}
              onClick={() => props.onTopic(id)}
            >
              {label}
            </button>
          ))}
        </div>
      </section>

      {last && (
        <div className="rows">
          <button type="button" className="row" onClick={() => props.onGoOn(last.id)}>
            {lastPartner && (
              <span className="plan-thing">
                <Model subject={{ solid: lastPartner.thing }} />
              </span>
            )}
            <span className="row-main">
              <strong>{t.talkGoOn}</strong>
              <span lang="en">{last.lastMessagePreview}</span>
            </span>
            <Icon name="right" size={20} />
          </button>
        </div>
      )}
      {props.children}
    </div>
  );
}

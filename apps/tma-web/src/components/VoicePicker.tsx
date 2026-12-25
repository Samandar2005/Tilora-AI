import { useEffect, useRef, useState } from 'react';
import type { TranslationPack } from '../i18n/translations.ts';
import { synthesizeSpeechWithMeta, triggerHaptic } from '../lib/apiClient.ts';
import { errorText } from '../lib/errorText.ts';
import { playAudioBlob, stopActiveAudioPlayback } from '../lib/speechFallback.ts';
import { isWoman } from '../lib/useVoices.ts';
import type { AccentTarget, Speaker, UiLang, VoiceChoice } from '../types.ts';
import { Icon } from './Icon.tsx';

/** All say the same, so that they can be compared. */
const SAMPLE = 'Hi! It’s so nice to meet you. Tell me, how was your day?';

/** Whose voice it is now. Opens the list of the others. */
export function VoiceRow(props: { label: string; about: string; onOpen: () => void }) {
  return (
    <div className="rows">
      <button type="button" className="row" onClick={props.onOpen}>
        <span className="voice-mark">
          <Icon name="talk" />
        </span>
        <span className="row-main">
          <strong>{props.label}</strong>
          <span>{props.about}</span>
        </span>
        <Icon name="right" size={20} />
      </button>
    </div>
  );
}

/**
 * The voices to choose from. A tap lets one speak and chooses it, as with the ringtones of a phone.
 */
export function VoicePicker(props: {
  token: string;
  t: TranslationPack;
  uiLang: UiLang;
  targetAccent: AccentTarget;
  voices: VoiceChoice[];
  chosen: Speaker;
  onChoose: (speaker: Speaker) => void;
  /** Reads aloud while an open microphone does not listen. */
  beside?: (read: () => Promise<void>) => Promise<void>;
}) {
  const { t, beside = (read) => read() } = props;
  const [saying, setSaying] = useState<Speaker | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  /** The one that was tapped last; an earlier one may still be on its way. */
  const wanted = useRef<Speaker | null>(null);

  useEffect(
    () => () => {
      wanted.current = null;
      stopActiveAudioPlayback();
    },
    [],
  );

  const hear = async (voice: VoiceChoice) => {
    const [speaker] = voice.speakers;
    stopActiveAudioPlayback();
    setErrorMsg(null);
    if (wanted.current === speaker) {
      wanted.current = null;
      setSaying(null);
      return;
    }
    wanted.current = speaker;
    setSaying(speaker);
    triggerHaptic('light');
    if (!voice.speakers.includes(props.chosen)) props.onChoose(speaker);
    try {
      const { token, targetAccent } = props;
      // Not `playSpeech`: another voice in its place would be a false promise
      const { blob } = await synthesizeSpeechWithMeta({
        token,
        text: SAMPLE,
        targetAccent,
        speaker,
      });
      if (wanted.current === speaker) await beside(() => playAudioBlob(blob));
    } catch (err) {
      if (wanted.current === speaker) setErrorMsg(errorText(err, t));
    } finally {
      if (wanted.current === speaker) {
        wanted.current = null;
        setSaying(null);
      }
    }
  };

  const list = (voices: VoiceChoice[]) => (
    <div className="rows">
      {voices.map((voice) => {
        const isChosen = voice.speakers.includes(props.chosen);
        const isSaying = saying === voice.speakers[0];
        return (
          <button
            key={voice.speakers[0]}
            type="button"
            className="row"
            aria-pressed={isChosen}
            onClick={() => void hear(voice)}
          >
            <span className={isSaying ? 'voice-mark on' : 'voice-mark'}>
              <Icon name={isSaying ? 'playing' : 'play'} />
            </span>
            <span className="row-main">
              <strong>{voice.about[props.uiLang]}</strong>
            </span>
            {isChosen && <Icon name="check" />}
          </button>
        );
      })}
    </div>
  );
  const women = props.voices.filter((voice) => isWoman(voice.speakers[0]));
  const men = props.voices.filter((voice) => !isWoman(voice.speakers[0]));

  return (
    <div className="stack" style={{ gap: 18 }}>
      <p className="muted">{t.voicePickHint}</p>
      {women.length > 0 && men.length > 0 ? (
        <>
          <section className="voice-group">
            <h3>{t.voicesWomen}</h3>
            {list(women)}
          </section>
          <section className="voice-group">
            <h3>{t.voicesMen}</h3>
            {list(men)}
          </section>
        </>
      ) : (
        list(props.voices)
      )}
      {errorMsg && (
        <p className="note bad" role="alert">
          {errorMsg}
        </p>
      )}
    </div>
  );
}

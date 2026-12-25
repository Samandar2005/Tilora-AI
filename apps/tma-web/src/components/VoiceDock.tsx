import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { TranslationPack } from '../i18n/translations.ts';
import type { SilkSignal } from '../lib/silk.ts';
import { Icon, type IconName } from './Icon.tsx';
import { Silk } from './Silk.tsx';

/**
 * The one place to answer from, always under the partner's last line: a microphone over the cloth
 * that the voice weaves, or a text field for noisy places.
 */
export function VoiceDock(props: {
  t: TranslationPack;
  /** What the silk under the microphone shows. */
  signal: SilkSignal;
  status: string;
  mic: { icon: IconName | 'wait'; label: string; onPress: () => void };
  /** Extra action at the thumb side, e.g. "send now". */
  action?: ReactNode;
  busy: boolean;
  /** Resolves to false when the message was not delivered, and the text goes back to the field. */
  onSendText: (text: string) => Promise<boolean>;
  footnote?: string;
  /** Whether the text field is open, where somebody else has to know or decide it. */
  typing?: { is: boolean; set: (typing: boolean) => void };
  /** What to write, when it is not an answer in English. */
  placeholder?: string;
  children?: ReactNode;
}) {
  const { t } = props;
  const own = useState(false);
  const [typing, setTyping] = props.typing ? [props.typing.is, props.typing.set] : own;
  const placeholder = props.placeholder ?? t.typePlaceholder;
  const [draft, setDraft] = useState('');
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (typing) inputRef.current?.focus();
  }, [typing, placeholder]);

  const send = async () => {
    const text = draft.trim();
    if (!text || props.busy) return;
    setDraft('');
    if (!(await props.onSendText(text))) setDraft((next) => next || text);
  };

  return (
    <div className="dock">
      <div className="dock-inner">
        {props.children}

        {typing ? (
          <form
            className="composer"
            onSubmit={(e) => {
              e.preventDefault();
              void send();
            }}
          >
            <button
              type="button"
              className="icon-btn brand"
              aria-label={t.speakInstead}
              onClick={() => setTyping(false)}
            >
              <Icon name="mic" size={24} />
            </button>
            <input
              ref={inputRef}
              type="text"
              className="text-input"
              lang={props.placeholder ? undefined : 'en'}
              autoComplete="off"
              enterKeyHint="send"
              value={draft}
              placeholder={placeholder}
              aria-label={placeholder}
              onChange={(e) => setDraft(e.target.value)}
            />
            <button
              type="submit"
              className="btn primary"
              disabled={!draft.trim() || props.busy}
              aria-label={t.send}
            >
              {props.busy ? <span className="spinner" /> : <Icon name="send" />}
            </button>
          </form>
        ) : (
          <>
            <div className="stage">
              <Silk pose="stage" signal={props.signal} />
              <button
                type="button"
                className="mic"
                aria-label={props.mic.label}
                disabled={props.mic.icon === 'wait'}
                onClick={props.mic.onPress}
              >
                {props.mic.icon === 'wait' ? (
                  <span className="spinner" />
                ) : (
                  <Icon name={props.mic.icon} size={32} />
                )}
              </button>
            </div>
            <div className="dock-row">
              <button
                type="button"
                className="icon-btn"
                aria-label={t.typeInstead}
                title={t.typeInstead}
                disabled={props.busy}
                onClick={() => setTyping(true)}
              >
                <Icon name="keyboard" size={24} />
              </button>
              <p className="dock-status" role="status">
                {props.status}
              </p>
              <div>{props.action}</div>
            </div>
          </>
        )}
        {props.footnote && <p className="shortcuts">{props.footnote}</p>}
      </div>
    </div>
  );
}

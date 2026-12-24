import { useEffect, useId, useRef, type ReactNode } from 'react';
import type { TranslationPack } from '../i18n/translations.ts';
import type { Say, SaySpeed } from '../lib/useSay.ts';
import { Icon } from './Icon.tsx';

const FOCUSABLE = 'button:not(:disabled), input:not(:disabled), select, a[href], [tabindex="0"]';

/** Bottom sheet on phones, dialog on wider screens. Escape, the veil and the cross all close it. */
export function Sheet(props: {
  title: string;
  closeLabel: string;
  onClose: () => void;
  wide?: boolean;
  columns?: boolean;
  children: ReactNode;
}) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement | null>(null);
  const onCloseRef = useRef(props.onClose);
  onCloseRef.current = props.onClose;

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const panel = panelRef.current;
    panel?.focus();
    document.body.style.overflow = 'hidden';

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (e.key !== 'Tab' || !panel) return;
      const items = Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE));
      const first = items[0];
      const last = items.at(-1);
      const active = document.activeElement;
      if (e.shiftKey && (active === first || active === panel)) {
        e.preventDefault();
        last?.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first?.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('keydown', onKeyDown, true);
      document.body.style.overflow = '';
      opener?.focus();
    };
  }, []);

  return (
    <div
      className="veil"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) props.onClose();
      }}
    >
      <div
        ref={panelRef}
        className={props.wide ? 'sheet wide' : 'sheet'}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
      >
        <div className="sheet-head">
          <h2 id={titleId}>{props.title}</h2>
          <button
            type="button"
            className="icon-btn"
            aria-label={props.closeLabel}
            onClick={props.onClose}
          >
            <Icon name="close" />
          </button>
        </div>
        <div className={props.columns ? 'sheet-body columns' : 'sheet-body'}>{props.children}</div>
      </div>
    </div>
  );
}

/** Choose one of a few. */
export function Segmented<T extends string>(props: {
  label: string;
  value: T;
  options: Array<{ value: T; label: string }>;
  onChange: (value: T) => void;
  layout?: 'scroll' | 'wrap';
}) {
  return (
    <div
      className={props.layout ? `seg ${props.layout}` : 'seg'}
      role="group"
      aria-label={props.label}
    >
      {props.options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={props.value === option.value}
          onClick={() => props.onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

/** Small speaker button next to English text. */
export function ListenButton(props: {
  text: string;
  say: Say;
  t: TranslationPack;
  speed?: SaySpeed;
}) {
  const speed = props.speed ?? 1;
  const active = props.say.isSaying(props.text, speed);
  return (
    <button
      type="button"
      className={active ? 'icon-btn on' : 'icon-btn brand'}
      aria-label={`${speed === 1 ? props.t.listen : props.t.listenSlow}: ${props.text}`}
      onClick={() => void props.say.say(props.text, speed)}
    >
      <Icon name={active ? 'playing' : speed === 1 ? 'play' : 'slow'} />
    </button>
  );
}

export function Avatar(props: { name: string; url: string | null; big?: boolean }) {
  const className = props.big ? 'avatar big' : 'avatar';
  if (props.url) return <img src={props.url} alt="" className={className} />;
  const parts = props.name.trim().split(/\s+/).filter(Boolean);
  const initials =
    parts.length > 1 ? `${parts[0][0]}${parts[1][0]}` : (parts[0] ?? 'T').slice(0, 2);
  return (
    <span className={className} aria-hidden="true">
      {initials.toUpperCase()}
    </span>
  );
}

/** A line that arrives word by word, the way it is spoken. */
export function Arriving({ text }: { text: string }) {
  return text.split(/(\s+)/).map((part, i) =>
    part.trim() ? (
      <span key={i} className="arriving" style={{ animationDelay: `${Math.min(i * 22, 900)}ms` }}>
        {part}
      </span>
    ) : (
      part
    ),
  );
}

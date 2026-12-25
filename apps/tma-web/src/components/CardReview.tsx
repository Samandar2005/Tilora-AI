import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import type { TranslationPack } from '../i18n/translations.ts';
import { errorText } from '../lib/errorText.ts';
import { celebrate, flightOf, heldAt, throwCard, type Flight } from '../lib/motion.ts';
import { previewSm2NextIntervals } from '../lib/vocabSm2.ts';
import type { VocabReviewGrade } from '../types.ts';
import { Icon } from './Icon.tsx';
import { Silk } from './Silk.tsx';

export interface ReviewCard {
  id: string;
  /** Where the card stands in the repetition schedule. */
  schedule: Parameters<typeof previewSm2NextIntervals>[0];
  front: ReactNode;
  back: ReactNode;
}

const GRADES: VocabReviewGrade[] = ['hard', 'good', 'easy'];
const FLIGHT_OF = { hard: 'left', good: 'up', easy: 'right' } as const;
const GRADE_OF: Record<Flight, VocabReviewGrade> = { left: 'hard', up: 'good', right: 'easy' };

/**
 * One card at a time: recall, check, grade. A tap turns the card; a turned card can be thrown left,
 * up or right instead of pressing a grade. Keys: Space shows the answer, 1-3 grade it.
 */
export function CardReview(props: {
  cards: ReviewCard[];
  t: TranslationPack;
  revealLabel: string;
  onGrade: (id: string, grade: VocabReviewGrade) => Promise<void>;
  onClose: () => void;
  /** What to say, and what to do next, after the last card. */
  done: { title: string; text: string; action: string; onAction: () => void };
}) {
  const { cards, t } = props;
  const cardRef = useRef<HTMLDivElement | null>(null);
  const [index, setIndex] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const card = cards[index];
  const hold = useRef<{ x: number; y: number; dx: number; dy: number } | null>(null);
  const doneRef = useRef<HTMLHeadingElement | null>(null);
  const finished = !card;
  useEffect(() => {
    if (finished) celebrate(doneRef.current);
  }, [finished]);

  /** Moves the card with the finger and shows which grade letting go would give. */
  const carry = (dx: number, dy: number) => {
    const el = cardRef.current;
    if (!el) return;
    if (revealed) {
      const to = flightOf(dx, dy);
      el.style.transform = `${heldAt(dx, dy)} rotateY(180deg)`;
      el.dataset.to = to ? GRADE_OF[to] : '';
    } else {
      // Before the answer is seen the card only leans towards the finger
      el.style.transform = `rotateY(${dx / 9}deg) rotateX(${-dy / 12}deg)`;
    }
  };
  const letGo = () => {
    const el = cardRef.current;
    const held = hold.current;
    hold.current = null;
    if (!el || !held) return;
    el.classList.remove('held');
    const to = revealed ? flightOf(held.dx, held.dy) : null;
    if (to) void grade(GRADE_OF[to], heldAt(held.dx, held.dy));
    el.style.transform = '';
    el.dataset.to = '';
    if (!revealed && Math.hypot(held.dx, held.dy) < 6) setRevealed(true);
  };

  const grade = async (value: VocabReviewGrade, from?: string) => {
    if (!card || saving) return;
    setSaving(true);
    setErrorMsg(null);
    // The card leaves while the grade is being saved, so nobody waits for the network
    const flight = throwCard(cardRef.current, FLIGHT_OF[value], from);
    try {
      await Promise.all([props.onGrade(card.id, value), flight.gone]);
      setRevealed(false);
      setIndex((i) => i + 1);
    } catch (err) {
      flight.back();
      setErrorMsg(errorText(err, t));
    } finally {
      setSaving(false);
    }
  };

  const keyRef = useRef<(e: KeyboardEvent) => void>(() => undefined);
  keyRef.current = (e) => {
    // Space on a focused button already presses that button
    if (e.code === 'Space' && e.target instanceof Element && e.target.closest('button')) return;
    if (!revealed && card && e.code === 'Space') {
      e.preventDefault();
      setRevealed(true);
    } else if (revealed && ['1', '2', '3'].includes(e.key)) {
      void grade(GRADES[Number(e.key) - 1]);
    }
  };
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => keyRef.current(e);
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  if (!card) {
    return (
      <div className="page cardview">
        <div />
        <div className="flash done">
          <div className="hero-cloth">
            <Silk pose="ribbon" unroll />
          </div>
          <h1 ref={doneRef}>{props.done.title}</h1>
          <p className="muted">{props.done.text}</p>
        </div>
        <div className="stack">
          <button type="button" className="btn primary block" onClick={props.done.onAction}>
            <Icon name="mic" />
            {props.done.action}
          </button>
          <button type="button" className="btn block" onClick={props.onClose}>
            {t.close}
          </button>
        </div>
      </div>
    );
  }

  const next = previewSm2NextIntervals(card.schedule);
  const labels = { hard: t.hard, good: t.good, easy: t.easy };

  return (
    <div className="page cardview">
      <div className="cardview-top">
        <button type="button" className="icon-btn" aria-label={t.close} onClick={props.onClose}>
          <Icon name="close" />
        </button>
        <div className="progress" aria-hidden="true">
          <div style={{ width: `${(index / cards.length) * 100}%` }} />
        </div>
        <span className="small muted num">{t.reviewLeft(index + 1, cards.length)}</span>
      </div>

      <div
        className="deck"
        style={{ '--under': Math.min(3, cards.length - index - 1) } as CSSProperties}
      >
        <i className="under" />
        <div
          key={card.id}
          ref={cardRef}
          className={revealed ? 'card turned' : 'card'}
          onPointerDown={(e) => {
            if (saving || (e.target instanceof Element && e.target.closest('button'))) return;
            hold.current = { x: e.clientX, y: e.clientY, dx: 0, dy: 0 };
            e.currentTarget.setPointerCapture(e.pointerId);
            e.currentTarget.classList.add('held');
          }}
          onPointerMove={(e) => {
            const held = hold.current;
            if (!held) return;
            held.dx = e.clientX - held.x;
            held.dy = e.clientY - held.y;
            carry(held.dx, held.dy);
          }}
          onPointerUp={letGo}
          onPointerCancel={letGo}
        >
          <div className="flash" inert={revealed}>
            {card.front}
          </div>
          <div className="flash back" inert={!revealed} aria-live="polite">
            {revealed && (
              <>
                {GRADES.map((value) => (
                  <span key={value} className={`stamp ${value}`} aria-hidden="true">
                    {labels[value]}
                  </span>
                ))}
                {card.back}
              </>
            )}
          </div>
        </div>
      </div>

      <div>
        {errorMsg && (
          <p className="note bad" role="alert" style={{ marginBottom: 10 }}>
            {errorMsg}
          </p>
        )}
        {revealed ? (
          <div className="grades">
            <p>{t.gradeAsk}</p>
            {GRADES.map((value) => (
              <button
                key={value}
                type="button"
                className="btn"
                disabled={saving}
                onClick={() => void grade(value)}
              >
                {labels[value]}
                <small>{t.days(next[value])}</small>
              </button>
            ))}
          </div>
        ) : (
          <button type="button" className="btn primary block" onClick={() => setRevealed(true)}>
            {props.revealLabel}
          </button>
        )}
      </div>
    </div>
  );
}

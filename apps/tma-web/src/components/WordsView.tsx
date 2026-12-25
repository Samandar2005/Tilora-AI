import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { TRANSLATIONS, type TranslationPack } from '../i18n/translations.ts';
import {
  fetchTenWordSentences,
  generateMoreDailyVocab,
  reviewVocabWordSm2,
  updateVocabWordStatus,
} from '../lib/apiClient.ts';
import { errorText } from '../lib/errorText.ts';
import { celebrate, flightOf, heldAt, throwCard, type Flight } from '../lib/motion.ts';
import { useSay, type Say } from '../lib/useSay.ts';
import { isVocabWordDueOnDate, previewSm2NextIntervals } from '../lib/vocabSm2.ts';
import type {
  AccentTarget,
  DailyVocabPayload,
  UiLang,
  UserVocabWord,
  VocabReviewGrade,
} from '../types.ts';
import { Icon } from './Icon.tsx';
import { Model } from './Model.tsx';
import { Silk } from './Silk.tsx';
import { ListenButton, Segmented } from './ui.tsx';

type Filter = 'today' | 'due' | 'all' | 'mastered';
const SENTENCES_PER_WORD = 10;

function withWord(vocab: DailyVocabPayload, word: UserVocabWord): DailyVocabPayload {
  const patch = (list: UserVocabWord[]) => list.map((w) => (w.id === word.id ? word : w));
  const allWords = patch(vocab.allWords);
  const byId = new Map([...(vocab.dueWords ?? []), ...allWords].map((w) => [w.id, w]));
  byId.set(word.id, word);
  const dueWords = [...byId.values()].filter((w) => isVocabWordDueOnDate(w, vocab.dateKey));
  return {
    ...vocab,
    allWords,
    dueWords,
    todayWords: patch(vocab.todayWords),
    targetForChat: patch(vocab.targetForChat),
    stats: {
      ...vocab.stats,
      dueTodayCount: dueWords.length,
      learnedCount: allWords.filter((w) => w.status !== 'new').length,
      masteredCount: allWords.filter((w) => w.status === 'mastered').length,
      totalChatReuses: allWords.reduce((sum, w) => sum + w.usageCountInChat, 0),
    },
  };
}

export function WordsView(props: {
  token: string;
  uiLang: UiLang;
  targetAccent: AccentTarget;
  vocab: DailyVocabPayload | null;
  startReview: boolean;
  onReviewStarted: () => void;
  accountButton: ReactNode;
  onVocabUpdated: (next: DailyVocabPayload) => void;
  onPractise: (sentence: string, word: string) => void;
  onTalk: () => void;
}) {
  const t = TRANSLATIONS[props.uiLang];
  const say = useSay(props.token, props.targetAccent);
  const { vocab } = props;
  const [filter, setFilter] = useState<Filter>('today');
  const [openId, setOpenId] = useState<string | null>(null);
  const [loadingId, setLoadingId] = useState<string | null>(null);
  const [deck, setDeck] = useState<UserVocabWord[] | null>(null);
  const [topic, setTopic] = useState('');
  const [generating, setGenerating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // The parent's payload may be newer than the one captured when a request started
  const vocabRef = useRef(vocab);
  vocabRef.current = vocab;
  const saveWord = (word: UserVocabWord) => {
    if (vocabRef.current) props.onVocabUpdated(withWord(vocabRef.current, word));
  };

  const dueWords = !vocab
    ? []
    : (vocab.dueWords ?? vocab.allWords.filter((w) => isVocabWordDueOnDate(w, vocab.dateKey)));

  useEffect(() => {
    if (!props.startReview || !vocab) return;
    if (dueWords.length > 0) setDeck(dueWords);
    props.onReviewStarted();
  }, [props.startReview, vocab]);

  if (deck) {
    return (
      <Review
        deck={deck}
        token={props.token}
        t={t}
        say={say}
        onGraded={saveWord}
        onClose={() => setDeck(null)}
        onTalk={props.onTalk}
      />
    );
  }

  const lists: Record<Filter, UserVocabWord[]> = {
    today: vocab?.todayWords ?? [],
    due: dueWords,
    all: vocab?.allWords ?? [],
    mastered: vocab?.allWords.filter((w) => w.status === 'mastered') ?? [],
  };

  const openSentences = async (word: UserVocabWord) => {
    if (word.examplesJson.length >= SENTENCES_PER_WORD) return;
    setLoadingId(word.id);
    setErrorMsg(null);
    try {
      saveWord((await fetchTenWordSentences(props.token, word.id)).word);
    } catch (err) {
      setErrorMsg(errorText(err, t));
    } finally {
      setLoadingId(null);
    }
  };

  const toggleKnown = async (word: UserVocabWord) => {
    try {
      const next = word.status === 'mastered' ? 'learning' : 'mastered';
      saveWord((await updateVocabWordStatus(props.token, word.id, next)).word);
    } catch {
      setErrorMsg(t.error);
    }
  };

  const generate = async () => {
    setGenerating(true);
    setErrorMsg(null);
    try {
      props.onVocabUpdated(await generateMoreDailyVocab(props.token, topic, 10));
      setTopic('');
      setFilter('today');
      window.scrollTo({ top: 0 });
    } catch (err) {
      setErrorMsg(errorText(err, t));
    } finally {
      setGenerating(false);
    }
  };

  return (
    <div className="page">
      <header className="page-head">
        <h1>{t.wordsTitle}</h1>
        {props.accountButton}
      </header>

      {dueWords.length > 0 && (
        <div className="review-call">
          <div className="review-deck">
            <Model subject={{ solid: 'deck' }} live />
          </div>
          <div>
            <h2>{t.reviewTitle(dueWords.length)}</h2>
            <p>{t.reviewSub}</p>
          </div>
          <button type="button" className="btn" onClick={() => setDeck(dueWords)}>
            {t.reviewStart}
          </button>
        </div>
      )}

      {errorMsg && (
        <p className="note bad" role="alert">
          {errorMsg}
        </p>
      )}

      {!vocab ? (
        <div className="stack" role="status" aria-label={t.loading}>
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="skeleton" style={{ height: 72 }} />
          ))}
        </div>
      ) : (
        <>
          <Segmented
            label={t.wordsTitle}
            layout="scroll"
            value={filter}
            onChange={setFilter}
            options={(
              [
                ['today', t.filterToday],
                ['due', t.filterDue],
                ['all', t.filterAll],
                ['mastered', t.filterMastered],
              ] as const
            ).map(([value, label]) => ({ value, label: `${label} ${lists[value].length}` }))}
          />

          {lists[filter].length === 0 ? (
            <p className="muted" style={{ padding: '22px 4px' }}>
              {filter === 'due' ? t.reviewNone : t.wordsEmpty}
            </p>
          ) : (
            <ul className="rows" style={{ marginTop: 14 }}>
              {lists[filter].map((word) => (
                <WordRow
                  key={word.id}
                  word={word}
                  open={openId === word.id}
                  loading={loadingId === word.id}
                  t={t}
                  say={say}
                  onToggle={() => setOpenId((id) => (id === word.id ? null : word.id))}
                  onSentences={() => void openSentences(word)}
                  onToggleKnown={() => void toggleKnown(word)}
                  onPractise={(sentence) => props.onPractise(sentence, word.word)}
                />
              ))}
            </ul>
          )}

          <form
            className="block new-words"
            onSubmit={(e) => {
              e.preventDefault();
              if (!generating) void generate();
            }}
          >
            <h2>{t.wordsMore}</h2>
            <label className="field">
              {t.wordsTopicLabel}
              <input
                type="text"
                value={topic}
                maxLength={80}
                placeholder={t.wordsTopicPlaceholder}
                onChange={(e) => setTopic(e.target.value)}
              />
            </label>
            <button type="submit" className="btn primary" disabled={generating}>
              {generating && <span className="spinner" />}
              {generating ? t.wordsGenerating : t.wordsGenerate}
            </button>
          </form>
        </>
      )}
    </div>
  );
}

function WordRow(props: {
  word: UserVocabWord;
  open: boolean;
  loading: boolean;
  t: TranslationPack;
  say: Say;
  onToggle: () => void;
  onSentences: () => void;
  onToggleKnown: () => void;
  onPractise: (sentence: string) => void;
}) {
  const { word, t, say } = props;
  const status = {
    new: t.statusNew,
    learning: t.statusLearning,
    mastered: t.statusMastered,
  }[word.status];

  return (
    <li className="word">
      <div className="word-head">
        <button
          type="button"
          className="word-toggle"
          aria-expanded={props.open}
          onClick={props.onToggle}
        >
          <b lang="en">{word.word}</b>
          <i>{word.ipa}</i>
          <span>{word.meaningLocalized}</span>
        </button>
        <ListenButton text={word.word} say={say} t={t} />
      </div>
      {props.open && (
        <div className="word-body">
          <p className="word-meta tag">
            <span>{word.cefrLevel}</span>
            <span>{status}</span>
            <span>{t.usedInTalk(word.usageCountInChat, word.targetUseCount)}</span>
          </p>
          {word.examplesJson.length > 0 && (
            <ul>
              {word.examplesJson.map((example) => (
                <li key={example.english} className="sentence">
                  <div className="phrase">
                    <div style={{ paddingTop: 0 }}>
                      <p className="read" lang="en">
                        {example.english}
                      </p>
                      <p className="small muted">{example.localized}</p>
                    </div>
                    <ListenButton text={example.english} say={say} t={t} />
                    <button
                      type="button"
                      className="icon-btn brand"
                      aria-label={`${t.practise}: ${example.english}`}
                      title={t.practise}
                      onClick={() => props.onPractise(example.english)}
                    >
                      <Icon name="mic" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
          <div className="word-actions">
            {word.examplesJson.length < SENTENCES_PER_WORD && (
              <button
                type="button"
                className="btn small"
                disabled={props.loading}
                onClick={props.onSentences}
              >
                {props.loading && <span className="spinner" />}
                {props.loading ? t.sentencesLoading : t.sentences}
              </button>
            )}
            <button type="button" className="btn small outline" onClick={props.onToggleKnown}>
              {word.status === 'mastered' ? t.markLearning : t.markKnown}
            </button>
          </div>
        </div>
      )}
    </li>
  );
}

const GRADES: VocabReviewGrade[] = ['hard', 'good', 'easy'];
const FLIGHT_OF = { hard: 'left', good: 'up', easy: 'right' } as const;
const GRADE_OF: Record<Flight, VocabReviewGrade> = { left: 'hard', up: 'good', right: 'easy' };

/**
 * One word at a time: recall, check, grade. A tap turns the card; a turned card can be thrown left,
 * up or right instead of pressing a grade. Keys: Space shows the answer, 1-3 grade it.
 */
function Review(props: {
  deck: UserVocabWord[];
  token: string;
  t: TranslationPack;
  say: Say;
  onGraded: (word: UserVocabWord) => void;
  onClose: () => void;
  onTalk: () => void;
}) {
  const { deck, t, say } = props;
  const cardRef = useRef<HTMLDivElement | null>(null);
  const [index, setIndex] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const word = deck[index];
  const hold = useRef<{ x: number; y: number; dx: number; dy: number } | null>(null);
  const doneRef = useRef<HTMLHeadingElement | null>(null);
  const finished = !word;
  useEffect(() => {
    if (finished) celebrate(doneRef.current);
  }, [finished]);

  /** Moves the card with the finger and shows which grade letting go would give. */
  const carry = (dx: number, dy: number) => {
    const card = cardRef.current;
    if (!card) return;
    if (revealed) {
      const to = flightOf(dx, dy);
      card.style.transform = `${heldAt(dx, dy)} rotateY(180deg)`;
      card.dataset.to = to ? GRADE_OF[to] : '';
    } else {
      // Before the answer is seen the card only leans towards the finger
      card.style.transform = `rotateY(${dx / 9}deg) rotateX(${-dy / 12}deg)`;
    }
  };
  const letGo = () => {
    const card = cardRef.current;
    const held = hold.current;
    hold.current = null;
    if (!card || !held) return;
    card.classList.remove('held');
    const to = revealed ? flightOf(held.dx, held.dy) : null;
    if (to) void grade(GRADE_OF[to], heldAt(held.dx, held.dy));
    card.style.transform = '';
    card.dataset.to = '';
    if (!revealed && Math.hypot(held.dx, held.dy) < 6) setRevealed(true);
  };

  const grade = async (value: VocabReviewGrade, from?: string) => {
    if (!word || saving) return;
    setSaving(true);
    setErrorMsg(null);
    // The card leaves while the grade is being saved, so nobody waits for the network
    const flight = throwCard(cardRef.current, FLIGHT_OF[value], from);
    try {
      const [saved] = await Promise.all([
        reviewVocabWordSm2(props.token, word.id, value),
        flight.gone,
      ]);
      props.onGraded(saved.word);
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
    if (!revealed && word && e.code === 'Space') {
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

  if (!word) {
    return (
      <div className="page cardview">
        <div />
        <div className="flash done">
          <div className="hero-cloth">
            <Silk pose="ribbon" unroll />
          </div>
          <h1 ref={doneRef}>{t.reviewDoneTitle(deck.length)}</h1>
          <p className="muted">{t.reviewDoneSub}</p>
        </div>
        <div className="stack">
          <button type="button" className="btn primary block" onClick={props.onTalk}>
            <Icon name="mic" />
            {t.reviewDoneCta}
          </button>
          <button type="button" className="btn block" onClick={props.onClose}>
            {t.close}
          </button>
        </div>
      </div>
    );
  }

  const next = previewSm2NextIntervals(word);
  const example = word.examplesJson[0]?.english;
  const labels = { hard: t.hard, good: t.good, easy: t.easy };

  return (
    <div className="page cardview">
      <div className="cardview-top">
        <button type="button" className="icon-btn" aria-label={t.close} onClick={props.onClose}>
          <Icon name="close" />
        </button>
        <div className="progress" aria-hidden="true">
          <div style={{ width: `${(index / deck.length) * 100}%` }} />
        </div>
        <span className="small muted num">{t.reviewLeft(index + 1, deck.length)}</span>
      </div>

      <div
        className="deck"
        style={{ '--under': Math.min(3, deck.length - index - 1) } as CSSProperties}
      >
        <i className="under" />
        <div
          key={word.id}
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
            <p className="flash-word" lang="en">
              {word.word}
            </p>
            <p className="flash-ipa">{word.ipa}</p>
            <ListenButton text={word.word} say={say} t={t} />
          </div>
          <div className="flash back" inert={!revealed} aria-live="polite">
            {revealed && (
              <>
                {GRADES.map((value) => (
                  <span key={value} className={`stamp ${value}`} aria-hidden="true">
                    {labels[value]}
                  </span>
                ))}
                <p className="flash-ipa" lang="en">
                  {word.word}
                </p>
                <p className="flash-answer">{word.meaningLocalized}</p>
                {example && (
                  <p className="read" lang="en">
                    {example}
                  </p>
                )}
                <ListenButton text={example ?? word.word} say={say} t={t} />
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
            {t.reviewReveal}
          </button>
        )}
      </div>
    </div>
  );
}

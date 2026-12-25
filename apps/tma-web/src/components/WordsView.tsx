import { useEffect, useRef, useState, type ReactNode } from 'react';
import { TRANSLATIONS, type TranslationPack } from '../i18n/translations.ts';
import {
  fetchTenWordSentences,
  generateMoreDailyVocab,
  keepPhrase,
  reviewVocabWordSm2,
  updateVocabWordStatus,
} from '../lib/apiClient.ts';
import { errorText } from '../lib/errorText.ts';
import { useSay, type Say } from '../lib/useSay.ts';
import { isVocabWordDueOnDate } from '../lib/vocabSm2.ts';
import type {
  AccentTarget,
  DailyQuota,
  DailyVocabPayload,
  UiLang,
  UserProgressSnapshot,
  UserVocabWord,
} from '../types.ts';
import { CardReview } from './CardReview.tsx';
import { Icon } from './Icon.tsx';
import { MistakesPanel } from './MistakesPanel.tsx';
import { Model } from './Model.tsx';
import { ListenButton, Segmented } from './ui.tsx';
import { WordSentence } from './WordSentence.tsx';

export type ReviewStart = 'words' | 'mistakes' | { only: string[] };
type Filter = 'today' | 'due' | 'all' | 'mastered';
const SENTENCES_PER_WORD = 10;

/** The cards of a homework: those still to be learned, or all of them for another round. */
export function pickCards(
  only: readonly string[],
  due: readonly UserVocabWord[],
  all: readonly UserVocabWord[],
): UserVocabWord[] {
  const wanted = new Set(only.map((word) => word.toLowerCase()));
  const isWanted = (item: UserVocabWord) => wanted.has(item.word.toLowerCase());
  const open = due.filter(isWanted);
  return open.length > 0 ? open : all.filter(isWanted);
}

function withWord(vocab: DailyVocabPayload, word: UserVocabWord): DailyVocabPayload {
  const patch = (list: UserVocabWord[]) => list.map((w) => (w.id === word.id ? word : w));
  const isNew = !vocab.allWords.some((w) => w.id === word.id);
  const allWords = isNew ? [word, ...vocab.allWords] : patch(vocab.allWords);
  const byId = new Map([...(vocab.dueWords ?? []), ...allWords].map((w) => [w.id, w]));
  byId.set(word.id, word);
  const dueWords = [...byId.values()].filter((w) => isVocabWordDueOnDate(w, vocab.dateKey));
  return {
    ...vocab,
    allWords,
    dueWords,
    todayWords: isNew ? [word, ...vocab.todayWords] : patch(vocab.todayWords),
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
  /** Opens this deck as soon as it has arrived; `only` holds the words of a homework. */
  startReview: ReviewStart | null;
  onReviewStarted: () => void;
  accountButton: ReactNode;
  onVocabUpdated: (next: DailyVocabPayload) => void;
  onQuotaUpdated: (q: DailyQuota) => void;
  onProgressUpdated: (p: UserProgressSnapshot) => void;
  onPractise: (sentence: string, word: string) => void;
  onTalk: () => void;
}) {
  const t = TRANSLATIONS[props.uiLang];
  const say = useSay(props.token, props.targetAccent);
  const { vocab } = props;
  const [tab, setTab] = useState<'words' | 'mistakes'>(
    props.startReview === 'mistakes' ? 'mistakes' : 'words',
  );
  const [reviewingMistakes, setReviewingMistakes] = useState(false);
  const [filter, setFilter] = useState<Filter>('today');
  const [openId, setOpenId] = useState<string | null>(null);
  const [loadingId, setLoadingId] = useState<string | null>(null);
  const [deck, setDeck] = useState<UserVocabWord[] | null>(null);
  const [topic, setTopic] = useState('');
  const [ownWord, setOwnWord] = useState('');
  const [adding, setAdding] = useState(false);
  const [note, setNote] = useState<string | null>(null);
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
    const start = props.startReview;
    if (!start || start === 'mistakes' || !vocab) return;
    const cards = start === 'words' ? dueWords : pickCards(start.only, dueWords, vocab.allWords);
    if (cards.length > 0) setDeck(cards);
    props.onReviewStarted();
  }, [props.startReview, vocab]);

  if (deck) {
    return (
      <CardReview
        t={t}
        revealLabel={t.reviewReveal}
        cards={deck.map((word) => {
          const example = word.ownSentence ?? word.examplesJson[0]?.english;
          return {
            id: word.id,
            schedule: word,
            front: (
              <>
                <p className="flash-word" lang="en">
                  {word.word}
                </p>
                <p className="flash-ipa">{word.ipa}</p>
                <ListenButton text={word.word} say={say} t={t} />
              </>
            ),
            back: (
              <>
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
            ),
          };
        })}
        onGrade={async (id, grade) => {
          saveWord((await reviewVocabWordSm2(props.token, id, grade)).word);
        }}
        onClose={() => setDeck(null)}
        done={{
          title: t.reviewDoneTitle(deck.length),
          text: t.reviewDoneSub,
          action: t.reviewDoneCta,
          onAction: props.onTalk,
        }}
      />
    );
  }

  const mistakes = (
    <MistakesPanel
      token={props.token}
      t={t}
      say={say}
      startReview={props.startReview === 'mistakes'}
      onReviewStarted={props.onReviewStarted}
      onReviewing={setReviewingMistakes}
      onTalk={props.onTalk}
    />
  );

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

  /** Adds a word met anywhere, and opens it: a sentence of one's own is the best way to keep it. */
  const addOwnWord = async () => {
    if (!ownWord.trim() || adding) return;
    setAdding(true);
    setErrorMsg(null);
    setNote(null);
    try {
      const { word, added } = await keepPhrase(props.token, { text: ownWord.trim() });
      saveWord(word);
      setOwnWord('');
      setFilter(added ? 'today' : 'all');
      setOpenId(word.id);
      if (!added) setNote(t.ownWordKnown);
    } catch (err) {
      setErrorMsg(errorText(err, t));
    } finally {
      setAdding(false);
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

  const head = !reviewingMistakes && (
    <>
      <header className="page-head">
        <h1>{t.wordsTitle}</h1>
        {props.accountButton}
      </header>
      <div className="words-tabs">
        <Segmented
          label={t.wordsTitle}
          value={tab}
          onChange={setTab}
          options={[
            { value: 'words', label: t.tabWords },
            { value: 'mistakes', label: t.tabMistakes },
          ]}
        />
      </div>
    </>
  );
  if (tab === 'mistakes') {
    return (
      <div className={reviewingMistakes ? undefined : 'page'}>
        {head}
        {mistakes}
      </div>
    );
  }

  return (
    <div className="page">
      {head}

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
          <form
            className="own-word"
            onSubmit={(e) => {
              e.preventDefault();
              void addOwnWord();
            }}
          >
            <input
              type="text"
              className="text-input"
              lang="en"
              autoComplete="off"
              autoCapitalize="off"
              value={ownWord}
              maxLength={80}
              placeholder={t.ownWordPlaceholder}
              aria-label={t.ownWordLabel}
              onChange={(e) => setOwnWord(e.target.value)}
            />
            <button type="submit" className="btn" disabled={!ownWord.trim() || adding}>
              {adding ? <span className="spinner" /> : <Icon name="plus" />}
              {t.ownWordAdd}
            </button>
          </form>
          {note && (
            <p className="note" role="status">
              {note}
            </p>
          )}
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
                >
                  <WordSentence
                    token={props.token}
                    word={word}
                    t={t}
                    say={say}
                    onChecked={saveWord}
                    onQuotaUpdated={props.onQuotaUpdated}
                    onProgressUpdated={props.onProgressUpdated}
                  />
                </WordRow>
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
  /** Making a sentence of one's own; only there while the word is open. */
  children: ReactNode;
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
          {props.children}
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

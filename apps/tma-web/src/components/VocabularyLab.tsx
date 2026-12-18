import { useState } from 'react';
import { TRANSLATIONS } from '../i18n/translations.ts';
import {
  fetchTenWordSentences,
  generateMoreDailyVocab,
  reviewVocabWordSm2,
  updateVocabWordStatus,
} from '../lib/apiClient.ts';
import { playServerTtsOrBrowserFallback } from '../lib/speechFallback.ts';
import { isVocabWordDueOnDate, previewSm2NextIntervals } from '../lib/vocabSm2.ts';
import type {
  AccentTarget,
  DailyVocabPayload,
  UiLang,
  UserProfile,
  UserVocabWord,
  VocabReviewGrade,
} from '../types.ts';

interface VocabularyLabProps {
  token: string;
  user: UserProfile;
  uiLang: UiLang;
  targetAccent: AccentTarget;
  vocab: DailyVocabPayload | null;
  onVocabUpdated: (next: DailyVocabPayload) => void;
  onPracticeSentenceInChat: (sentence: string, word: string) => void;
}

type VocabFilter = 'today' | 'due' | 'all' | 'mastered';

export function VocabularyLab(props: VocabularyLabProps) {
  const t = TRANSLATIONS[props.uiLang];
  const [filter, setFilter] = useState<VocabFilter>('today');
  const [topicInput, setTopicInput] = useState('');
  const [generatingBatch, setGeneratingBatch] = useState(false);
  const [loadingWordId, setLoadingWordId] = useState<string | null>(null);
  const [reviewingWordId, setReviewingWordId] = useState<string | null>(null);
  const [expandedWordId, setExpandedWordId] = useState<string | null>(null);
  const [playingText, setPlayingText] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const vocab = props.vocab;
  const dueWords: UserVocabWord[] = !vocab
    ? []
    : vocab.dueWords ?? vocab.allWords.filter((w) => isVocabWordDueOnDate(w, vocab.dateKey));
  const dueCount = vocab?.stats.dueTodayCount ?? dueWords.length;

  const visibleWords: UserVocabWord[] = !vocab
    ? []
    : filter === 'due'
      ? dueWords
      : filter === 'today'
        ? vocab.todayWords
        : filter === 'mastered'
          ? vocab.allWords.filter((w) => w.status === 'mastered')
          : vocab.allWords;

  const listenText = async (text: string) => {
    if (!text.trim() || playingText === text) return;
    setPlayingText(text);
    try {
      await playServerTtsOrBrowserFallback({
        token: props.token,
        text,
        targetAccent: props.targetAccent,
      });
    } finally {
      setPlayingText(null);
    }
  };

  const handleGenerateBatch = async () => {
    if (generatingBatch) return;
    setGeneratingBatch(true);
    setErrorMsg(null);
    try {
      const next = await generateMoreDailyVocab(props.token, topicInput, 10);
      props.onVocabUpdated(next);
      setFilter('today');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'So‘zlar yaratishda xato');
    } finally {
      setGeneratingBatch(false);
    }
  };

  const replaceWordInPayload = (updatedWord: UserVocabWord) => {
    if (!vocab) return;
    const patchList = (list: UserVocabWord[]) =>
      list.map((w) => (w.id === updatedWord.id ? updatedWord : w));
    const nextAll = patchList(vocab.allWords);
    const nextToday = patchList(vocab.todayWords);
    const mergedById = new Map<string, UserVocabWord>();
    for (const w of [...(vocab.dueWords ?? []), ...nextAll]) {
      mergedById.set(w.id, w.id === updatedWord.id ? updatedWord : w);
    }
    const nextDue = Array.from(mergedById.values()).filter((w) =>
      isVocabWordDueOnDate(w, vocab.dateKey),
    );
    props.onVocabUpdated({
      ...vocab,
      todayWords: nextToday,
      dueWords: nextDue,
      allWords: nextAll,
      targetForChat: patchList(vocab.targetForChat),
      stats: {
        ...vocab.stats,
        dueTodayCount: nextDue.length,
        learnedCount: nextAll.filter((w) => w.status === 'learning' || w.status === 'mastered').length,
        masteredCount: nextAll.filter((w) => w.status === 'mastered').length,
        totalChatReuses: nextAll.reduce((sum, w) => sum + w.usageCountInChat, 0),
      },
    });
  };

  const handleToggleTenSentences = async (word: UserVocabWord) => {
    if (expandedWordId === word.id) {
      setExpandedWordId(null);
      return;
    }

    if (word.examplesJson.length >= 10) {
      setExpandedWordId(word.id);
      return;
    }

    setLoadingWordId(word.id);
    setErrorMsg(null);
    try {
      const res = await fetchTenWordSentences(props.token, word.id);
      replaceWordInPayload(res.word);
      setExpandedWordId(word.id);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '10 ta gap tuzishda xato');
    } finally {
      setLoadingWordId(null);
    }
  };

  const handleToggleStatus = async (word: UserVocabWord) => {
    const nextStatus: UserVocabWord['status'] =
      word.status === 'mastered' ? 'learning' : 'mastered';
    try {
      const res = await updateVocabWordStatus(props.token, word.id, nextStatus);
      replaceWordInPayload(res.word);
    } catch {
      // Ignore transient status toggle error
    }
  };

  const handleSm2Review = async (word: UserVocabWord, grade: VocabReviewGrade) => {
    if (reviewingWordId === word.id) return;
    setReviewingWordId(word.id);
    setErrorMsg(null);
    try {
      const res = await reviewVocabWordSm2(props.token, word.id, grade);
      replaceWordInPayload(res.word);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'SM-2 saqlashda xato');
    } finally {
      setReviewingWordId((curr) => (curr === word.id ? null : curr));
    }
  };

  const statusLabel = (st: UserVocabWord['status']) =>
    st === 'mastered'
      ? t.vocabStatusMastered
      : st === 'learning'
        ? t.vocabStatusLearning
        : t.vocabStatusNew;

  return (
    <section className="panel">
      <div className="hero-card">
        <div className="hero-top">
          <div>
            <h1 className="hero-title">{t.vocabTitle}</h1>
            <p className="hero-sub">{t.vocabSubtitle}</p>
          </div>
          <span className="cefr-mini-pill">
            {props.user.cefrLevel} · {props.user.learningGoal}
          </span>
        </div>

        {vocab && (
          <div className="growth-strip">
            <span>
              📚 {vocab.stats.todayCount}/{vocab.stats.dailyTarget}
            </span>
            <button
              type="button"
              className="growth-due-jump"
              onClick={() => setFilter('due')}
            >
              🔁 {t.vocabFilterDue}: {dueCount}
            </button>
            <span>✓ {vocab.stats.masteredCount}</span>
            <span>
              💬 {t.vocabChatReusesLabel} {vocab.stats.totalChatReuses}
            </span>
          </div>
        )}

        <div className="vocab-topic-row">
          <input
            type="text"
            className="context-input"
            value={topicInput}
            onChange={(e) => setTopicInput(e.target.value)}
            placeholder={t.vocabTopicPlaceholder}
          />
          <button
            type="button"
            className="btn-teal btn-compact"
            disabled={generatingBatch}
            onClick={() => void handleGenerateBatch()}
          >
            {generatingBatch ? '...' : t.vocabGenerateBtn}
          </button>
        </div>

        <div className="filter-pills">
          <button
            type="button"
            className={filter === 'today' ? 'pill active' : 'pill'}
            onClick={() => setFilter('today')}
          >
            {t.vocabFilterToday} ({vocab?.todayWords.length ?? 0})
          </button>
          <button
            type="button"
            className={
              filter === 'due'
                ? 'pill active'
                : dueCount > 0
                  ? 'pill pill-due-highlight'
                  : 'pill'
            }
            onClick={() => setFilter('due')}
          >
            🔁 {t.vocabFilterDue} ({dueCount})
          </button>
          <button
            type="button"
            className={filter === 'all' ? 'pill active' : 'pill'}
            onClick={() => setFilter('all')}
          >
            {t.vocabFilterAll} ({vocab?.allWords.length ?? 0})
          </button>
          <button
            type="button"
            className={filter === 'mastered' ? 'pill active' : 'pill'}
            onClick={() => setFilter('mastered')}
          >
            {t.vocabFilterMastered} ({vocab?.stats.masteredCount ?? 0})
          </button>
        </div>

        {errorMsg && <div className="error-banner">{errorMsg}</div>}
      </div>

      {filter === 'due' && visibleWords.length === 0 && (
        <div className="result-card vocab-empty-due">
          <span>🎉 {t.vocabSm2EmptyDue}</span>
        </div>
      )}

      <div className="vocab-list">
        {visibleWords.map((w) => {
          const isExpanded = expandedWordId === w.id;
          const isLoading = loadingWordId === w.id;
          const isReviewing = reviewingWordId === w.id;
          const isDue = vocab ? isVocabWordDueOnDate(w, vocab.dateKey) : false;
          const previews = previewSm2NextIntervals(w);
          return (
            <article
              key={w.id}
              className={isExpanded ? 'result-card vocab-card is-expanded' : 'result-card vocab-card'}
            >
              <div className="vocab-card-top">
                <div className="vocab-word-main">
                  <div className="vocab-word-line">
                    <strong className="vocab-word-text">{w.word}</strong>
                    {w.ipa && <span className="vocab-ipa">{w.ipa}</span>}
                    <button
                      type="button"
                      className="btn-inline-listen"
                      onClick={() => void listenText(w.word)}
                    >
                      🔊
                    </button>
                  </div>
                  <p className="vocab-meaning">{w.meaningLocalized}</p>
                </div>

                <div className="vocab-badges">
                  <span className="domain-chip">{w.cefrLevel}</span>
                  <span className={`vocab-status-pill status-${w.status}`}>
                    {statusLabel(w.status)}
                  </span>
                  {isDue ? (
                    <span className="vocab-due-badge">⏰ {t.vocabSm2DueBadge}</span>
                  ) : (
                    w.lastUsedAt && (
                      <span className="vocab-next-badge">
                        ⏱ {t.vocabSm2DaysShort(w.intervalDays)} · EF {w.easeFactor.toFixed(1)}
                      </span>
                    )
                  )}
                </div>
              </div>

              <div className="vocab-meta-bar">
                <span>
                  {w.partOfSpeech} · {w.topic}
                </span>
                <span className="vocab-chat-count">
                  💬 {t.vocabChatReusesLabel} {w.usageCountInChat}/{w.targetUseCount}
                </span>
              </div>

              <div className="vocab-actions">
                <button
                  type="button"
                  className={isExpanded ? 'btn-primary btn-compact' : 'btn-teal btn-compact'}
                  disabled={isLoading}
                  onClick={() => void handleToggleTenSentences(w)}
                >
                  {isLoading
                    ? '...'
                    : isExpanded
                      ? t.vocabHideSentences
                      : `${t.vocabOpenTenSentences}${w.examplesJson.length >= 10 ? ' ✓' : ''}`}
                </button>
                <button
                  type="button"
                  className="btn-secondary btn-compact"
                  onClick={() => void handleToggleStatus(w)}
                >
                  {w.status === 'mastered' ? t.vocabMarkLearning : t.vocabMarkMastered}
                </button>
              </div>

              <div className="sm2-review-bar" role="group" aria-label="SM-2 review">
                <span className="sm2-label">SM-2</span>
                <div className="sm2-btn-row">
                  <button
                    type="button"
                    className="btn-sm2 sm2-hard"
                    disabled={isReviewing}
                    onClick={() => void handleSm2Review(w, 'hard')}
                  >
                    <span>{t.vocabSm2Hard}</span>
                    <small>{t.vocabSm2DaysShort(previews.hard)}</small>
                  </button>
                  <button
                    type="button"
                    className="btn-sm2 sm2-good"
                    disabled={isReviewing}
                    onClick={() => void handleSm2Review(w, 'good')}
                  >
                    <span>{t.vocabSm2Good}</span>
                    <small>{t.vocabSm2DaysShort(previews.good)}</small>
                  </button>
                  <button
                    type="button"
                    className="btn-sm2 sm2-easy"
                    disabled={isReviewing}
                    onClick={() => void handleSm2Review(w, 'easy')}
                  >
                    <span>{t.vocabSm2Easy}</span>
                    <small>{t.vocabSm2DaysShort(previews.easy)}</small>
                  </button>
                </div>
              </div>

              {isExpanded && w.examplesJson.length > 0 && (
                <div className="vocab-sentences-box">
                  <strong className="section-label">{t.vocabTenSentencesTitle}</strong>
                  <div className="vocab-sentences-list">
                    {w.examplesJson.map((ex, idx) => (
                      <div key={idx} className="vocab-sentence-item">
                        <div className="vocab-sentence-top">
                          <span className="vocab-idx">{idx + 1}.</span>
                          <span className="vocab-en">{ex.english}</span>
                          <button
                            type="button"
                            className="btn-inline-listen"
                            onClick={() => void listenText(ex.english)}
                          >
                            🔊
                          </button>
                        </div>
                        <p className="vocab-tr">{ex.localized}</p>
                        <button
                          type="button"
                          className="btn-practice-link"
                          onClick={() => props.onPracticeSentenceInChat(ex.english, w.word)}
                        >
                          {t.vocabPracticeInChat}
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </article>
          );
        })}
      </div>
    </section>
  );
}

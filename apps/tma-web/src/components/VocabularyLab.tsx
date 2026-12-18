import { useState } from 'react';
import { TRANSLATIONS } from '../i18n/translations.ts';
import {
  fetchTenWordSentences,
  generateMoreDailyVocab,
  updateVocabWordStatus,
} from '../lib/apiClient.ts';
import { playServerTtsOrBrowserFallback } from '../lib/speechFallback.ts';
import type {
  AccentTarget,
  DailyVocabPayload,
  UiLang,
  UserProfile,
  UserVocabWord,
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

type VocabFilter = 'today' | 'all' | 'mastered';

export function VocabularyLab(props: VocabularyLabProps) {
  const t = TRANSLATIONS[props.uiLang];
  const [filter, setFilter] = useState<VocabFilter>('today');
  const [topicInput, setTopicInput] = useState('');
  const [generatingBatch, setGeneratingBatch] = useState(false);
  const [loadingWordId, setLoadingWordId] = useState<string | null>(null);
  const [expandedWordId, setExpandedWordId] = useState<string | null>(null);
  const [playingText, setPlayingText] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const vocab = props.vocab;
  const visibleWords: UserVocabWord[] = !vocab
    ? []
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
    props.onVocabUpdated({
      ...vocab,
      todayWords: nextToday,
      allWords: nextAll,
      targetForChat: patchList(vocab.targetForChat),
      stats: {
        ...vocab.stats,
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

      <div className="vocab-list">
        {visibleWords.map((w) => {
          const isExpanded = expandedWordId === w.id;
          const isLoading = loadingWordId === w.id;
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

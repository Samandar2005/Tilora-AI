import { useEffect, useRef, useState } from 'react';
import type { TranslationPack } from '../i18n/translations.ts';
import { ApiError, checkWordSentence, triggerHaptic } from '../lib/apiClient.ts';
import { startMicRecording, type ActiveMicSession } from '../lib/audioRecorder.ts';
import { errorText, micText } from '../lib/errorText.ts';
import { stopActiveAudioPlayback } from '../lib/speechFallback.ts';
import type { Say } from '../lib/useSay.ts';
import type { DailyQuota, SentenceTry, UserProgressSnapshot, UserVocabWord } from '../types.ts';
import { MistakeCard } from './Correction.tsx';
import { Icon } from './Icon.tsx';
import { ListenButton } from './ui.tsx';

const LONGEST_MS = 20_000;

/** A sentence of one's own with the word, spoken or typed, and what is right or wrong in it. */
export function WordSentence(props: {
  token: string;
  word: UserVocabWord;
  t: TranslationPack;
  say: Say;
  onChecked: (word: UserVocabWord) => void;
  onQuotaUpdated: (q: DailyQuota) => void;
  onProgressUpdated: (p: UserProgressSnapshot) => void;
}) {
  const { t, say, word } = props;
  const [draft, setDraft] = useState('');
  const [state, setState] = useState<'idle' | 'recording' | 'checking'>('idle');
  const [result, setResult] = useState<(SentenceTry & { spoken: boolean }) | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const micRef = useRef<ActiveMicSession | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(
    () => () => {
      clearTimeout(timer.current);
      void micRef.current?.stop();
    },
    [],
  );

  const check = async (input: { text: string } | { audio: Blob }) => {
    setState('checking');
    setErrorMsg(null);
    setResult(null);
    try {
      const res = await checkWordSentence(props.token, word.id, input);
      setResult({ ...res, spoken: 'audio' in input });
      if (res.check.isRight) setDraft('');
      triggerHaptic(res.check.isRight ? 'success' : 'warning');
      props.onChecked(res.word);
      props.onQuotaUpdated(res.quota);
      if (res.userProgress) props.onProgressUpdated(res.userProgress);
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError && err.status === 429 ? t.quotaReached : errorText(err, t),
      );
    } finally {
      setState('idle');
    }
  };
  const finish = async () => {
    const session = micRef.current;
    if (!session) return;
    micRef.current = null;
    clearTimeout(timer.current);
    const { blob } = await session.stop();
    await check({ audio: blob });
  };
  const record = async () => {
    stopActiveAudioPlayback();
    setErrorMsg(null);
    try {
      micRef.current = await startMicRecording();
      setState('recording');
      timer.current = setTimeout(() => void finish(), LONGEST_MS);
    } catch {
      setErrorMsg(micText(t));
    }
  };

  const { check: found } = result ?? {};
  return (
    <section className="own-sentence">
      <h3>{t.ownSentence}</h3>
      {word.ownSentence && !result && (
        <div className="phrase">
          <p className="read" lang="en">
            {word.ownSentence}
          </p>
          <ListenButton text={word.ownSentence} say={say} t={t} />
        </div>
      )}
      <form
        className="composer"
        onSubmit={(e) => {
          e.preventDefault();
          if (draft.trim() && state === 'idle') void check({ text: draft.trim() });
        }}
      >
        <button
          type="button"
          className={state === 'recording' ? 'icon-btn on' : 'icon-btn brand'}
          aria-label={state === 'recording' ? t.testStop : t.ownSentenceSay}
          disabled={state === 'checking'}
          onClick={() => void (state === 'recording' ? finish() : record())}
        >
          <Icon name={state === 'recording' ? 'stop' : 'mic'} size={24} />
        </button>
        <input
          type="text"
          className="text-input"
          lang="en"
          autoComplete="off"
          enterKeyHint="send"
          value={draft}
          maxLength={300}
          disabled={state === 'recording'}
          placeholder={state === 'recording' ? t.dockTapStop : t.ownSentenceType}
          aria-label={t.ownSentenceType}
          onChange={(e) => setDraft(e.target.value)}
        />
        <button
          type="submit"
          className="btn primary"
          aria-label={t.send}
          disabled={!draft.trim() || state !== 'idle'}
        >
          {state === 'checking' ? <span className="spinner" /> : <Icon name="send" />}
        </button>
      </form>
      {errorMsg && (
        <p className="note bad" role="alert">
          {errorMsg}
        </p>
      )}
      {result && found && (
        <div className="sentence-verdict" aria-live="polite">
          {result.spoken && (
            <p className="small muted">
              {t.youSaid}{' '}
              <span className="read" lang="en">
                {result.said}
              </span>
            </p>
          )}
          <p className={found.isRight ? 'note good' : 'note'}>
            {found.isRight && <Icon name="check" />}
            <span>
              {found.isRight
                ? t.sentenceRight
                : found.usesWord
                  ? t.sentenceFix
                  : t.wordMissing(word.word)}{' '}
              {found.comment}
            </span>
          </p>
          {found.mistakes.map((mistake) => (
            <MistakeCard key={mistake.said} token={props.token} t={t} say={say} mistake={mistake} />
          ))}
          {(
            [
              [t.correctIs, found.isRight ? null : found.correct],
              [t.betterTitle, found.natural],
            ] as const
          ).map(
            ([label, text]) =>
              text && (
                <div key={label} className="phrase">
                  <div style={{ paddingTop: 0 }}>
                    <p className="small muted">{label}</p>
                    <p className="read" lang="en">
                      {text}
                    </p>
                  </div>
                  <ListenButton text={text} say={say} t={t} />
                </div>
              ),
          )}
        </div>
      )}
    </section>
  );
}

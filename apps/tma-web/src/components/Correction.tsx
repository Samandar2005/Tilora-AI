import { useState } from 'react';
import type { TranslationPack } from '../i18n/translations.ts';
import { ApiError, explainCorrection, keepPhrase } from '../lib/apiClient.ts';
import { errorText } from '../lib/errorText.ts';
import type { Say } from '../lib/useSay.ts';
import type { Explanation, SpottedMistake } from '../types.ts';
import { Icon } from './Icon.tsx';
import { ListenButton } from './ui.tsx';

/** "Why?" under a correction: the reason, two examples, and room for a question of one's own. */
export function Why(props: { token: string; t: TranslationPack; said: string; better: string }) {
  const { t } = props;
  const [answers, setAnswers] = useState<Array<Explanation & { question: string }>>([]);
  const [question, setQuestion] = useState('');
  const [asking, setAsking] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const ask = async (text: string) => {
    if (asking) return;
    setAsking(true);
    setErrorMsg(null);
    try {
      const answer = await explainCorrection(props.token, {
        said: props.said,
        better: props.better,
        question: text,
      });
      setAnswers((list) => [...list, { ...answer, question: text }]);
      setQuestion('');
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError && err.status === 429 ? t.quotaReached : errorText(err, t),
      );
    } finally {
      setAsking(false);
    }
  };

  return (
    <div className="why">
      {answers.length === 0 && (
        <button type="button" className="btn small" disabled={asking} onClick={() => void ask('')}>
          {asking ? <span className="spinner" /> : <Icon name="bulb" size={17} />}
          {t.why}
        </button>
      )}
      <div aria-live="polite">
        {answers.map((item, i) => (
          <div key={i} className="why-answer">
            {item.question && <p className="small muted">{item.question}</p>}
            <p>{item.answer}</p>
            {item.examples.map((example) => (
              <p key={example.english} className="why-example">
                <span className="read" lang="en">
                  {example.english}
                </span>
                <span className="small muted">{example.meaning}</span>
              </p>
            ))}
          </div>
        ))}
      </div>
      {errorMsg && (
        <p className="note bad" role="alert">
          {errorMsg}
        </p>
      )}
      {answers.length > 0 && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (question.trim()) void ask(question.trim());
          }}
        >
          <input
            type="text"
            className="text-input"
            value={question}
            maxLength={300}
            placeholder={t.whyAsk}
            aria-label={t.whyAsk}
            onChange={(e) => setQuestion(e.target.value)}
          />
          <button
            type="submit"
            className="icon-btn brand"
            aria-label={t.send}
            disabled={asking || !question.trim()}
          >
            {asking ? <span className="spinner" /> : <Icon name="send" />}
          </button>
        </form>
      )}
    </div>
  );
}

/** Puts a phrase into the learner's words with one tap. */
export function KeepPhrase(props: {
  token: string;
  t: TranslationPack;
  text: string;
  /** Known already, so nobody has to look it up. */
  meaning?: string;
  /** Sentence it comes from. */
  context?: string;
  onKept: () => void;
}) {
  const { t } = props;
  const [state, setState] = useState<'open' | 'saving' | 'kept' | 'failed'>('open');
  const label = { open: t.keep, saving: t.keep, kept: t.kept, failed: t.error }[state];

  const save = async () => {
    if (state === 'saving' || state === 'kept') return;
    setState('saving');
    try {
      await keepPhrase(props.token, {
        text: props.text,
        meaning: props.meaning,
        context: props.context,
      });
      setState('kept');
      props.onKept();
    } catch {
      setState('failed');
    }
  };

  return (
    <button
      type="button"
      className={state === 'kept' ? 'icon-btn kept' : 'icon-btn brand'}
      aria-label={`${label}: ${props.text}`}
      title={label}
      aria-disabled={state === 'kept' || undefined}
      onClick={() => void save()}
    >
      {state === 'saving' ? (
        <span className="spinner" />
      ) : (
        <Icon name={state === 'kept' ? 'check' : state === 'failed' ? 'refresh' : 'plus'} />
      )}
    </button>
  );
}

/** One mistake: what was said, what is right, and why. */
export function MistakeCard(props: {
  token: string;
  t: TranslationPack;
  say: Say;
  mistake: SpottedMistake;
}) {
  const { mistake, t } = props;
  return (
    <div className="mistake">
      <div className="mistake-line">
        <div>
          <p className="read muted" lang="en">
            <s>{mistake.said}</s>
          </p>
          <p className="read" lang="en">
            <b>{mistake.correct}</b>
          </p>
        </div>
        <ListenButton text={mistake.correct} say={props.say} t={t} />
      </div>
      {mistake.why && <p className="small">{mistake.why}</p>}
      <Why token={props.token} t={t} said={mistake.said} better={mistake.correct} />
    </div>
  );
}

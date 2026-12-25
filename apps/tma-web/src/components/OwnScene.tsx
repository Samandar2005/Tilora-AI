import { useState } from 'react';
import '../scene.css';
import type { TranslationPack } from '../i18n/translations.ts';
import { ApiError, createScene, triggerHaptic } from '../lib/apiClient.ts';
import { errorText } from '../lib/errorText.ts';
import type { ScenarioItem } from '../types.ts';

const SHORTEST = 8;

/** The learner writes what is ahead of them, and it becomes a scene to practise. */
export function OwnScene(props: {
  token: string;
  t: TranslationPack;
  onMade: (scene: ScenarioItem) => void;
  onOpenWaitlist: () => void;
}) {
  const { t } = props;
  const [request, setRequest] = useState('');
  const [making, setMaking] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const make = async () => {
    const text = request.trim();
    if (making || text.length < SHORTEST) return;
    setMaking(true);
    setErrorMsg(null);
    try {
      const scene = await createScene(props.token, text);
      triggerHaptic('success');
      setRequest('');
      props.onMade(scene);
    } catch (err) {
      triggerHaptic('warning');
      if (err instanceof ApiError && err.status === 429) {
        setErrorMsg(t.quotaReached);
        props.onOpenWaitlist();
      } else setErrorMsg(errorText(err, t));
    } finally {
      setMaking(false);
    }
  };

  return (
    <form
      className="own-scene"
      onSubmit={(e) => {
        e.preventDefault();
        void make();
      }}
    >
      <div className="own-scene-text">
        <h2>{t.ownScene}</h2>
        <p>{t.ownSceneSub}</p>
      </div>
      <textarea
        value={request}
        maxLength={400}
        placeholder={t.ownScenePlaceholder}
        aria-label={t.ownScene}
        disabled={making}
        onChange={(e) => setRequest(e.target.value)}
      />
      {!request.trim() && (
        <div className="own-ideas">
          {[t.ownSceneIdea1, t.ownSceneIdea2, t.ownSceneIdea3].map((idea) => (
            <button key={idea} type="button" onClick={() => setRequest(idea)}>
              {idea}
            </button>
          ))}
        </div>
      )}
      {errorMsg && (
        <p className="note bad" role="alert">
          {errorMsg}
        </p>
      )}
      <button
        type="submit"
        className="btn primary"
        disabled={making || request.trim().length < SHORTEST}
      >
        {making && <span className="spinner" />}
        {making ? t.ownSceneMaking : t.ownSceneMake}
      </button>
    </form>
  );
}

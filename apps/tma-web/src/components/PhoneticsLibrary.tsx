import { useState } from 'react';
import { TRANSLATIONS } from '../i18n/translations.ts';
import { synthesizeSpeechBlob } from '../lib/apiClient.ts';
import type { AccentTarget, PhonemeStat, PhoneticRule, UiLang } from '../types.ts';

interface PhoneticsLibraryProps {
  token: string;
  uiLang: UiLang;
  targetAccent: AccentTarget;
  rules: PhoneticRule[];
  stats: PhonemeStat[];
}

export function PhoneticsLibrary(props: PhoneticsLibraryProps) {
  const t = TRANSLATIONS[props.uiLang];
  const [playingId, setPlayingId] = useState<number | null>(null);
  const statMap = new Map(props.stats.map((s) => [s.ruleId, s]));

  const handleListen = async (rule: PhoneticRule) => {
    try {
      setPlayingId(rule.id);
      const blob = await synthesizeSpeechBlob({
        token: props.token,
        text: rule.examples.join(', '),
        targetAccent: props.targetAccent,
      });
      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);
      audio.onended = () => URL.revokeObjectURL(url);
      await audio.play();
    } finally {
      setPlayingId(null);
    }
  };

  return (
    <section className="panel">
      <div className="section-head">
        <h2>{t.phoneticsTitle}</h2>
        <p>{t.phoneticsSubtitle}</p>
      </div>

      <div className="rules-list">
        {props.rules.map((rule) => {
          const st = statMap.get(rule.id);
          return (
            <article key={rule.id} className="rule-card">
              <div className="rule-head">
                <div>
                  <span className="rule-id">#{rule.id}</span>
                  <strong className="rule-title">{rule.title[props.uiLang]}</strong>
                </div>
                <span className="ipa-pill">{rule.ipa}</span>
              </div>

              <p className="rule-tip">{rule.tip[props.uiLang]}</p>

              <div className="rule-meta">
                <span>
                  <small>{t.commonMistakeLabel}</small> {rule.commonMistakeUz}
                </span>
                {st && (
                  <span className="stat-pill">
                    {t.attemptsLabel} {Math.round(st.avgScore)}%
                  </span>
                )}
              </div>

              <div className="rule-foot">
                <span className="examples-txt">
                  <strong>{t.examplesLabel}</strong> {rule.examples.join(' • ')}
                </span>
                <button
                  type="button"
                  className="btn-secondary btn-sm"
                  disabled={playingId === rule.id}
                  onClick={() => handleListen(rule)}
                >
                  {playingId === rule.id ? '...' : t.listenExample}
                </button>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}

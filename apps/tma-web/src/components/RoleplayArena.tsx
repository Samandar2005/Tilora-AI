import { useRef, useState } from 'react';
import { TRANSLATIONS } from '../i18n/translations.ts';
import {
  ApiError,
  sendRoleplayTurn,
  sendRoleplayVoiceTurn,
  synthesizeSpeechBlob,
  triggerHaptic,
} from '../lib/apiClient.ts';
import { startMicRecording, type ActiveMicSession } from '../lib/audioRecorder.ts';
import type {
  AccentTarget,
  DailyQuota,
  ScenarioItem,
  SessionMode,
  UiLang,
} from '../types.ts';

interface ExamEvaluation {
  estimated_score: string;
  criteria?: { fluency?: number; lexical?: number; grammar?: number; pronunciation?: number };
  strong_points?: string[];
  top_3_upgrades?: Array<{ you_said: string; c1_upgrade: string; reason: string }>;
}

interface ChatTurnItem {
  role: 'user' | 'ai';
  text: string;
  hints?: { easy?: string; medium?: string; native?: string };
  examEval?: ExamEvaluation;
}

interface RoleplayArenaProps {
  token: string;
  uiLang: UiLang;
  targetAccent: AccentTarget;
  isPro: boolean;
  scenarios: ScenarioItem[];
  onQuotaUpdated: (q: DailyQuota) => void;
  onOpenWaitlist: () => void;
}

const MODE_FILTERS: Array<SessionMode | 'ALL'> = [
  'ALL',
  'IELTS',
  'DTM_CEFR',
  'DISPATCH',
  'VISA',
  'ROLEPLAY',
];

export function RoleplayArena(props: RoleplayArenaProps) {
  const t = TRANSLATIONS[props.uiLang];
  const [filter, setFilter] = useState<SessionMode | 'ALL'>('ALL');
  const [activeScenario, setActiveScenario] = useState<ScenarioItem | null>(null);
  const [turns, setTurns] = useState<ChatTurnItem[]>([]);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [recording, setRecording] = useState(false);
  const [showHints, setShowHints] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const micRef = useRef<ActiveMicSession | null>(null);

  const visibleScenarios = props.scenarios.filter((s) =>
    filter === 'ALL' ? true : s.mode === filter,
  );

  const openScenario = (scenario: ScenarioItem) => {
    if (!props.isPro && !scenario.isFreeTier) {
      props.onOpenWaitlist();
      return;
    }
    setActiveScenario(scenario);
    setErrorMsg(null);
    setTurns([
      {
        role: 'ai',
        text: `Welcome to "${scenario.titleJson.en}". ${scenario.missionTasks}`,
      },
    ]);
  };

  const appendAiPayload = (raw: string) => {
    let reply = raw;
    let hints: ChatTurnItem['hints'];
    let examEval: ExamEvaluation | undefined;
    try {
      const parsed = JSON.parse(raw) as {
        reply?: string;
        hints?: ChatTurnItem['hints'];
        estimated_score?: string;
        criteria?: ExamEvaluation['criteria'];
        strong_points?: string[];
        top_3_upgrades?: ExamEvaluation['top_3_upgrades'];
      };
      if (parsed.reply) {
        reply = parsed.reply;
        hints = parsed.hints;
      } else if (parsed.estimated_score) {
        reply = parsed.estimated_score;
        examEval = {
          estimated_score: parsed.estimated_score,
          criteria: parsed.criteria,
          strong_points: parsed.strong_points,
          top_3_upgrades: parsed.top_3_upgrades,
        };
      }
    } catch {
      // Plain text reply
    }
    setTurns((prev) => [...prev, { role: 'ai', text: reply, hints, examEval }]);
  };

  const handleApiError = (err: unknown) => {
    if (err instanceof ApiError && err.status === 429) {
      setErrorMsg(t.quotaReachedBody);
      props.onOpenWaitlist();
    } else if (err instanceof ApiError && err.status === 403) {
      props.onOpenWaitlist();
    } else {
      setErrorMsg(err instanceof Error ? err.message : 'Xato yuz berdi');
    }
  };

  const handleSend = async () => {
    if (!activeScenario || !draft.trim() || sending) return;
    const text = draft.trim();
    setDraft('');
    setSending(true);
    setErrorMsg(null);
    setTurns((prev) => [...prev, { role: 'user', text }]);

    try {
      const res = await sendRoleplayTurn({
        token: props.token,
        scenarioSlug: activeScenario.slug,
        userUtterance: text,
        activeSpeechSec: 15,
        targetAccent: props.targetAccent,
        uiLang: props.uiLang,
      });
      props.onQuotaUpdated(res.quota);
      appendAiPayload(res.responseRaw);
    } catch (err) {
      handleApiError(err);
    } finally {
      setSending(false);
    }
  };

  const handleToggleVoice = async () => {
    if (!activeScenario || sending) return;
    if (!recording) {
      try {
        setErrorMsg(null);
        triggerHaptic('light');
        micRef.current = await startMicRecording();
        setRecording(true);
      } catch {
        setErrorMsg(t.micPermissionErr);
      }
      return;
    }

    const session = micRef.current;
    micRef.current = null;
    setRecording(false);
    if (!session) return;

    setSending(true);
    try {
      const { blob, durationSec } = await session.stop();
      const res = await sendRoleplayVoiceTurn({
        token: props.token,
        scenarioSlug: activeScenario.slug,
        audioBlob: blob,
        activeSpeechSec: durationSec,
        targetAccent: props.targetAccent,
        uiLang: props.uiLang,
      });
      setTurns((prev) => [
        ...prev,
        { role: 'user', text: res.transcript || '(Ovozli javob)' },
      ]);
      props.onQuotaUpdated(res.quota);
      appendAiPayload(res.responseRaw);
      triggerHaptic('success');
    } catch (err) {
      triggerHaptic('warning');
      handleApiError(err);
    } finally {
      setSending(false);
    }
  };

  const handlePlayReply = async (text: string) => {
    const blob = await synthesizeSpeechBlob({
      token: props.token,
      text: text.slice(0, 320),
      targetAccent: props.targetAccent,
    });
    const url = URL.createObjectURL(blob);
    const audio = new Audio(url);
    audio.onended = () => URL.revokeObjectURL(url);
    await audio.play();
  };

  if (activeScenario) {
    const lastHints = [...turns].reverse().find((item) => item.hints)?.hints;

    return (
      <section className="panel">
        <div className="chat-header">
          <button
            type="button"
            className="btn-ghost btn-sm"
            onClick={() => setActiveScenario(null)}
          >
            ← {t.backToList}
          </button>
          <span className="domain-chip">{activeScenario.mode}</span>
        </div>

        <h3 className="chat-title">{activeScenario.titleJson[props.uiLang]}</h3>

        <div className="chat-feed">
          {turns.map((turn, idx) => (
            <div key={idx} className={`chat-bubble ${turn.role}`}>
              <p>{turn.text}</p>
              {turn.examEval && (
                <div className="exam-eval-box">
                  {turn.examEval.criteria && (
                    <div className="criteria-row">
                      <span>Fluency: {turn.examEval.criteria.fluency ?? '-'}</span>
                      <span>Lexical: {turn.examEval.criteria.lexical ?? '-'}</span>
                      <span>Grammar: {turn.examEval.criteria.grammar ?? '-'}</span>
                      <span>Pron: {turn.examEval.criteria.pronunciation ?? '-'}</span>
                    </div>
                  )}
                  {turn.examEval.top_3_upgrades?.slice(0, 3).map((u, ui) => (
                    <div key={ui} className="upgrade-item">
                      <small>"{u.you_said}" → </small>
                      <strong>{u.c1_upgrade}</strong>
                    </div>
                  ))}
                </div>
              )}
              {turn.role === 'ai' && (
                <button
                  type="button"
                  className="btn-inline"
                  onClick={() => void handlePlayReply(turn.text)}
                >
                  {t.listenExample}
                </button>
              )}
            </div>
          ))}
        </div>

        {lastHints && (
          <div className="hints-wrap">
            <button
              type="button"
              className="btn-secondary btn-sm"
              onClick={() => setShowHints((s) => !s)}
            >
              {showHints ? t.hideHints : t.showHints}
            </button>
            {showHints && (
              <div className="hints-box">
                {lastHints.easy && (
                  <div>
                    <strong>{t.hintEasy}:</strong> {lastHints.easy}
                  </div>
                )}
                {lastHints.medium && (
                  <div>
                    <strong>{t.hintMedium}:</strong> {lastHints.medium}
                  </div>
                )}
                {lastHints.native && (
                  <div>
                    <strong>{t.hintNative}:</strong> {lastHints.native}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {errorMsg && <div className="error-banner">{errorMsg}</div>}

        <div className="chat-composer">
          <button
            type="button"
            className={recording ? 'btn-danger' : 'btn-teal'}
            disabled={sending}
            onClick={() => void handleToggleVoice()}
            title="Ovozli javob"
          >
            {recording ? 'Stop' : 'Mic'}
          </button>
          <input
            type="text"
            value={draft}
            placeholder={t.inputPlaceholder}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void handleSend();
            }}
          />
          <button
            type="button"
            className="btn-primary"
            disabled={sending || !draft.trim() || recording}
            onClick={() => void handleSend()}
          >
            {sending ? '...' : t.sendMessage}
          </button>
        </div>
      </section>
    );
  }

  return (
    <section className="panel">
      <div className="section-head">
        <h2>{t.roleplayTitle}</h2>
        <p>{t.roleplaySubtitle}</p>
      </div>

      <div className="filter-row">
        {MODE_FILTERS.map((m) => (
          <button
            key={m}
            type="button"
            className={filter === m ? 'pill active' : 'pill'}
            onClick={() => setFilter(m)}
          >
            {m === 'ALL' ? t.allFilter : m.replace('_', ' ')}
          </button>
        ))}
      </div>

      <div className="scenario-list">
        {visibleScenarios.map((sc) => {
          const locked = !props.isPro && !sc.isFreeTier;
          return (
            <article key={sc.slug} className="scenario-card">
              <div className="scenario-top">
                <span className="domain-chip">{sc.mode}</span>
                <span className={locked ? 'tier-badge pro' : 'tier-badge free'}>
                  {locked ? t.proTag : t.freeTag}
                </span>
              </div>
              <h4>{sc.titleJson[props.uiLang]}</h4>
              <p>{sc.descriptionJson[props.uiLang]}</p>
              <button
                type="button"
                className={locked ? 'btn-secondary' : 'btn-primary'}
                onClick={() => openScenario(sc)}
              >
                {locked ? `${t.proTag} • ${t.proCta}` : t.startScenario}
              </button>
            </article>
          );
        })}
      </div>
    </section>
  );
}

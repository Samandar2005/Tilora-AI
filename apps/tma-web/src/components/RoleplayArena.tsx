import { useEffect, useRef, useState } from 'react';
import { TRANSLATIONS } from '../i18n/translations.ts';
import {
  ApiError,
  fetchChatThreadDetail,
  fetchChatThreads,
  saveChatThread,
  sendRoleplayTurn,
  sendRoleplayVoiceTurn,
  triggerHaptic,
} from '../lib/apiClient.ts';
import { playServerTtsOrBrowserFallback } from '../lib/speechFallback.ts';
import { startMicRecording, type ActiveMicSession } from '../lib/audioRecorder.ts';
import type {
  AccentTarget,
  ChatThreadSummary,
  DailyQuota,
  ScenarioItem,
  SessionMode,
  UiLang,
  UserProfile,
  UserProgressSnapshot,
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
  user: UserProfile;
  uiLang: UiLang;
  targetAccent: AccentTarget;
  isPro: boolean;
  scenarios: ScenarioItem[];
  onQuotaUpdated: (q: DailyQuota) => void;
  onProgressUpdated?: (p: UserProgressSnapshot) => void;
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
  const [roleplayThreadId, setRoleplayThreadId] = useState<string | null>(null);
  const [savedRoleplays, setSavedRoleplays] = useState<ChatThreadSummary[]>([]);
  const [turns, setTurns] = useState<ChatTurnItem[]>([]);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [recording, setRecording] = useState(false);
  const [showHints, setShowHints] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const micRef = useRef<ActiveMicSession | null>(null);

  useEffect(() => {
    void fetchChatThreads(props.token, 'roleplay')
      .then((list) => setSavedRoleplays(list))
      .catch(() => undefined);
  }, [props.token, props.user.id]);

  const persistRoleplayTurns = async (
    scenario: ScenarioItem,
    nextTurns: ChatTurnItem[],
    existingId: string | null,
  ) => {
    try {
      const saved = await saveChatThread(props.token, {
        id: existingId ?? undefined,
        kind: 'roleplay',
        title: `${scenario.mode}: ${scenario.titleJson[props.uiLang] ?? scenario.slug}`,
        contextPreset: scenario.slug,
        customContext: scenario.mode,
        targetAccent: props.targetAccent,
        latestCefr: props.user.cefrLevel,
        turnsJson: nextTurns.map((item, idx) => ({
          id: `rp_${idx}`,
          heardText: item.text,
          intendedEnglish: item.text,
          betterVariant: '',
          upgradeReasonUz: '',
          aiReply: item.role === 'ai' ? item.text : '',
          turnStatus: 'continue_chat',
          retryTarget: '',
          intelligibilityPct: 80,
          cefr: props.user.cefrLevel,
        })),
        historyJson: nextTurns.map((item) => ({ role: item.role, text: item.text })),
      });
      setRoleplayThreadId(saved.id);
      const list = await fetchChatThreads(props.token, 'roleplay');
      setSavedRoleplays(list);
    } catch {
      // Ignore save failure silently
    }
  };

  const visibleScenarios = props.scenarios.filter((s) =>
    filter === 'ALL' ? true : s.mode === filter,
  );

  const openScenario = async (scenario: ScenarioItem) => {
    if (!props.isPro && !scenario.isFreeTier) {
      props.onOpenWaitlist();
      return;
    }
    setActiveScenario(scenario);
    setErrorMsg(null);
    const prev = savedRoleplays.find((item) => item.contextPreset === scenario.slug);
    if (prev) {
      try {
        const detail = await fetchChatThreadDetail(props.token, prev.id);
        setRoleplayThreadId(detail.id);
        setTurns(detail.historyJson.map((h) => ({ role: h.role, text: h.text })));
        return;
      } catch {
        // Start clean below
      }
    }
    setRoleplayThreadId(null);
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
    setTurns((prev) => {
      const next = [...prev, { role: 'ai' as const, text: reply, hints, examEval }];
      if (activeScenario) {
        void persistRoleplayTurns(activeScenario, next, roleplayThreadId);
      }
      return next;
    });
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
      if (res.userProgress) props.onProgressUpdated?.(res.userProgress);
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
      if (res.userProgress) props.onProgressUpdated?.(res.userProgress);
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
    await playServerTtsOrBrowserFallback({
      token: props.token,
      text: text.slice(0, 320),
      targetAccent: props.targetAccent,
    });
  };

  if (activeScenario) {
    const lastHints = [...turns].reverse().find((item) => item.hints)?.hints;

    return (
      <section className="panel roleplay-active-grid">
        <div className="roleplay-mission-col">
          <div className="result-card roleplay-mission-card">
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
            <p className="mission-desc">{activeScenario.descriptionJson[props.uiLang]}</p>
            <div className="mission-task-box">
              <span>Target · {activeScenario.cefrTarget}</span>
              <p>{activeScenario.missionTasks}</p>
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
          </div>
        </div>

        <div className="roleplay-chat-col">
          <div className="result-card roleplay-chat-surface">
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
          </div>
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
          const saved = savedRoleplays.find((item) => item.contextPreset === sc.slug);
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
                onClick={() => void openScenario(sc)}
              >
                {locked
                  ? `${t.proTag} • ${t.proCta}`
                  : saved
                    ? `${t.liveContinueChat} (${saved.turnsCount})`
                    : t.startScenario}
              </button>
            </article>
          );
        })}
      </div>
    </section>
  );
}

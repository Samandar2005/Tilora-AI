import { useEffect, useRef, useState, type ReactNode } from 'react';
import { TRANSLATIONS, type TranslationPack } from '../i18n/translations.ts';
import {
  ApiError,
  fetchChatThreadDetail,
  fetchChatThreads,
  saveChatThread,
  sendRoleplayTurn,
  sendRoleplayVoiceTurn,
  triggerHaptic,
} from '../lib/apiClient.ts';
import { errorText } from '../lib/errorText.ts';
import { startMicRecording, type ActiveMicSession } from '../lib/audioRecorder.ts';
import {
  parseRoleplayAnswer,
  toDialogueHistory,
  toSavedRoleplay,
  type ExamEvaluation,
  type RoleplayTurn,
} from '../lib/roleplay.ts';
import { stopActiveAudioPlayback } from '../lib/speechFallback.ts';
import { useFollowEnd } from '../lib/useFollowEnd.ts';
import { useSay } from '../lib/useSay.ts';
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
import { Icon } from './Icon.tsx';
import { useSilkSignal } from './Silk.tsx';
import { ListenButton } from './ui.tsx';
import { VoiceDock } from './VoiceDock.tsx';

interface ScenesViewProps {
  token: string;
  user: UserProfile;
  uiLang: UiLang;
  targetAccent: AccentTarget;
  scenarios: ScenarioItem[];
  accountButton: ReactNode;
  onQuotaUpdated: (q: DailyQuota) => void;
  onProgressUpdated: (p: UserProgressSnapshot) => void;
  onOpenWaitlist: () => void;
}

export function ScenesView(props: ScenesViewProps) {
  const t = TRANSLATIONS[props.uiLang];
  const [saved, setSaved] = useState<ChatThreadSummary[]>([]);
  const [active, setActive] = useState<ScenarioItem | null>(null);

  const refreshSaved = () =>
    fetchChatThreads(props.token, 'roleplay').then(setSaved, () => undefined);
  useEffect(() => {
    void refreshSaved();
  }, [props.token, props.user.id]);

  if (active) {
    return (
      <Scene
        key={active.slug}
        {...props}
        scenario={active}
        savedThreadId={saved.find((item) => item.contextPreset === active.slug)?.id ?? null}
        onSaved={() => void refreshSaved()}
        onBack={() => setActive(null)}
      />
    );
  }

  const groups: Array<{ title: string; modes: SessionMode[] }> = [
    { title: t.groupExam, modes: ['IELTS', 'DTM_CEFR'] },
    { title: t.groupDispatch, modes: ['DISPATCH'] },
    { title: t.groupVisa, modes: ['VISA'] },
    { title: t.groupOther, modes: ['ROLEPLAY', 'FREE_TALK'] },
  ];

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>{t.scenesTitle}</h1>
          <p>{t.scenesSub}</p>
        </div>
        {props.accountButton}
      </header>

      {props.scenarios.length === 0 && (
        <div className="stack" role="status" aria-label={t.loading}>
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="skeleton" style={{ height: 76 }} />
          ))}
        </div>
      )}

      {groups.map((group) => {
        const items = props.scenarios.filter((item) => group.modes.includes(item.mode));
        if (items.length === 0) return null;
        return (
          <section key={group.title} className="section">
            <h2>{group.title}</h2>
            <div className="rows">
              {items.map((item) => {
                const locked = !props.user.isPro && !item.isFreeTier;
                return (
                  <button
                    key={item.slug}
                    type="button"
                    className="row"
                    onClick={() => (locked ? props.onOpenWaitlist() : setActive(item))}
                  >
                    <span className="row-main">
                      <strong>{item.titleJson[props.uiLang]}</strong>
                      <span>{item.descriptionJson[props.uiLang]}</span>
                    </span>
                    <span className="scene-level">{item.cefrTarget}</span>
                    {locked ? (
                      <span className="tag">
                        <Icon name="lock" size={18} />
                        Pro
                      </span>
                    ) : (
                      <Icon name="right" />
                    )}
                  </button>
                );
              })}
            </div>
          </section>
        );
      })}
    </div>
  );
}

function Scene(
  props: ScenesViewProps & {
    scenario: ScenarioItem;
    savedThreadId: string | null;
    onSaved: () => void;
    onBack: () => void;
  },
) {
  const { scenario } = props;
  const t = TRANSLATIONS[props.uiLang];
  const say = useSay(props.token, props.targetAccent);
  const [loading, setLoading] = useState(props.savedThreadId !== null);
  const [turns, setTurns] = useState<RoleplayTurn[]>([]);
  const [sending, setSending] = useState(false);
  const [recording, setRecording] = useState(false);
  const signal = useSilkSignal(recording ? 'live' : sending ? 'busy' : 'idle');
  const [showHints, setShowHints] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const micRef = useRef<ActiveMicSession | null>(null);
  const threadIdRef = useRef(props.savedThreadId);
  const mountedRef = useRef(true);
  const feedRef = useFollowEnd(`${turns.length}:${sending}:${loading}`, turns.length > 0);

  useEffect(() => {
    mountedRef.current = true;
    if (props.savedThreadId) {
      fetchChatThreadDetail(props.token, props.savedThreadId)
        .then((detail) => {
          if (mountedRef.current) setTurns(detail.historyJson);
        })
        .catch(() => {
          threadIdRef.current = null;
        })
        .finally(() => {
          if (mountedRef.current) setLoading(false);
        });
    }
    return () => {
      // An answer that arrives after leaving the scene must not play or be shown elsewhere
      mountedRef.current = false;
      stopActiveAudioPlayback();
      void micRef.current?.stop();
    };
  }, []);

  const save = async (next: RoleplayTurn[]) => {
    try {
      const title = `${scenario.mode}: ${scenario.titleJson[props.uiLang] ?? scenario.slug}`;
      const thread = await saveChatThread(props.token, {
        id: threadIdRef.current ?? undefined,
        kind: 'roleplay',
        title: title.slice(0, 120),
        contextPreset: scenario.slug,
        customContext: scenario.mode,
        targetAccent: props.targetAccent,
        latestCefr: props.user.cefrLevel,
        ...toSavedRoleplay(next, props.user.cefrLevel),
      });
      threadIdRef.current = thread.id;
      props.onSaved();
    } catch {
      // The chat goes on; the next turn saves the whole conversation again
    }
  };

  const runTurn = async (
    ask: () => Promise<{
      heard: string;
      responseRaw: string;
      quota: DailyQuota;
      userProgress?: UserProgressSnapshot | null;
    }>,
    typed?: string,
  ): Promise<boolean> => {
    const before = turns;
    setSending(true);
    setErrorMsg(null);
    setShowHints(false);
    if (typed) setTurns([...before, { role: 'user', text: typed }]);
    try {
      const res = await ask();
      const answer = parseRoleplayAnswer(res.responseRaw);
      const next: RoleplayTurn[] = [...before, { role: 'user', text: res.heard }, answer];
      if (mountedRef.current) {
        setTurns(next);
        props.onQuotaUpdated(res.quota);
        if (res.userProgress) props.onProgressUpdated(res.userProgress);
        triggerHaptic('success');
        void say.say(answer.text.slice(0, 480));
      }
      // Awaited so that the next turn is added to the same saved conversation
      await save(next);
      return true;
    } catch (err) {
      if (!mountedRef.current) return false;
      triggerHaptic('warning');
      setTurns(before);
      if (err instanceof ApiError && (err.status === 429 || err.status === 403)) {
        setErrorMsg(err.status === 429 ? t.quotaReached : null);
        props.onOpenWaitlist();
      } else {
        setErrorMsg(errorText(err, t));
      }
      return false;
    } finally {
      if (mountedRef.current) setSending(false);
    }
  };

  const common = {
    token: props.token,
    scenarioSlug: scenario.slug,
    targetAccent: props.targetAccent,
    uiLang: props.uiLang,
  };

  const sendText = (text: string) =>
    runTurn(async () => {
      const res = await sendRoleplayTurn({
        ...common,
        history: toDialogueHistory(turns),
        userUtterance: text,
        activeSpeechSec: 0, // the API estimates the time from the text
      });
      return { ...res, heard: text };
    }, text);

  const toggleMic = async () => {
    if (!recording) {
      try {
        stopActiveAudioPlayback();
        setErrorMsg(null);
        triggerHaptic('light');
        micRef.current = await startMicRecording((level) => {
          signal.level = level;
        });
        setRecording(true);
      } catch {
        setErrorMsg(t.micDenied);
      }
      return;
    }
    const session = micRef.current;
    micRef.current = null;
    setRecording(false);
    if (!session) return;
    const { blob, durationSec } = await session.stop();
    void runTurn(async () => {
      const res = await sendRoleplayVoiceTurn({
        ...common,
        history: toDialogueHistory(turns),
        audioBlob: blob,
        activeSpeechSec: durationSec,
      });
      return { ...res, heard: res.transcript };
    });
  };

  const last = turns.at(-1);
  const hints = last?.hints;

  return (
    <section className="talk" aria-label={scenario.titleJson[props.uiLang]}>
      <header className="talk-head with-back">
        <button type="button" className="icon-btn" aria-label={t.back} onClick={props.onBack}>
          <Icon name="back" />
        </button>
        <h1 className="talk-topic" style={{ letterSpacing: 0 }}>
          <span>{scenario.titleJson[props.uiLang]}</span>
        </h1>
        <span className="scene-level" style={{ paddingRight: 12 }}>
          {scenario.cefrTarget}
        </span>
      </header>

      <div className="feed" ref={feedRef}>
        {!loading && (
          <div className={turns.length > 0 ? 'feed-inner has-turns' : 'feed-inner'}>
            <div className="scene-task">
              <h3>{t.sceneTask}</h3>
              <p>{scenario.descriptionJson[props.uiLang]}</p>
              <p className="read" lang="en" style={{ marginTop: 6, fontSize: 17 }}>
                {scenario.missionTasks}
              </p>
            </div>
            {turns.map((turn, idx) =>
              turn.role === 'user' ? (
                <div key={idx} className="learner" style={{ paddingBottom: 11 }}>
                  <p className="read" lang="en">
                    {turn.text}
                  </p>
                </div>
              ) : (
                <div key={idx} className={turn === last ? 'partner' : 'partner past'}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <p className="read" lang="en">
                      {turn.text}
                    </p>
                    {turn.examEval && <ExamCard evaluation={turn.examEval} t={t} />}
                  </div>
                  <ListenButton text={turn.text.slice(0, 480)} say={say} t={t} />
                </div>
              ),
            )}
            {sending && (
              <p className="pending-line" role="status">
                <span className="spinner" />
                {t.dockThinking}
              </p>
            )}
          </div>
        )}
        {errorMsg && (
          <p className="note bad" role="alert" style={{ marginTop: 16 }}>
            {errorMsg}
          </p>
        )}
      </div>

      <VoiceDock
        t={t}
        signal={signal}
        status={recording ? t.dockTapStop : sending ? t.dockThinking : t.dockIdle}
        mic={
          sending
            ? { icon: 'wait', label: t.dockThinking, onPress: () => undefined }
            : recording
              ? { icon: 'stop', label: t.testStop, onPress: () => void toggleMic() }
              : { icon: 'mic', label: t.micStart, onPress: () => void toggleMic() }
        }
        busy={sending || recording}
        action={
          hints &&
          !sending &&
          !recording && (
            <button
              type="button"
              className="btn plain small"
              aria-expanded={showHints}
              onClick={() => setShowHints((v) => !v)}
            >
              <Icon name="bulb" size={18} />
              {showHints ? t.hintsHide : t.hintsShow}
            </button>
          )
        }
        onSendText={sendText}
      >
        {showHints && hints && (
          <div className="dock-strip" style={{ alignItems: 'flex-start' }}>
            <div className="stack" style={{ gap: 6 }}>
              {(
                [
                  [t.hintEasy, hints.easy],
                  [t.hintMedium, hints.medium],
                  [t.hintNative, hints.native],
                ] as const
              ).map(
                ([label, text]) =>
                  text && (
                    <div key={label} className="phrase">
                      <div style={{ paddingTop: 0 }}>
                        <small>{label}</small>
                        <p className="read" lang="en">
                          {text}
                        </p>
                      </div>
                      <ListenButton text={text} say={say} t={t} />
                    </div>
                  ),
              )}
            </div>
          </div>
        )}
      </VoiceDock>
    </section>
  );
}

function ExamCard({ evaluation, t }: { evaluation: ExamEvaluation; t: TranslationPack }) {
  const { criteria } = evaluation;
  const marks: Array<[string, number | undefined]> = [
    ['Fluency', criteria?.fluency],
    ['Vocabulary', criteria?.lexical],
    ['Grammar', criteria?.grammar],
  ];
  return (
    <div className="exam" style={{ marginTop: 10 }}>
      <span className="muted">{t.examScore}</span>
      <strong>{evaluation.estimated_score}</strong>
      <div className="exam-marks">
        {marks.map(
          ([label, value]) =>
            value !== undefined && (
              <span key={label} lang="en">
                {label} <b className="num">{value}</b>
              </span>
            ),
        )}
      </div>
      <p className="small muted">{t.examNoVoice}</p>
      {(evaluation.top_3_upgrades?.length ?? 0) > 0 && (
        <div>
          <h3>{t.betterTitle}</h3>
          <ul>
            {evaluation.top_3_upgrades?.slice(0, 3).map((item) => (
              <li key={item.you_said} lang="en">
                <span className="muted">{item.you_said}</span>
                <p className="read">{item.c1_upgrade}</p>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

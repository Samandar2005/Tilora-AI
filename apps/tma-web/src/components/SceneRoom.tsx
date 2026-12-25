import { Suspense, useEffect, useRef, useState } from 'react';
import '../call.css';
import '../scene.css';
import { TRANSLATIONS, type TranslationPack } from '../i18n/translations.ts';
import {
  ApiError,
  fetchChatThreadDetail,
  newClipUpload,
  saveChatThread,
  sendRoleplayTurn,
  sendRoleplayVoiceTurn,
  triggerHaptic,
} from '../lib/apiClient.ts';
import { startMicRecording, type ActiveMicSession } from '../lib/audioRecorder.ts';
import { errorText, micText } from '../lib/errorText.ts';
import { thingOf } from '../lib/things.ts';
import { celebrate } from '../lib/motion.ts';
import {
  isPhraseUsed,
  openingOf,
  parseRoleplayAnswer,
  savedGoals,
  toDialogueHistory,
  toSavedRoleplay,
  type ExamEvaluation,
  type RoleplayTurn,
} from '../lib/roleplay.ts';
import { averageClarity } from '../lib/clarity.ts';
import { stopActiveAudioPlayback } from '../lib/speechFallback.ts';
import { split } from '../lib/split.tsx';
import { useFollowEnd } from '../lib/useFollowEnd.ts';
import { useSay, type Say } from '../lib/useSay.ts';
import type {
  AccentTarget,
  ChatTurnItem,
  DailyQuota,
  LiveCallEnd,
  ScenarioItem,
  UiLang,
  UserProfile,
  UserProgressSnapshot,
} from '../types.ts';
import { KeepPhrase } from './Correction.tsx';
import { Icon } from './Icon.tsx';
import { Model } from './Model.tsx';
import { useSilkSignal } from './Silk.tsx';
import { TalkSummarySheet } from './TalkSummarySheet.tsx';
import { ListenButton } from './ui.tsx';
import { VoiceDock } from './VoiceDock.tsx';

const LiveCallView = split(() => import('./LiveCallView.tsx').then((m) => m.LiveCallView));

/** One scene: who you talk to, what to get done, the talk itself, and a look back on it. */
export function SceneRoom(props: {
  token: string;
  user: UserProfile;
  uiLang: UiLang;
  targetAccent: AccentTarget;
  scenario: ScenarioItem;
  savedThreadId: string | null;
  onSaved: () => void;
  onBack: () => void;
  quota: DailyQuota | null;
  /** Only for a scene the learner made. */
  onDelete?: () => void;
  onQuotaUpdated: (q: DailyQuota) => void;
  onProgressUpdated: (p: UserProgressSnapshot) => void;
  /** A call has been counted: the streak, the points and the sounds are other ones now. */
  onCallCounted: () => void;
  onPractiseSound: (ruleId: number) => void;
  onOpenWaitlist: () => void;
}) {
  const { scenario, uiLang } = props;
  const t = TRANSLATIONS[uiLang];
  /** The other person has a voice of their own; phrases for the learner are read in the usual one. */
  const partner = useSay(props.token, props.targetAccent, scenario.speaker);
  const liveSecLeft = props.quota?.liveSecRemaining ?? 0;
  const canCall = props.user.isPro || liveSecLeft > 0;
  const reader = useSay(props.token, props.targetAccent);
  const [loading, setLoading] = useState(props.savedThreadId !== null);
  const [turns, setTurns] = useState<RoleplayTurn[]>(() =>
    props.savedThreadId ? [] : openingOf(scenario),
  );
  const [goalsDone, setGoalsDone] = useState<string[]>([]);
  /** Goals reached with the last message, to be told about once. */
  const [justDone, setJustDone] = useState<string[]>([]);
  const [sending, setSending] = useState(false);
  const [recording, setRecording] = useState(false);
  const signal = useSilkSignal(recording ? 'live' : sending ? 'busy' : 'idle');
  const [showHints, setShowHints] = useState(false);
  const [showSummary, setShowSummary] = useState(false);
  const [calling, setCalling] = useState(false);
  /** The last call, with how the learner sounded once that is known. */
  const [heard, setHeard] = useState<ChatTurnItem[]>([]);
  const [rating, setRating] = useState<'coming' | 'failed' | null>(null);
  const [threadId, setThreadId] = useState(props.savedThreadId);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const micRef = useRef<ActiveMicSession | null>(null);
  const threadIdRef = useRef(props.savedThreadId);
  const mountedRef = useRef(true);
  const feedRef = useFollowEnd(`${turns.length}:${sending}:${loading}`, turns.length > 0);

  useEffect(() => {
    if (canCall) void LiveCallView.preload().catch(() => undefined);
    mountedRef.current = true;
    if (props.savedThreadId) {
      fetchChatThreadDetail(props.token, props.savedThreadId)
        .then((detail) => {
          if (!mountedRef.current) return;
          setTurns(detail.historyJson);
          setGoalsDone(savedGoals(detail.turnsJson, scenario));
        })
        .catch(() => {
          threadIdRef.current = null;
          setThreadId(null);
          setTurns(openingOf(scenario));
        })
        .finally(() => {
          if (mountedRef.current) setLoading(false);
        });
    } else if (scenario.opening) {
      void partner.say(scenario.opening); // the other person begins
    }
    return () => {
      // An answer that arrives after leaving the scene must not play or be shown elsewhere
      mountedRef.current = false;
      stopActiveAudioPlayback();
      void micRef.current?.stop();
    };
  }, []);

  const save = async (next: RoleplayTurn[], done: string[]) => {
    try {
      const title = `${scenario.mode}: ${scenario.titleJson[uiLang] ?? scenario.slug}`;
      const thread = await saveChatThread(props.token, {
        id: threadIdRef.current ?? undefined,
        kind: 'roleplay',
        title: title.slice(0, 120),
        contextPreset: scenario.slug,
        customContext: scenario.mode,
        targetAccent: props.targetAccent,
        latestCefr: props.user.cefrLevel,
        ...toSavedRoleplay(next, props.user.cefrLevel, done),
      });
      threadIdRef.current = thread.id;
      if (mountedRef.current) setThreadId(thread.id);
      props.onSaved();
    } catch {
      // The chat goes on; the next turn saves the whole conversation again
    }
  };

  const runTurn = async (
    ask: () => Promise<{
      heard: string;
      responseRaw: string;
      goalsDone?: string[];
      quota: DailyQuota;
      userProgress?: UserProgressSnapshot | null;
    }>,
    typed?: string,
  ): Promise<boolean> => {
    const before = turns;
    setSending(true);
    setErrorMsg(null);
    setShowHints(false);
    setJustDone([]);
    if (typed) setTurns([...before, { role: 'user', text: typed }]);
    try {
      const res = await ask();
      const answer = parseRoleplayAnswer(res.responseRaw);
      const next: RoleplayTurn[] = [...before, { role: 'user', text: res.heard }, answer];
      const done = res.goalsDone ?? goalsDone;
      if (mountedRef.current) {
        const reached = done.filter((id) => !goalsDone.includes(id));
        setTurns(next);
        setGoalsDone(done);
        setJustDone(reached);
        props.onQuotaUpdated(res.quota);
        if (res.userProgress) props.onProgressUpdated(res.userProgress);
        triggerHaptic('success');
        if (reached.length > 0 && done.length === scenario.goals.length) {
          celebrate(document.querySelector('.stage, .composer'));
        }
        void partner.say(answer.text.slice(0, 480));
      }
      // Awaited so that the next turn is added to the same saved conversation
      await save(next, done);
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
    uiLang,
  };
  const soFar = () => ({ ...common, history: toDialogueHistory(turns), goalsDone });

  const sendText = (text: string) =>
    runTurn(async () => {
      const res = await sendRoleplayTurn({
        ...soFar(),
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
        }, newClipUpload(props.token));
        setRecording(true);
      } catch {
        setErrorMsg(micText(t));
      }
      return;
    }
    const session = micRef.current;
    micRef.current = null;
    setRecording(false);
    if (!session) return;
    const { durationSec, ...clip } = await session.stop();
    void runTurn(async () => {
      const res = await sendRoleplayVoiceTurn({
        ...soFar(),
        clip,
        activeSpeechSec: durationSec,
      });
      return { ...res, heard: res.transcript };
    });
  };

  const startOver = () => {
    stopActiveAudioPlayback();
    threadIdRef.current = null;
    setThreadId(null);
    setShowSummary(false);
    setHeard([]);
    setRating(null);
    setGoalsDone([]);
    setJustDone([]);
    setErrorMsg(null);
    setTurns(openingOf(scenario));
    void partner.say(scenario.opening);
  };

  const last = turns.at(-1);
  const hints = last?.hints;
  const said = turns.filter((turn) => turn.role === 'user').map((turn) => turn.text);
  const { goals } = scenario;
  const nextGoal = goals.find((goal) => !goalsDone.includes(goal.id));
  const isComplete = goals.length > 0 && !nextGoal;
  const idle = !sending && !recording;

  const isExam = scenario.mode === 'IELTS' || scenario.mode === 'DTM_CEFR';
  const call = () => {
    if (!canCall) props.onOpenWaitlist();
    else if (liveSecLeft === 0) setErrorMsg(t.liveLimit);
    else setCalling(true);
  };
  /** What was said on the phone becomes the talk of this scene; how it sounded follows later. */
  const lookBack = (end: LiveCallEnd | null) => {
    setCalling(false);
    props.onSaved();
    if (!end?.threadId) return;
    const { threadId: id, turnsCount } = end;
    setHeard([]);
    setRating(end.isRating ? 'coming' : null);
    void fetchChatThreadDetail(props.token, id).then(
      (detail) => {
        threadIdRef.current = id;
        setThreadId(id);
        setTurns(detail.historyJson);
        setGoalsDone(savedGoals(detail.turnsJson, scenario));
        setJustDone([]);
        if (turnsCount > 1) setShowSummary(true);
      },
      () => undefined,
    );
    if (!end.isRating) {
      props.onCallCounted();
      return;
    }
    void fetchChatThreadDetail(props.token, id, true)
      .then(
        ({ turnsJson }) => {
          setHeard(turnsJson);
          setRating(averageClarity(turnsJson) === null ? 'failed' : null);
        },
        () => setRating('failed'),
      )
      .then(props.onCallCounted);
  };
  if (calling) {
    return (
      <Suspense fallback={<div className="call" />}>
        <LiveCallView
          token={props.token}
          t={t}
          targetAccent={props.targetAccent}
          isPro={props.user.isPro}
          who={scenario.titleJson[uiLang]}
          scenarioSlug={scenario.slug}
          onQuotaUpdated={props.onQuotaUpdated}
          onOpenWaitlist={props.onOpenWaitlist}
          onLeave={lookBack}
        />
      </Suspense>
    );
  }

  return (
    <section className="talk" aria-label={scenario.titleJson[uiLang]}>
      <header className="talk-head with-back">
        <button type="button" className="icon-btn" aria-label={t.back} onClick={props.onBack}>
          <Icon name="back" />
        </button>
        <h1 className="talk-topic" style={{ letterSpacing: 0 }}>
          <span>{scenario.titleJson[uiLang]}</span>
        </h1>
        {!isExam && (
          <button
            type="button"
            className="icon-btn brand"
            aria-label={t.liveTitle}
            title={t.liveTitle}
            disabled={!idle}
            onClick={call}
          >
            <Icon name="phone" />
          </button>
        )}
        {goals.length > 0 && (
          <span
            className="stitches"
            role="img"
            aria-label={t.goalsReached(goalsDone.length, goals.length)}
          >
            {goals.map((goal, i) => (
              <i key={goal.id} className={i < goalsDone.length ? 'on' : undefined} />
            ))}
          </span>
        )}
        {threadId && said.length > 1 ? (
          <button
            type="button"
            className="btn plain small"
            disabled={!idle}
            onClick={() => setShowSummary(true)}
          >
            {t.talkFinish}
          </button>
        ) : (
          <span className="scene-level" style={{ padding: '0 12px 0 8px' }}>
            {scenario.cefrTarget}
          </span>
        )}
      </header>

      <div className="feed" ref={feedRef}>
        {!loading && (
          <div className={turns.length > 1 ? 'feed-inner has-turns' : 'feed-inner'}>
            <SceneCard
              scenario={scenario}
              uiLang={uiLang}
              token={props.token}
              t={t}
              say={reader}
              goalsDone={goalsDone}
              said={said}
              onDelete={props.onDelete}
            />
            {turns.map((turn, idx) =>
              turn.role === 'user' ? (
                <div
                  key={idx}
                  className={turn === last ? 'learner fresh' : 'learner'}
                  style={{ paddingBottom: 11 }}
                >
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
                  <ListenButton text={turn.text.slice(0, 480)} say={partner} t={t} />
                </div>
              ),
            )}
            {justDone.length > 0 && (
              <p className="note good" role="status">
                <Icon name="check" />
                {goals
                  .filter((goal) => justDone.includes(goal.id))
                  .map((goal) => goal.text[uiLang])
                  .join('. ')}
              </p>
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
        busy={!idle}
        action={
          hints &&
          idle && (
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
        {showHints && hints ? (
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
                      <ListenButton text={text} say={reader} t={t} />
                    </div>
                  ),
              )}
            </div>
          </div>
        ) : isComplete ? (
          <div className="dock-strip goal-strip">
            <div>
              <p>{t.goalsAll}</p>
            </div>
            {threadId && said.length > 1 && (
              <button
                type="button"
                className="btn primary small"
                disabled={!idle}
                onClick={() => setShowSummary(true)}
              >
                {t.summaryOpen}
              </button>
            )}
          </div>
        ) : (
          nextGoal &&
          said.length > 0 && (
            <div className="dock-strip goal-strip">
              <div>
                <small>{t.goalNext}</small>
                <p>{nextGoal.text[uiLang]}</p>
              </div>
            </div>
          )
        )}
      </VoiceDock>

      {showSummary && threadId && (
        <TalkSummarySheet
          token={props.token}
          t={t}
          say={reader}
          threadId={threadId}
          turnsCount={said.length}
          turns={heard}
          rating={rating}
          goals={goals.map((goal) => ({
            text: goal.text[uiLang],
            isDone: goalsDone.includes(goal.id),
          }))}
          againLabel={t.sceneAgain}
          onPractise={props.onPractiseSound}
          onKept={() => undefined}
          onNewTalk={startOver}
          onClose={() => setShowSummary(false)}
        />
      )}
    </section>
  );
}

/** What it is about, what to get done, and phrases that will help. */
function SceneCard(props: {
  scenario: ScenarioItem;
  uiLang: UiLang;
  token: string;
  t: TranslationPack;
  say: Say;
  goalsDone: string[];
  said: string[];
  onDelete?: () => void;
}) {
  const { scenario, uiLang, t } = props;
  const [asking, setAsking] = useState(false);
  return (
    <div className="scene-task">
      <div className="scene-window opened">
        <Model subject={{ solid: thingOf(scenario) }} />
      </div>
      <p>{scenario.descriptionJson[uiLang]}</p>
      {scenario.goals.length > 0 ? (
        <>
          <h3>{t.sceneGoals}</h3>
          <ul className="goals">
            {scenario.goals.map((goal) => {
              const isDone = props.goalsDone.includes(goal.id);
              return (
                <li key={goal.id} className={isDone ? 'done' : undefined}>
                  <i>{isDone && <Icon name="check" size={15} />}</i>
                  <span>
                    {goal.text[uiLang]}
                    {isDone && <span className="visually-hidden"> ({t.goalDone})</span>}
                  </span>
                </li>
              );
            })}
          </ul>
        </>
      ) : (
        <>
          <h3>{t.sceneTask}</h3>
          <p className="read" lang="en" style={{ fontSize: 17 }}>
            {scenario.missionTasks}
          </p>
        </>
      )}
      {scenario.phrases.length > 0 && (
        <details className="scene-phrases">
          <summary>
            {t.scenePhrases}
            <Icon name="down" size={18} />
          </summary>
          {scenario.phrases.map((phrase) => {
            const isUsed = isPhraseUsed(phrase.english, props.said);
            return (
              <div key={phrase.english} className={isUsed ? 'phrase used' : 'phrase'}>
                <div style={{ paddingTop: 0 }}>
                  <p className="read" lang="en">
                    {phrase.english}
                    {isUsed && <Icon name="check" size={17} />}
                  </p>
                  <p className="small muted">{phrase.meaning[uiLang]}</p>
                </div>
                <ListenButton text={phrase.english} say={props.say} t={t} />
                <KeepPhrase
                  token={props.token}
                  t={t}
                  text={phrase.english}
                  meaning={phrase.meaning[uiLang]}
                  onKept={() => undefined}
                />
              </div>
            );
          })}
        </details>
      )}
      {props.onDelete && (
        <button
          type="button"
          className={asking ? 'btn danger small' : 'btn plain small'}
          onClick={() => (asking ? props.onDelete?.() : setAsking(true))}
          onBlur={() => setAsking(false)}
        >
          <Icon name="trash" size={18} />
          {asking ? t.sceneDeleteSure : t.sceneDelete}
        </button>
      )}
    </div>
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

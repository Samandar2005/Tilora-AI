import { Suspense, useEffect, useRef, useState } from 'react';
import '../mate.css';
import { TRANSLATIONS, type TranslationPack } from '../i18n/translations.ts';
import {
  ApiError,
  askHowToSay,
  deleteMateThread,
  fetchMate,
  fetchMateThread,
  forgetMateFact,
  newClipUpload,
  openMate,
  sendMateTurn,
  triggerHaptic,
} from '../lib/apiClient.ts';
import { startHandsFreeVadCapture, type HandsFreeVadController } from '../lib/audioRecorder.ts';
import { clock } from '../lib/exam.ts';
import { isEndless } from '../lib/liveCall.ts';
import type { SpokenClip } from '../lib/clipUpload.ts';
import { errorText, micText } from '../lib/errorText.ts';
import { split } from '../lib/split.tsx';
import { keepVoiceAwake, playUzbek, stopActiveAudioPlayback } from '../lib/speechFallback.ts';
import { useFollowEnd } from '../lib/useFollowEnd.ts';
import { useSay } from '../lib/useSay.ts';
import type {
  AccentTarget,
  DailyQuota,
  HowToSay,
  LiveCallEnd,
  MateFact,
  MateHome,
  MateMode,
  MateSetting,
  MateTone,
  UiLang,
} from '../types.ts';
import { KeepPhrase } from './Correction.tsx';
import { Icon } from './Icon.tsx';
import { FactsSheet, HistorySheet, RecapSheet } from './MateSheets.tsx';
import { Model } from './Model.tsx';
import { useSilkSignal } from './Silk.tsx';
import { Arriving, ListenButton, Segmented } from './ui.tsx';
import { VoiceDock } from './VoiceDock.tsx';

const LiveCallView = split(() => import('./LiveCallView.tsx').then((m) => m.LiveCallView));

type Phase = 'idle' | 'listening' | 'hearing' | 'thinking' | 'playing';

interface Line {
  id: number;
  role: 'user' | 'ai';
  text: string;
  /** How the companion says it. */
  tone?: MateTone;
  /** What the companion remembered from it. */
  learned?: MateFact[];
  /** The same in English, once it was asked for. */
  english?: HowToSay | 'coming';
  fresh?: boolean;
}

/** People think in the middle of a sentence, in their own language too. */
const PAUSE_MS = 1300;
const TOPICS_SHOWN = 5;

let lineCount = 0;
const newLine = (role: Line['role'], text: string, more: Partial<Line> = {}): Line => ({
  id: (lineCount += 1),
  role,
  text,
  ...more,
});

/** Talks in Uzbek with a companion who remembers: about anything, about a question, or as a debate. */
export function MateView(props: {
  token: string;
  uiLang: UiLang;
  targetAccent: AccentTarget;
  isPro: boolean;
  quota: DailyQuota | null;
  /** Who was chosen in Telegram already. */
  startPerson: string | null;
  onOpenWaitlist: () => void;
  onBack: () => void;
  onQuotaUpdated: (quota: DailyQuota) => void;
  /** Goes on about the same thing with an English partner. */
  onEnglish: (topic: string) => void;
}) {
  const { token, uiLang } = props;
  const t = TRANSLATIONS[uiLang];
  const [home, setHome] = useState<MateHome | null>(null);
  const [setting, setSetting] = useState<MateSetting>({
    person: 'zilola',
    mode: 'free',
    side: 'for',
    topic: '',
  });
  const [isPrivate, setIsPrivate] = useState(false);
  /** `null` before a talk; empty while it is being opened. */
  const [lines, setLines] = useState<Line[] | null>(null);
  const [ideas, setIdeas] = useState<string[]>([]);
  const [facts, setFacts] = useState<MateFact[]>([]);
  const [phase, setPhase] = useState<Phase>('idle');
  const [sheet, setSheet] = useState<'history' | 'facts' | 'recap' | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [calling, setCalling] = useState(false);

  const threadId = useRef('');
  const mic = useRef<HandsFreeVadController | null>(null);
  const busy = useRef(false);
  const mounted = useRef(true);
  /** Counts the talks: what comes back for one that was left is dropped. */
  const talk = useRef(0);
  const signal = useSilkSignal(
    ({ listening: 'live', hearing: 'live', thinking: 'busy', playing: 'play' } as const)[
      phase as 'listening'
    ] ?? 'idle',
  );
  const say = useSay(token, props.targetAccent);
  const feedRef = useFollowEnd(`${lines?.length} ${phase}`, lines !== null);

  const person = home?.people.find((item) => item.id === setting.person);

  const load = async () => {
    try {
      const next = await fetchMate(token, uiLang);
      if (!mounted.current) return;
      setHome(next);
      setFacts(next.facts);
      props.onQuotaUpdated(next.quota);
      return next;
    } catch (err) {
      if (mounted.current) setProblem(errorText(err, t));
    }
  };

  const closeMic = async () => {
    const open = mic.current;
    mic.current = null;
    await open?.stop();
  };

  useEffect(() => {
    mounted.current = true;
    void load().then((next) => {
      const wanted = next?.people.find(({ id }) => id === props.startPerson);
      if (next) setSetting((now) => ({ ...now, person: wanted?.id ?? next.person }));
    });
    void LiveCallView.preload().catch(() => undefined);
    const letVoiceSleep = keepVoiceAwake();
    return () => {
      mounted.current = false;
      stopActiveAudioPlayback();
      letVoiceSleep();
      void closeMic();
    };
  }, []);

  /** After thinking or speaking: back to an open microphone, or to rest. */
  const settle = () => {
    busy.current = false;
    if (!mounted.current) return;
    mic.current?.resume();
    setPhase(mic.current ? 'listening' : 'idle');
  };

  const speak = async (text: string, tone?: MateTone) => {
    mic.current?.pause();
    setPhase('playing');
    await playUzbek({ token, text, uiLang, person: setting.person, tone });
  };

  const readAgain = async ({ text, tone }: Line) => {
    if (busy.current) return;
    busy.current = true;
    await speak(text, tone);
    settle();
  };

  const begin = async () => {
    if (busy.current) return;
    busy.current = true;
    const mine = (talk.current += 1);
    stopActiveAudioPlayback();
    threadId.current = '';
    setProblem(null);
    setIdeas([]);
    setLines([]);
    setPhase('thinking');
    triggerHaptic('light');
    try {
      const answer = await openMate(token, { ...setting, isPrivate, uiLang });
      if (!mounted.current || mine !== talk.current) return;
      threadId.current = answer.threadId;
      setLines([newLine('ai', answer.reply, { tone: answer.tone, fresh: true })]);
      setIdeas(answer.ideas);
      props.onQuotaUpdated(answer.quota);
      await speak(answer.reply, answer.tone);
    } catch (err) {
      if (!mounted.current || mine !== talk.current) return;
      setProblem(errorText(err, t));
      setLines(null);
    }
    if (mine === talk.current) settle();
  };

  /** Resolves to false when the words were not delivered. */
  const send = async (words: { clip?: SpokenClip; text?: string }): Promise<boolean> => {
    if (busy.current || !lines) return false;
    busy.current = true;
    const mine = talk.current;
    mic.current?.pause();
    setProblem(null);
    setPhase('thinking');
    const typed = words.text ? newLine('user', words.text, { fresh: true }) : null;
    if (typed) setLines((prev) => [...(prev ?? []), typed]);
    try {
      const answer = await sendMateTurn(token, {
        ...setting,
        ...words,
        threadId: threadId.current,
        isPrivate,
        uiLang,
        history: lines.map(({ role, text }) => ({ role, text })),
      });
      if (!mounted.current || mine !== talk.current) return true;
      threadId.current = answer.threadId;
      const { learned } = answer;
      setLines((prev) => [
        ...(prev ?? []).filter((line) => line.id !== typed?.id),
        newLine('user', answer.heard, { learned, fresh: !typed }),
        newLine('ai', answer.reply, { tone: answer.tone, fresh: true }),
      ]);
      setFacts((prev) => [...learned, ...prev]);
      setIdeas(answer.ideas);
      props.onQuotaUpdated(answer.quota);
      triggerHaptic('light');
      // Whoever writes may be where nobody should hear it
      if (words.clip) await speak(answer.reply, answer.tone);
      if (mine === talk.current) settle();
      return true;
    } catch (err) {
      if (!mounted.current || mine !== talk.current) return true;
      if (typed) setLines((prev) => (prev ?? []).filter((line) => line.id !== typed.id));
      setProblem(errorText(err, t));
      // Out of lines for today, or nobody hears Uzbek just now: an open microphone would only repeat it
      if (err instanceof ApiError && (err.status === 429 || err.code === 'WRITE_INSTEAD')) {
        await closeMic();
      }
      settle();
      return false;
    }
  };
  const sendRef = useRef(send);
  sendRef.current = send;

  const toggleMic = async () => {
    if (mic.current) {
      await closeMic();
      setPhase('idle');
      return;
    }
    try {
      stopActiveAudioPlayback();
      setProblem(null);
      triggerHaptic('light');
      mic.current = await startHandsFreeVadCapture({
        onLevel: (level) => {
          signal.level = level;
        },
        onSpeechStateChange: (speaking) => {
          if (!busy.current && mic.current) setPhase(speaking ? 'hearing' : 'listening');
        },
        onUtteranceReady: (clip) => void sendRef.current({ clip }),
        pauseMs: PAUSE_MS,
        newUpload: () => newClipUpload(token, true),
      });
      if (!mounted.current) return void closeMic();
      setPhase('listening');
    } catch {
      setProblem(micText(t));
      setPhase('idle');
    }
  };

  /** Leaves the talk; what was said is kept, unless it was private. */
  const leave = () => {
    talk.current += 1;
    busy.current = false;
    stopActiveAudioPlayback();
    void closeMic();
    setPhase('idle');
    setLines(null);
    setProblem(null);
    setSheet(null);
    void load();
  };

  /** On the phone: from the first page, or in the middle of a talk. */
  const call = async () => {
    if (!props.isPro && !props.quota?.liveSecRemaining) return props.onOpenWaitlist();
    if (props.quota?.liveSecRemaining === 0) return setProblem(t.liveLimit);
    talk.current += 1;
    busy.current = false;
    stopActiveAudioPlayback();
    await closeMic();
    setPhase('idle');
    setProblem(null);
    setCalling(true);
  };

  /** What was said on the phone is written down now, and can be gone on with. */
  const hungUp = async (end: LiveCallEnd | null) => {
    setCalling(false);
    if (!end?.threadId) return lines === null ? void load() : undefined;
    await goOn(end.threadId);
    const learned = end.learned ?? [];
    if (learned.length === 0 || !mounted.current) return;
    setFacts((prev) => [...learned, ...prev]);
    setLines((prev) => {
      const last = prev?.filter((line) => line.role === 'user').at(-1)?.id;
      return prev?.map((line) => (line.id === last ? { ...line, learned } : line)) ?? null;
    });
  };

  const goOn = async (id: string) => {
    setSheet(null);
    setProblem(null);
    try {
      const { thread } = await fetchMateThread(token, id);
      if (!mounted.current) return;
      talk.current += 1;
      threadId.current = thread.id;
      setIsPrivate(false);
      setSetting({
        person: thread.person,
        mode: thread.mode,
        side: thread.side,
        topic: thread.topic,
      });
      setLines(thread.lines.map((line) => newLine(line.role, line.text)));
      setIdeas([]);
    } catch (err) {
      if (mounted.current) setProblem(errorText(err, t));
    }
  };

  const forget = async (id: string) => {
    const { facts: left } = await forgetMateFact(token, id);
    if (!mounted.current) return;
    setFacts(left);
    setLines(
      (prev) =>
        prev?.map((line) =>
          line.learned
            ? {
                ...line,
                learned: line.learned.filter((fact) => left.some((it) => it.id === fact.id)),
              }
            : line,
        ) ?? null,
    );
  };

  const inEnglish = async (line: Line) => {
    const put = (english: Line['english']) =>
      setLines((prev) => prev?.map((it) => (it.id === line.id ? { ...it, english } : it)) ?? null);
    put('coming');
    try {
      const { targetAccent } = props;
      put(await askHowToSay({ token, text: line.text.slice(0, 400), targetAccent, uiLang }));
    } catch (err) {
      put(undefined);
      if (mounted.current) setProblem(errorText(err, t));
    }
  };

  const liveLeft = props.quota?.liveSecRemaining ?? 0;
  const said = lines?.filter((line) => line.role === 'user').length ?? 0;
  const isResting = phase === 'idle' || phase === 'listening';
  const { mode, topic } = setting;
  const heading = mode === 'debate' && lines ? `${t.mateDebate}: ${topic}` : topic || t.mateFree;

  if (calling && person) {
    return (
      <Suspense fallback={<div className="call" />}>
        <LiveCallView
          token={token}
          t={t}
          targetAccent={props.targetAccent}
          isPro={props.isPro}
          who={[person.name, topic].filter(Boolean).join(' · ')}
          mate={{
            ...setting,
            topic: topic.trim(),
            threadId: lines ? threadId.current : '',
            uiLang,
            isPrivate,
            isOpen: true,
          }}
          onQuotaUpdated={props.onQuotaUpdated}
          onOpenWaitlist={props.onOpenWaitlist}
          onLeave={(end) => void hungUp(end)}
        />
      </Suspense>
    );
  }

  return (
    <section className="talk mate" aria-label={t.mateTitle}>
      <header className="talk-head with-back">
        <button
          type="button"
          className="icon-btn"
          aria-label={t.back}
          onClick={lines ? leave : props.onBack}
        >
          <Icon name="back" />
        </button>
        {lines && person ? (
          <h1 className="talk-topic" style={{ letterSpacing: 0 }}>
            <span className="talk-who">
              <Model subject={{ solid: person.thing }} />
            </span>
            <span className="talk-name">
              <strong>{person.name}</strong>
              <span>{heading}</span>
            </span>
          </h1>
        ) : (
          <h1 className="talk-topic">{t.mateTitle}</h1>
        )}
        {lines && !isPrivate && (
          <button
            type="button"
            className="icon-btn brand"
            aria-label={t.mateCall}
            title={t.mateCall}
            disabled={!isResting}
            onClick={() => void call()}
          >
            <Icon name="phone" />
          </button>
        )}
        {lines ? (
          said > 1 &&
          threadId.current && (
            <button
              type="button"
              className="btn plain small"
              disabled={!isResting}
              onClick={() => {
                void closeMic().then(() => setPhase('idle'));
                setSheet('recap');
              }}
            >
              {t.talkFinish}
            </button>
          )
        ) : (
          <button
            type="button"
            className="icon-btn"
            aria-label={t.mateHistory}
            title={t.mateHistory}
            onClick={() => setSheet('history')}
          >
            <Icon name="history" />
          </button>
        )}
        <button
          type="button"
          className="icon-btn"
          aria-label={t.mateFacts}
          title={t.mateFacts}
          onClick={() => setSheet('facts')}
        >
          <Icon name="bookmark" />
        </button>
      </header>

      <div className="feed" ref={feedRef}>
        {!lines ? (
          home && (
            <MateStart
              t={t}
              home={home}
              setting={setting}
              onSetting={(next) => setSetting((now) => ({ ...now, ...next }))}
              isPrivate={isPrivate}
              onPrivate={setIsPrivate}
              onGoOn={(id) => void goOn(id)}
            />
          )
        ) : (
          <div className="feed-inner has-turns">
            {isPrivate && (
              <p className="mate-private small muted">
                <Icon name="lock" size={16} />
                {t.matePrivateOn}
              </p>
            )}
            {lines.map((line, i) =>
              line.role === 'ai' ? (
                <div key={line.id} className={i === lines.length - 1 ? 'partner' : 'partner past'}>
                  <p className="read">{line.fresh ? <Arriving text={line.text} /> : line.text}</p>
                  <button
                    type="button"
                    className="icon-btn brand"
                    aria-label={`${t.listen}: ${line.text}`}
                    disabled={!isResting}
                    onClick={() => void readAgain(line)}
                  >
                    <Icon name="play" />
                  </button>
                </div>
              ) : (
                <div key={line.id} className={line.fresh ? 'learner fresh' : 'learner'}>
                  <p className="read">{line.text}</p>
                  {typeof line.english === 'object' && (
                    <div className="learner-fix mate-english">
                      {line.english.phrases.map(({ english }) => (
                        <div key={english} className="phrase">
                          <p className="english" lang="en">
                            {english}
                          </p>
                          <ListenButton text={english} say={say} t={t} />
                          <KeepPhrase
                            token={token}
                            t={t}
                            text={english}
                            meaning={line.text.slice(0, 200)}
                            onKept={() => undefined}
                          />
                        </div>
                      ))}
                      {line.english.note && <p className="small muted">{line.english.note}</p>}
                    </div>
                  )}
                  {!line.english && (
                    <div className="learner-foot">
                      <button
                        type="button"
                        aria-label={`${t.mateEnglishAsk} ${line.text}`}
                        title={t.mateEnglishAsk}
                        onClick={() => void inEnglish(line)}
                      >
                        {t.mateEnglish}
                      </button>
                    </div>
                  )}
                  {line.english === 'coming' && (
                    <div className="learner-foot">
                      <span className="spinner" />
                    </div>
                  )}
                  {line.learned?.map((fact) => (
                    <div key={fact.id} className="mate-learned" role="status">
                      <span>
                        <b>{t.mateLearned}:</b> {fact.text}
                      </span>
                      <button
                        type="button"
                        aria-label={`${t.mateForget}: ${fact.text}`}
                        onClick={() => void forget(fact.id).catch(() => setProblem(t.error))}
                      >
                        {t.mateForget}
                      </button>
                    </div>
                  ))}
                </div>
              ),
            )}
            {phase === 'thinking' && (
              <p className="pending-line" role="status">
                <span className="spinner" />
                {t.dockThinking}
              </p>
            )}
          </div>
        )}
        {!home && !problem && (
          <div className="skeleton" role="status" aria-label={t.loading} style={{ height: 320 }} />
        )}
        {problem && (
          <p className="note bad" role="alert" style={{ marginTop: 16 }}>
            {problem}
          </p>
        )}
      </div>

      {lines ? (
        <VoiceDock
          t={t}
          signal={signal}
          status={
            {
              idle: t.mateIdle,
              listening: t.dockListening,
              hearing: t.dockHearing,
              thinking: t.dockThinking,
              playing: t.mateSpeaking(person?.name ?? ''),
            }[phase]
          }
          mic={
            phase === 'thinking'
              ? { icon: 'wait', label: t.dockThinking, onPress: () => undefined }
              : phase === 'playing'
                ? { icon: 'skip', label: t.micSkip, onPress: stopActiveAudioPlayback }
                : phase === 'idle'
                  ? { icon: 'mic', label: t.micStart, onPress: () => void toggleMic() }
                  : { icon: 'stop', label: t.micStop, onPress: () => void toggleMic() }
          }
          busy={!isResting}
          placeholder={t.mateType}
          action={
            phase === 'hearing' && (
              <button
                type="button"
                className="btn plain small"
                onClick={() => mic.current?.flushNow()}
              >
                {t.send}
              </button>
            )
          }
          onSendText={(text) => send({ text })}
        >
          {ideas.length > 0 && (isResting || phase === 'hearing') && (
            <div className="topics mate-ideas">
              {ideas.map((idea) => (
                <button key={idea} type="button" onClick={() => void send({ text: idea })}>
                  {idea}
                </button>
              ))}
            </div>
          )}
        </VoiceDock>
      ) : (
        <div className="dock">
          <div className="dock-inner">
            <button
              type="button"
              className="btn primary dock-begin"
              disabled={!home || (mode !== 'free' && !topic.trim())}
              onClick={() => void call()}
            >
              <Icon name="phone" />
              {t.mateCall}
              {liveLeft > 0 && !isEndless(liveLeft) && (
                <small className="num">{clock(liveLeft)}</small>
              )}
            </button>
            <button
              type="button"
              className="btn dock-begin"
              disabled={!home || (mode !== 'free' && !topic.trim())}
              onClick={() => void begin()}
            >
              <Icon name="talk" />
              {t.mateWrite}
            </button>
          </div>
        </div>
      )}

      {sheet === 'history' && (
        <HistorySheet
          t={t}
          uiLang={uiLang}
          threads={home?.threads ?? []}
          onOpen={(id) => void goOn(id)}
          onDelete={async (id) => {
            await deleteMateThread(token, id);
            setHome(
              (prev) => prev && { ...prev, threads: prev.threads.filter((it) => it.id !== id) },
            );
          }}
          onClose={() => setSheet(null)}
        />
      )}
      {sheet === 'facts' && (
        <FactsSheet
          t={t}
          uiLang={uiLang}
          facts={facts}
          onForget={forget}
          onClose={() => setSheet(null)}
        />
      )}
      {sheet === 'recap' && (
        <RecapSheet
          token={token}
          t={t}
          uiLang={uiLang}
          threadId={threadId.current}
          onEnglish={() =>
            props.onEnglish(
              topic || lines?.find((line) => line.role === 'user')?.text.slice(0, 160) || '',
            )
          }
          onNew={leave}
          onClose={() => setSheet(null)}
        />
      )}
    </section>
  );
}

/** Before a talk: with whom, of what kind and about what. */
function MateStart(props: {
  t: TranslationPack;
  home: MateHome;
  setting: MateSetting;
  onSetting: (next: Partial<MateSetting>) => void;
  isPrivate: boolean;
  onPrivate: (isPrivate: boolean) => void;
  onGoOn: (threadId: string) => void;
}) {
  const { t, home, setting, onSetting } = props;
  const { mode, topic } = setting;
  const [showsAll, setShowsAll] = useState(false);
  const chosenPerson = home.people.find(({ id }) => id === setting.person);
  const age = chosenPerson?.isYoung ? 'young' : 'elder';
  const [shownAge, setShownAge] = useState<'young' | 'elder'>(age);
  // Whoever is chosen from elsewhere is among those one sees
  useEffect(() => setShownAge(age), [setting.person, age]);
  const all =
    mode === 'debate'
      ? home.debates
      : [home.question, ...home.opinions.filter((item) => item !== home.question)];
  const people = home.people.filter((it) => Boolean(it.isYoung) === (shownAge === 'young'));
  const isOwn = topic !== '' && !all.includes(topic);
  const shown = showsAll ? all : all.slice(0, TOPICS_SHOWN);
  const chosen = !shown.includes(topic) && all.includes(topic) ? [topic, ...shown] : shown;
  const last = home.threads[0];

  return (
    <div className="feed-inner">
      <section>
        <h2 className="start-about">{t.partnerPickTitle}</h2>
        <div className="mate-age">
          <Segmented<'young' | 'elder'>
            label={t.partnerPickTitle}
            value={shownAge}
            options={[
              { value: 'young', label: t.mateYoung },
              { value: 'elder', label: t.mateElders },
            ]}
            onChange={setShownAge}
          />
        </div>
        <div className="mate-people">
          {people.map(({ id, name, thing }) => (
            <button
              key={id}
              type="button"
              aria-pressed={id === setting.person}
              onClick={() => onSetting({ person: id })}
            >
              <span>
                <Model subject={{ solid: thing }} />
              </span>
              <strong>{name}</strong>
            </button>
          ))}
        </div>
        <p className="mate-about" aria-live="polite">
          {chosenPerson && `${chosenPerson.name}: ${chosenPerson.about}`}
        </p>
      </section>

      <section className="stack" style={{ gap: 14 }}>
        <Segmented<MateMode>
          label={t.mateKind}
          value={mode}
          options={[
            { value: 'free', label: t.mateFree },
            { value: 'opinion', label: t.mateOpinion },
            { value: 'debate', label: t.mateDebate },
          ]}
          onChange={(next) => {
            setShowsAll(false);
            onSetting({ mode: next, topic: next === 'opinion' ? home.question : '' });
          }}
        />
        {mode !== 'free' && (
          <div className="topics" style={{ marginTop: 0 }} role="group" aria-label={t.mateTopics}>
            {chosen.map((item) => (
              <button
                key={item}
                type="button"
                aria-pressed={item === topic}
                onClick={() => onSetting({ topic: item })}
              >
                {item === home.question && mode === 'opinion' && <small>{t.mateQuestion}</small>}
                {item}
              </button>
            ))}
            {!showsAll && (
              <button type="button" className="more" onClick={() => setShowsAll(true)}>
                {t.mateMore}
              </button>
            )}
          </div>
        )}
        <input
          type="text"
          className="text-input"
          maxLength={200}
          value={mode === 'free' || isOwn ? topic : ''}
          placeholder={mode === 'free' ? t.mateOwnFree : t.mateOwn}
          aria-label={mode === 'free' ? t.mateOwnFree : t.mateOwn}
          onChange={(e) => onSetting({ topic: e.target.value })}
        />
        {mode === 'debate' && (
          <div>
            <h3>{t.mateSide}</h3>
            <Segmented
              label={t.mateSide}
              value={setting.side}
              options={[
                { value: 'for', label: t.mateFor },
                { value: 'against', label: t.mateAgainst },
              ]}
              onChange={(side) => onSetting({ side })}
            />
          </div>
        )}
        <p className="small muted">{t.mateOpen}</p>
        <label className="mate-check">
          <input
            type="checkbox"
            checked={props.isPrivate}
            onChange={(e) => props.onPrivate(e.target.checked)}
          />
          <span>
            <b>{t.matePrivate}</b>
            <small>{t.matePrivateSub}</small>
          </span>
        </label>
      </section>

      {last && (
        <div className="rows">
          <button type="button" className="row" onClick={() => props.onGoOn(last.id)}>
            <span className="plan-thing">
              <Model
                subject={{
                  solid:
                    home.people.find((person) => person.id === last.person)?.thing ?? 'bubbles',
                }}
              />
            </span>
            <span className="row-main">
              <strong>{t.talkGoOn}</strong>
              <span>{last.lastLine}</span>
            </span>
            <Icon name="right" size={20} />
          </button>
        </div>
      )}
    </div>
  );
}

import { useEffect, useRef, useState } from 'react';
import '../call.css';
import type { TranslationPack } from '../i18n/translations.ts';
import { micText } from '../lib/errorText.ts';
import { triggerHaptic } from '../lib/apiClient.ts';
import { clock } from '../lib/exam.ts';
import { LiveCall, type MateCall } from '../lib/liveCall.ts';
import { stopActiveAudioPlayback } from '../lib/speechFallback.ts';
import type { AccentTarget, DailyQuota, LiveCallEnd } from '../types.ts';
import { Icon } from './Icon.tsx';
import { Silk, useSilkSignal } from './Silk.tsx';

interface Line {
  who: 'user' | 'ai';
  text: string;
}
/** Enough to look back at the last question. */
const LINES_SHOWN = 4;

/** Adds a piece to the line of whoever is speaking, or begins a new one. */
export function addSpoken(lines: Line[], who: Line['who'], text: string, isNew = false): Line[] {
  const last = lines.at(-1);
  if (last?.who === who && !isNew) {
    return [...lines.slice(0, -1), { who, text: last.text + text }];
  }
  return [...lines, { who, text: text.trimStart() }].slice(-LINES_SHOWN);
}

/** A call that fills the screen: the silk moves with both voices, the words are written below. */
export function LiveCallView(props: {
  token: string;
  t: TranslationPack;
  targetAccent: AccentTarget;
  isPro: boolean;
  /** Who is on the other end. */
  who: string;
  /** A topic, or the scene to play. */
  context?: string;
  scenarioSlug?: string;
  partner?: string;
  mate?: MateCall;
  onQuotaUpdated: (q: DailyQuota) => void;
  onOpenWaitlist: () => void;
  /** Goes back; with the finished talk when there is one to look at. */
  onLeave: (end: LiveCallEnd | null) => void;
}) {
  const { t } = props;
  const [state, setState] = useState<'ringing' | 'talking' | 'ending' | 'over' | 'noMic'>(
    'ringing',
  );
  const [left, setLeft] = useState<number | null>(null);
  /** Seconds of the call so far, shown when there is no limit to count down to. */
  const [talked, setTalked] = useState(0);
  const hasBegun = useRef(false);
  const [isUp, setIsUp] = useState(true);
  const [lines, setLines] = useState<Line[]>([]);
  const [muted, setMuted] = useState(false);
  const [partnerSpeaks, setPartnerSpeaks] = useState(false);
  const [end, setEnd] = useState<LiveCallEnd | null>(null);
  const signal = useSilkSignal(
    state === 'over' || state === 'noMic' ? 'idle' : state === 'talking' && isUp ? 'live' : 'busy',
  );
  const callRef = useRef<LiveCall | null>(null);
  const logRef = useRef<HTMLDivElement | null>(null);
  const boxRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let hasLeft = false;
    let awake: { release: () => Promise<void> } | null = null;
    stopActiveAudioPlayback();
    boxRef.current?.focus();
    LiveCall.start(
      {
        token: props.token,
        targetAccent: props.targetAccent,
        context: props.context,
        scenarioSlug: props.scenarioSlug,
        partner: props.partner,
        mate: props.mate,
      },
      {
        onReady: (secondsLeft) => {
          hasBegun.current = true;
          setState('talking');
          setLeft(secondsLeft);
          triggerHaptic('success');
        },
        onTime: setLeft,
        onSpoken: (who, text, isNew) => setLines((now) => addSpoken(now, who, text, isNew)),
        onLevel: (level, isPartner) => {
          signal.level = level;
          setPartnerSpeaks(isPartner);
        },
        onLine: (up) => {
          setIsUp(up);
          triggerHaptic(up ? 'success' : 'warning');
        },
        onEnd: (result) => {
          setEnd(result);
          setState('over');
          if (result.quota) props.onQuotaUpdated(result.quota);
        },
      },
    ).then(
      (call) => {
        if (hasLeft) call.drop();
        else callRef.current = call;
      },
      () => {
        if (!hasLeft) setState('noMic');
      },
    );
    // The screen of a phone must not switch off in the middle of a talk
    void navigator.wakeLock?.request('screen').then(
      (lock) => {
        if (hasLeft) void lock.release();
        else awake = lock;
      },
      () => undefined,
    );
    return () => {
      hasLeft = true;
      callRef.current?.drop();
      void awake?.release().catch(() => undefined);
    };
  }, []);

  useEffect(() => {
    if (state !== 'talking' || !isUp) return;
    const timer = setInterval(() => {
      setTalked((now) => now + 1);
      setLeft((now) => now && Math.max(0, now - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [state, isUp]);
  useEffect(() => {
    const log = logRef.current;
    if (log) log.scrollTop = log.scrollHeight;
  }, [lines, state]); // at the end there are more buttons and less room

  const hangUp = () => {
    if (state === 'over' || state === 'noMic') return props.onLeave(end);
    if (state === 'ringing') {
      callRef.current?.drop();
      return props.onLeave(null);
    }
    setState('ending');
    callRef.current?.hangUp();
  };
  const toggleMute = () => {
    setMuted(!muted);
    callRef.current?.mute(!muted);
  };

  const ended =
    end &&
    {
      stop: t.liveOver,
      limit: props.isPro ? t.liveLimit : t.liveTryOver,
      silence: t.liveSilence,
      long: t.liveOver,
      elsewhere: t.liveElsewhere,
      unavailable: t.liveUnavailable,
      pro: t.liveOnlyPro,
      lost: !hasBegun.current ? t.connectionError : t.liveLost, // it may never have begun
    }[end.reason];
  const status = {
    ringing: t.liveRinging,
    talking: !isUp
      ? t.liveAway
      : muted
        ? t.liveMuted
        : partnerSpeaks
          ? t.liveInterrupt
          : t.liveSpeak,
    ending: t.summaryLoading,
    over: ended ?? '',
    noMic: micText(t),
  }[state];
  const isDone = state === 'over' || state === 'noMic';
  const isWaiting = state === 'ringing' || state === 'ending' || (state === 'talking' && !isUp);

  return (
    <div
      ref={boxRef}
      className={props.mate ? 'call in-uzbek' : 'call'}
      role="dialog"
      aria-modal="true"
      aria-label={`${t.liveTitle}: ${props.who}`}
      tabIndex={-1}
      onKeyDown={(e) => {
        if (e.key === 'Escape') hangUp();
      }}
    >
      <div className="call-cloth">
        <Silk pose="curtain" signal={signal} />
      </div>
      <header>
        <h1>{props.who}</h1>
        {hasBegun.current && !isDone && (
          <p className="num" aria-label={left === null ? undefined : t.liveLeft(left)}>
            {clock(left ?? talked)}
          </p>
        )}
      </header>
      <div className="call-pearl mic" aria-hidden="true">
        {isWaiting ? (
          <span className="spinner" />
        ) : (
          <Icon
            name={isDone ? 'phoneOff' : partnerSpeaks ? 'playing' : muted ? 'micOff' : 'mic'}
            size={36}
          />
        )}
      </div>
      <div className="call-log" ref={logRef} role="log" lang={props.mate ? 'uz' : 'en'}>
        {lines.map((line, i) => (
          <p key={`${i}:${line.who}`} className={`read ${line.who}`}>
            {line.text}
          </p>
        ))}
      </div>
      <p className="call-status" role="status">
        {status}
      </p>
      <footer>
        {isDone ? (
          <>
            {end?.threadId && (
              <button type="button" className="btn primary" onClick={() => props.onLeave(end)}>
                {end.turnsCount > 1 && !props.mate ? t.summaryOpen : t.goOn}
              </button>
            )}
            {!props.isPro && (end?.reason === 'limit' || end?.reason === 'pro') && (
              <button type="button" className="btn" onClick={props.onOpenWaitlist}>
                {t.proCta}
              </button>
            )}
            <button type="button" className="btn" onClick={() => props.onLeave(null)}>
              {t.close}
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              className="call-btn"
              aria-pressed={muted}
              aria-label={muted ? t.liveUnmute : t.liveMute}
              disabled={state !== 'talking'}
              onClick={toggleMute}
            >
              <Icon name={muted ? 'micOff' : 'mic'} size={26} />
            </button>
            <button
              type="button"
              className="call-btn hang-up"
              aria-label={t.liveHangUp}
              disabled={state === 'ending'}
              onClick={hangUp}
            >
              <Icon name="phoneOff" size={28} />
            </button>
          </>
        )}
      </footer>
    </div>
  );
}

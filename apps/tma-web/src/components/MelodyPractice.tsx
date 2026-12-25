import { useEffect, useMemo, useRef, useState } from 'react';
import '../course.css';
import type { TranslationPack } from '../i18n/translations.ts';
import { micText } from '../lib/errorText.ts';
import { synthesizeSpeechWithMeta, triggerHaptic } from '../lib/apiClient.ts';
import { startMicRecording, type ActiveMicSession } from '../lib/audioRecorder.ts';
import { markedParts, plainText } from '../lib/marked.ts';
import { MELODIES } from '../lib/melodies.ts';
import {
  adviceOn,
  drawTune,
  layOver,
  samplesOf,
  tuneOf,
  type Tune,
  type TuneAdvice,
} from '../lib/pitch.ts';
import { playAudioUrl, playSpeech, stopActiveAudioPlayback } from '../lib/speechFallback.ts';
import type { AccentTarget } from '../types.ts';
import { Icon } from './Icon.tsx';

const BOX = { width: 320, height: 96 };
const LONGEST_MS = 9_000;

const measure = async (clip: Blob): Promise<Tune | null> => {
  const sound = await samplesOf(clip);
  return sound && tuneOf(sound.samples, sound.rate);
};

/**
 * Saying a sentence after a speaker and seeing both tunes as two threads. The tunes are measured on
 * the device; the voice is not sent anywhere.
 */
export function MelodyPractice(props: {
  token: string;
  targetAccent: AccentTarget;
  t: TranslationPack;
  /** The microphone is open, so nothing else may use it. */
  onBusy: (busy: boolean) => void;
}) {
  const { t, token, targetAccent } = props;
  const [index, setIndex] = useState(0);
  const [model, setModel] = useState<Tune | null>(null);
  const [own, setOwn] = useState<Tune | null>(null);
  const [advice, setAdvice] = useState<TuneAdvice | 'silent' | null>(null);
  const [state, setState] = useState<'idle' | 'playing' | 'recording'>('idle');
  const [ownUrl, setOwnUrl] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const micRef = useRef<ActiveMicSession | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const urlRef = useRef<string | null>(null);
  const melody = MELODIES[index % MELODIES.length];
  const text = plainText(melody.text);

  useEffect(
    () => () => {
      clearTimeout(timer.current);
      void micRef.current?.stop();
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    },
    [],
  );
  useEffect(() => props.onBusy(state === 'recording'), [state]);

  /** The speaker's tune; without a clip, as when the browser itself reads aloud, there is none. */
  const measureModel = async (): Promise<Tune | null> => {
    if (model) return model;
    const clip = await synthesizeSpeechWithMeta({ token, text, targetAccent }).catch(() => null);
    const tune = clip && (await measure(clip.blob));
    setModel(tune);
    return tune;
  };
  const listen = async () => {
    if (state === 'playing') return stopActiveAudioPlayback();
    setState('playing');
    void measureModel();
    await playSpeech({ token, text, targetAccent });
    setState('idle');
  };

  const finish = async () => {
    const session = micRef.current;
    if (!session) return;
    micRef.current = null;
    clearTimeout(timer.current);
    const { blob } = await session.stop();
    setState('idle');
    if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    urlRef.current = URL.createObjectURL(blob);
    setOwnUrl(urlRef.current);
    const [mine, theirs] = await Promise.all([measure(blob), measureModel()]);
    setOwn(mine);
    setAdvice(mine ? adviceOn(mine, theirs, melody.end) : 'silent');
    triggerHaptic(mine ? 'success' : 'warning');
  };
  const record = async () => {
    stopActiveAudioPlayback();
    setErrorMsg(null);
    setAdvice(null);
    setOwn(null);
    try {
      micRef.current = await startMicRecording();
      setState('recording');
      timer.current = setTimeout(() => void finish(), LONGEST_MS);
    } catch {
      setErrorMsg(micText(t));
    }
  };
  const change = () => {
    stopActiveAudioPlayback();
    setIndex((i) => i + 1);
    setModel(null);
    setOwn(null);
    setAdvice(null);
    setErrorMsg(null);
  };

  const lines = useMemo(() => {
    const mine = own && (model ? layOver(model, own) : own.tones);
    const all = [...(model?.tones ?? []), ...(mine ?? [])].filter((v): v is number => v !== null);
    if (all.length === 0) return null;
    const room = { ...BOX, low: Math.min(-4, ...all) - 1, high: Math.max(4, ...all) + 1 };
    return {
      model: model && drawTune(model.tones, room),
      own: mine && drawTune(mine, room),
    };
  }, [model, own]);

  const pattern = {
    statement: t.tuneStatement,
    yesNo: t.tuneYesNo,
    open: t.tuneOpen,
    list: t.tuneList,
    contrast: t.tuneContrast,
    polite: t.tunePolite,
  }[melody.kind];
  const told =
    advice &&
    {
      close: t.tuneClose,
      near: t.tuneNear,
      flat: t.tuneFlat,
      endUp: t.tuneEndUp,
      endDown: t.tuneEndDown,
      silent: t.errNoSpeech,
    }[advice];

  return (
    <section className="section melody" aria-labelledby="melody-title">
      <h2 id="melody-title">{t.tuneTitle}</h2>
      <p className="muted small">{pattern}</p>
      <p className="read marked test-sentence" lang="en">
        {markedParts(melody.text).map((part, i) =>
          part.hot ? <mark key={i}>{part.text}</mark> : <span key={i}>{part.text}</span>,
        )}
      </p>
      <figure className="tune">
        <svg
          viewBox={`0 0 ${BOX.width} ${BOX.height}`}
          preserveAspectRatio="none"
          role="img"
          aria-label={told ?? pattern}
        >
          {lines?.model && <path className="tune-model" d={lines.model} />}
          {lines?.own && <path className="tune-own" d={lines.own} />}
        </svg>
        {!lines && <p>{state === 'recording' ? t.testListening : t.tuneEmpty}</p>}
        {lines && (
          <figcaption>
            {lines.model && <span className="tune-key theirs">{t.tuneSpeaker}</span>}
            {lines.own && <span className="tune-key mine">{t.tuneYou}</span>}
          </figcaption>
        )}
      </figure>
      {told && (
        <p className={advice === 'close' ? 'note good' : 'note'} role="status">
          {told}
        </p>
      )}
      {errorMsg && (
        <p className="note bad" role="alert">
          {errorMsg}
        </p>
      )}
      <div className="test-actions">
        <button
          type="button"
          className="btn"
          disabled={state === 'recording'}
          onClick={() => void listen()}
        >
          <Icon name={state === 'playing' ? 'playing' : 'play'} size={18} />
          {t.sample}
        </button>
        <button
          type="button"
          className="btn primary"
          onClick={() => void (state === 'recording' ? finish() : record())}
        >
          <Icon name={state === 'recording' ? 'stop' : 'mic'} />
          {state === 'recording' ? t.testStop : t.tuneRepeat}
        </button>
        {ownUrl && own && state === 'idle' && (
          <button type="button" className="btn" onClick={() => void playAudioUrl(ownUrl)}>
            <Icon name="play" size={18} />
            {t.myVoice}
          </button>
        )}
        {state !== 'recording' && (
          <button type="button" className="btn plain" onClick={change}>
            {t.testAnother}
          </button>
        )}
      </div>
    </section>
  );
}

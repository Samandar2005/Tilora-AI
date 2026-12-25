import { useEffect, useRef, useState } from 'react';
import type { TranslationPack } from '../i18n/translations.ts';
import {
  ApiError,
  lookAtDoor,
  openTelegramDoor,
  triggerHaptic,
  type SessionResponse,
  type TelegramDoorOffer,
} from '../lib/apiClient.ts';
import { errorText } from '../lib/errorText.ts';
import { Icon } from './Icon.tsx';

const LOOK_EVERY_MS = 2_000;

/**
 * Signing in with Telegram, or giving the account its Telegram. A number stands here and is picked in the
 * bot, so nobody can be led into opening somebody else's screen by a link alone.
 */
export function TelegramDoor(props: {
  t: TranslationPack;
  /** The account that is to get its Telegram. Without it this is a sign-in. */
  token?: string;
  onOpened: (session: SessionResponse) => void;
  /** While a number stands here, nothing else should be asked. */
  onWaiting?: (isWaiting: boolean) => void;
}) {
  const { t } = props;
  const [door, setDoor] = useState<TelegramDoorOffer | null>(null);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const latest = useRef(props);
  latest.current = props;

  const show = (next: TelegramDoorOffer | null) => {
    setDoor(next);
    latest.current.onWaiting?.(next !== null);
  };

  const begin = async () => {
    setBusy(true);
    setErrorMsg(null);
    try {
      show(await openTelegramDoor(props.token));
    } catch (err) {
      setErrorMsg(errorText(err, t));
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (!door) return;
    let isOver = false;
    let isAsking = false;
    let timer: ReturnType<typeof setTimeout>;
    const look = async () => {
      if (isOver || isAsking) return;
      isAsking = true;
      clearTimeout(timer);
      try {
        const session = await lookAtDoor(door.secret);
        if (isOver) return;
        if (session) {
          isOver = true;
          triggerHaptic('success');
          show(null);
          latest.current.onOpened(session);
          return;
        }
      } catch (err) {
        if (isOver) return;
        if (err instanceof ApiError && err.status === 410) {
          isOver = true;
          show(null);
          setErrorMsg(latest.current.t.tgGone);
          return;
        }
        // A lost connection comes back: go on asking
      } finally {
        isAsking = false;
      }
      timer = setTimeout(() => void look(), LOOK_EVERY_MS);
    };
    timer = setTimeout(() => void look(), LOOK_EVERY_MS);
    // Timers sleep while Telegram is in front, so the answer is asked for on the way back
    const back = () => {
      if (!document.hidden) void look();
    };
    document.addEventListener('visibilitychange', back);
    return () => {
      isOver = true;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', back);
    };
  }, [door]);

  if (door) {
    return (
      <div className="door" role="status">
        <p>{t.tgPick}</p>
        <strong className="door-number num">{door.number}</strong>
        <a className="btn primary block" href={door.url} target="_blank" rel="noreferrer">
          <Icon name="telegram" />
          {t.tgOpen}
        </a>
        <button type="button" className="btn plain" onClick={() => show(null)}>
          {t.tgCancel}
        </button>
      </div>
    );
  }

  return (
    <>
      <button type="button" className="btn block" disabled={busy} onClick={() => void begin()}>
        {busy ? <span className="spinner" /> : <Icon name="telegram" />}
        {props.token ? t.tgLink : t.tgSignIn}
      </button>
      {errorMsg && (
        <p className="note bad" role="alert">
          {errorMsg}
        </p>
      )}
    </>
  );
}

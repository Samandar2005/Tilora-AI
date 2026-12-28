import '../call.css';
import type { TranslationPack } from '../i18n/translations.ts';
import { isEndless } from '../lib/liveCall.ts';
import { Model } from './Model.tsx';

/** Offers a live talk: every day with Pro, and once for a minute without it. */
export function LiveInvite(props: {
  t: TranslationPack;
  isPro: boolean;
  secondsLeft: number | null;
  onCall: () => void;
}) {
  const { t, secondsLeft } = props;
  return (
    <button type="button" className="call-invite" onClick={props.onCall}>
      <Model subject={{ solid: 'phone' }} />
      <strong>{t.liveTitle}</strong>
      <span>{t.liveSub}</span>
      <em>
        {!props.isPro
          ? secondsLeft
            ? t.liveTry(secondsLeft)
            : t.liveOnlyPro
          : secondsLeft === 0
            ? t.liveLimit
            : isEndless(secondsLeft ?? 0)
              ? t.liveEndless
              : t.liveCall(Math.max(1, Math.round((secondsLeft ?? 60) / 60)))}
      </em>
    </button>
  );
}

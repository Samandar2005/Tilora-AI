import '../call.css';
import type { TranslationPack } from '../i18n/translations.ts';
import { Model } from './Model.tsx';

/** Offers a live talk, and says what it is to those who do not have Pro yet. */
export function LiveInvite(props: {
  t: TranslationPack;
  isPro: boolean;
  secondsLeft: number | null;
  onCall: () => void;
}) {
  const { t } = props;
  return (
    <button type="button" className="call-invite" onClick={props.onCall}>
      <Model subject={{ solid: 'phone' }} />
      <strong>{t.liveTitle}</strong>
      <span>{t.liveSub}</span>
      <em>
        {!props.isPro
          ? t.liveOnlyPro
          : props.secondsLeft === 0
            ? t.liveLimit
            : t.liveCall(Math.max(1, Math.round((props.secondsLeft ?? 60) / 60)))}
      </em>
    </button>
  );
}

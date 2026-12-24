import { useState } from 'react';
import { TRANSLATIONS } from '../i18n/translations.ts';
import { joinProWaitlist } from '../lib/apiClient.ts';
import { errorText } from '../lib/errorText.ts';
import type { UiLang } from '../types.ts';
import { Icon } from './Icon.tsx';
import { Sheet } from './ui.tsx';

export function ProSheet({
  token,
  uiLang,
  onClose,
}: {
  token: string;
  uiLang: UiLang;
  onClose: () => void;
}) {
  const t = TRANSLATIONS[uiLang];
  const plans = [
    { code: 'UZ_WEEKLY', label: t.planWeekly, price: '19 000' },
    { code: 'UZ_MONTHLY', label: t.planMonthly, price: '49 000' },
    { code: 'UZ_3M', label: t.plan3m, price: '119 000' },
    { code: 'UZ_YEARLY', label: t.planYearly, price: '349 000' },
  ] as const;
  const [plan, setPlan] = useState<(typeof plans)[number]['code']>('UZ_MONTHLY');
  const [submitting, setSubmitting] = useState(false);
  const [joined, setJoined] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const join = async () => {
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const res = await joinProWaitlist({ token, desiredPlan: plan });
      setJoined(t.proJoined(res.totalWaitlistCount, res.monetizationTriggerTarget));
    } catch (err) {
      setErrorMsg(errorText(err, t));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Sheet title={t.proTitle} closeLabel={t.close} onClose={onClose}>
      <p className="muted">{t.proSub}</p>
      <div className="plans">
        {plans.map((item) => (
          <button
            key={item.code}
            type="button"
            aria-pressed={plan === item.code}
            disabled={joined !== null}
            onClick={() => setPlan(item.code)}
          >
            <span className="small muted">{item.label}</span>
            <strong className="num">
              {item.price} {t.soum}
            </strong>
          </button>
        ))}
      </div>
      {errorMsg && (
        <p className="note bad" role="alert">
          {errorMsg}
        </p>
      )}
      {joined ? (
        <p className="note good" role="status">
          <Icon name="check" />
          {joined}
        </p>
      ) : (
        <button type="button" className="btn primary" disabled={submitting} onClick={() => void join()}>
          {submitting && <span className="spinner" />}
          {t.proJoin}
        </button>
      )}
    </Sheet>
  );
}

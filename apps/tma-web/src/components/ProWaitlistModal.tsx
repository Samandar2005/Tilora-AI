import { useState } from 'react';
import { TRANSLATIONS } from '../i18n/translations.ts';
import { joinProWaitlist } from '../lib/apiClient.ts';
import type { UiLang } from '../types.ts';

interface ProWaitlistModalProps {
  token: string;
  uiLang: UiLang;
  onClose: () => void;
}

const PLANS = [
  { code: 'UZ_WEEKLY' as const, label: 'Haftalik Sinov', price: "19 000 so'm" },
  { code: 'UZ_MONTHLY' as const, label: 'Pro Oylik (XIT)', price: "49 000 so'm" },
  { code: 'UZ_3M' as const, label: '3 Oylik Imtihon', price: "119 000 so'm" },
  { code: 'UZ_YEARLY' as const, label: 'Pro Yillik (-40%)', price: "349 000 so'm" },
];

export function ProWaitlistModal({ token, uiLang, onClose }: ProWaitlistModalProps) {
  const t = TRANSLATIONS[uiLang];
  const [selectedPlan, setSelectedPlan] = useState<'UZ_WEEKLY' | 'UZ_MONTHLY' | 'UZ_3M' | 'UZ_YEARLY'>(
    'UZ_MONTHLY',
  );
  const [submitting, setSubmitting] = useState(false);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  const handleJoin = async () => {
    setSubmitting(true);
    setErrMsg(null);
    try {
      const res = await joinProWaitlist({
        token,
        desiredPlan: selectedPlan,
      });
      setSuccessMsg(t.waitlistSuccess(res.totalWaitlistCount, res.monetizationTriggerTarget));
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Xato yuz berdi');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true">
      <div className="modal-sheet">
        <div className="modal-head">
          <h3>{t.waitlistTitle}</h3>
          <button type="button" className="btn-ghost" onClick={onClose}>
            {t.closeBtn}
          </button>
        </div>

        <p className="modal-sub">{t.waitlistSubtitle}</p>

        <div className="plan-grid">
          {PLANS.map((plan) => (
            <button
              key={plan.code}
              type="button"
              className={selectedPlan === plan.code ? 'plan-card active' : 'plan-card'}
              onClick={() => setSelectedPlan(plan.code)}
            >
              <strong>{plan.label}</strong>
              <span>{plan.price}</span>
            </button>
          ))}
        </div>

        {successMsg && <div className="success-banner">{successMsg}</div>}
        {errMsg && <div className="error-banner">{errMsg}</div>}

        <button
          type="button"
          className="btn-teal btn-big"
          disabled={submitting || Boolean(successMsg)}
          onClick={() => void handleJoin()}
        >
          {submitting ? '...' : t.waitlistAction}
        </button>
      </div>
    </div>
  );
}

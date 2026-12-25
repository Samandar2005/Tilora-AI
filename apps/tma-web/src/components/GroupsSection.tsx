import { useState } from 'react';
import type { TranslationPack } from '../i18n/translations.ts';
import { findGroup, joinGroup, leaveGroup, triggerHaptic } from '../lib/apiClient.ts';
import { errorText } from '../lib/errorText.ts';
import type { LearningGroup } from '../types.ts';
import { Icon } from './Icon.tsx';

/** Joining a teacher's group with a code. Whoever joins is told first what the teacher will see. */
export function GroupsSection(props: {
  token: string;
  t: TranslationPack;
  groups: LearningGroup[];
  isTeacher: boolean;
  onChanged: () => void;
  onOpenTeacher: () => void;
}) {
  const { t, token } = props;
  const [code, setCode] = useState('');
  const [found, setFound] = useState<LearningGroup | null>(null);
  const [leaving, setLeaving] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setErrorMsg(null);
    try {
      await work();
    } catch (err) {
      setErrorMsg(errorText(err, t));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="stack" style={{ gap: 10 }}>
      <h3>{t.groupsTitle}</h3>
      {props.groups.map((group) => (
        <div key={group.id} className="group-mine">
          <span>
            <b>{group.name}</b>
            <small>{t.groupOf(group.teacherName)}</small>
          </span>
          <button
            type="button"
            className={leaving === group.id ? 'btn danger small' : 'btn plain small'}
            disabled={busy}
            onBlur={() => setLeaving(null)}
            onClick={() => {
              if (leaving !== group.id) setLeaving(group.id);
              else {
                void run(async () => {
                  await leaveGroup(token, group.id);
                  props.onChanged();
                });
              }
            }}
          >
            {leaving === group.id ? t.groupLeaveSure : t.groupLeave}
          </button>
        </div>
      ))}

      {found ? (
        <div className="group-consent">
          <p>
            <b>{found.name}</b>
            <br />
            {t.groupOf(found.teacherName)}
          </p>
          <p className="small">{t.groupConsent}</p>
          <div className="test-actions">
            <button
              type="button"
              className="btn primary"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  await joinGroup(token, code);
                  triggerHaptic('success');
                  setFound(null);
                  setCode('');
                  props.onChanged();
                })
              }
            >
              {t.groupEnter}
            </button>
            <button type="button" className="btn plain" onClick={() => setFound(null)}>
              {t.close}
            </button>
          </div>
        </div>
      ) : (
        <form
          className="field"
          onSubmit={(e) => {
            e.preventDefault();
            if (code.trim().length > 3 && !busy) {
              void run(async () => setFound(await findGroup(token, code)));
            }
          }}
        >
          <label htmlFor="group-code">{t.groupCodeLabel}</label>
          <div style={{ display: 'flex', gap: 8 }}>
            <input
              id="group-code"
              type="text"
              lang="en"
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              value={code}
              maxLength={12}
              placeholder="K7M 2PX"
              onChange={(e) => setCode(e.target.value)}
            />
            <button type="submit" className="btn" disabled={busy || code.trim().length < 4}>
              {busy ? <span className="spinner" /> : t.groupFind}
            </button>
          </div>
        </form>
      )}
      {errorMsg && (
        <p className="note bad" role="alert">
          {errorMsg}
        </p>
      )}
      <button type="button" className="btn" onClick={props.onOpenTeacher}>
        <Icon name="group" size={18} />
        {props.isTeacher ? t.teacherTitle : t.teacherOpen}
      </button>
      {!props.isTeacher && <p className="small muted">{t.teacherInvite}</p>}
    </section>
  );
}

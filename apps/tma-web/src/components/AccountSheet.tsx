import { useRef, useState, type ChangeEvent } from 'react';
import { LANG_LABELS, TRANSLATIONS } from '../i18n/translations.ts';
import { askToWrite, updateAccountProfile } from '../lib/apiClient.ts';
import { errorText } from '../lib/errorText.ts';
import { LEARNING_GOALS, resizeImageToDataUrl } from '../lib/profileHelpers.ts';
import { aboutVoice, useVoices } from '../lib/useVoices.ts';
import type {
  AccentTarget,
  ChosenVoices,
  DailyQuota,
  LearnerMemoryProfile,
  LearningGroup,
  UiLang,
  UserProfile,
} from '../types.ts';
import { LoginForm, RegisterForm, type AuthSession } from './AuthForms.tsx';
import { GroupsSection } from './GroupsSection.tsx';
import { Icon } from './Icon.tsx';
import { MemorySection } from './MemorySection.tsx';
import { SecuritySection } from './SecuritySection.tsx';
import { TelegramDoor } from './TelegramDoor.tsx';
import { LevelScale } from './TodayView.tsx';
import { Avatar, Segmented, Sheet } from './ui.tsx';
import { VoicePicker, VoiceRow } from './VoicePicker.tsx';

type AuthMode = 'telegram' | 'dev_preview' | 'local';
/** The hours the Telegram bot offers as well. */
const REMINDER_HOURS = [8, 13, 19, 21];
export interface Preferences {
  uiLang?: UiLang;
  targetAccent?: AccentTarget;
  learningGoal?: string;
  examDate?: string | null;
  reminderHour?: number | null;
  /** Only the ones that change. */
  voices?: ChosenVoices;
}

export function AccountSheet(props: {
  token: string;
  user: UserProfile;
  uiLang: UiLang;
  targetAccent: AccentTarget;
  theme: 'light' | 'dark';
  memory: LearnerMemoryProfile | null;
  authMode: AuthMode;
  groups: LearningGroup[];
  isTeacher: boolean;
  onClose: () => void;
  onPreferences: (next: Preferences) => void;
  onThemeChange: (theme: 'light' | 'dark') => void;
  onAuthenticated: (session: AuthSession & { mode: AuthMode }) => void;
  onProfileUpdated: (payload: { user: UserProfile; quota: DailyQuota }) => void;
  onMemoryUpdated: (memory: LearnerMemoryProfile | null) => void;
  onOpenWaitlist: () => void;
  onTestLevel: () => void;
  onGroupsChanged: () => void;
  onOpenTeacher: () => void;
  onLogout: () => void;
  onSessionReplaced: (session: AuthSession) => void;
  onDeleted: () => void;
  onToggleDevTier: () => void;
}) {
  const t = TRANSLATIONS[props.uiLang];
  const { user } = props;
  const { progress } = user;
  const [view, setView] = useState<'profile' | 'login' | 'register' | 'voice'>('profile');
  const voices = useVoices(props.token, props.targetAccent);
  const reader = user.voices?.reader ?? 'woman';
  const [name, setName] = useState(user.displayName);
  const [saving, setSaving] = useState(false);
  const [savedNote, setSavedNote] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const saveProfile = async (patch: { displayName?: string; avatarUrl?: string | null }) => {
    setSaving(true);
    setErrorMsg(null);
    setSavedNote(false);
    try {
      props.onProfileUpdated(await updateAccountProfile(props.token, patch));
      setSavedNote(true);
    } catch (err) {
      setErrorMsg(errorText(err, t));
    } finally {
      setSaving(false);
    }
  };

  const pickAvatar = async (e: ChangeEvent<HTMLInputElement>) => {
    const input = e.target;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    try {
      await saveProfile({ avatarUrl: await resizeImageToDataUrl(file) });
    } catch (err) {
      setErrorMsg(errorText(err, t));
    }
  };

  const backToProfile = (
    <button type="button" className="btn plain" onClick={() => setView('profile')}>
      <Icon name="back" />
      {t.accountTabProfile}
    </button>
  );

  if (view === 'voice') {
    return (
      <Sheet title={t.voiceReader} closeLabel={t.close} onClose={props.onClose}>
        <VoicePicker
          token={props.token}
          t={t}
          uiLang={props.uiLang}
          targetAccent={props.targetAccent}
          voices={voices}
          chosen={reader}
          onChoose={(speaker) => props.onPreferences({ voices: { reader: speaker } })}
        />
        {backToProfile}
      </Sheet>
    );
  }

  if (view !== 'profile') {
    const finish = (session: AuthSession) => {
      props.onAuthenticated({ ...session, mode: 'local' });
      props.onClose();
    };
    return (
      <Sheet title={t.switchAccount} closeLabel={t.close} onClose={props.onClose}>
        <Segmented
          label={t.switchAccount}
          value={view}
          onChange={setView}
          options={[
            { value: 'login', label: t.accountTabLogin },
            { value: 'register', label: t.accountTabRegister },
          ]}
        />
        {view === 'login' ? (
          <LoginForm uiLang={props.uiLang} onAuthenticated={finish} />
        ) : (
          <RegisterForm
            uiLang={props.uiLang}
            offerDevPro={import.meta.env.DEV && props.authMode !== 'telegram'}
            onAuthenticated={finish}
          />
        )}
        {backToProfile}
      </Sheet>
    );
  }

  return (
    <Sheet title={t.accountTitle} closeLabel={t.close} onClose={props.onClose} wide columns>
      <div className="stack" style={{ gap: 24, alignContent: 'start' }}>
        <div className="profile-top">
          <Avatar name={user.displayName} url={user.avatarUrl} big />
          <div>
            <h2>{user.displayName}</h2>
            <p className="small muted">
              {user.username ? `@${user.username} · ` : ''}
              {user.isPro ? t.planPro : t.planFree}
            </p>
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              hidden
              onChange={(e) => void pickAvatar(e)}
            />
            <button
              type="button"
              className="btn plain small"
              style={{ marginLeft: -10 }}
              disabled={saving}
              onClick={() => fileRef.current?.click()}
            >
              {t.avatarChange}
            </button>
            {user.avatarUrl && (
              <button
                type="button"
                className="btn plain small"
                disabled={saving}
                onClick={() => void saveProfile({ avatarUrl: null })}
              >
                {t.avatarRemove}
              </button>
            )}
          </div>
        </div>

        <section>
          <div className="block-top">
            <h3>{t.levelTitle}</h3>
            <span className="small muted">
              {progress.nextLevel
                ? t.levelNext(progress.nextLevel, Math.ceil(progress.pointsToNextLevel))
                : t.levelMax}
            </span>
          </div>
          <LevelScale level={progress.currentCefr} score={progress.cefrScore} />
          <button type="button" className="btn small" onClick={props.onTestLevel}>
            {user.levelTestedAt ? t.levelAgain : t.levelStart}
          </button>
          <div className="stats">
            <div>
              <strong className="num">
                {progress.avgIntelligibility > 0
                  ? `${Math.round(progress.avgIntelligibility)}%`
                  : '–'}
              </strong>
              <span>{t.statClarity}</span>
            </div>
            <div>
              <strong className="num">{progress.sessionsCount}</strong>
              <span>{t.statTurns}</span>
            </div>
            <div>
              <strong className="num">{user.totalXp}</strong>
              <span>{t.statXp}</span>
            </div>
          </div>
        </section>

        <MemorySection
          token={props.token}
          t={t}
          uiLang={props.uiLang}
          memory={props.memory}
          onMemoryUpdated={props.onMemoryUpdated}
        />

        <GroupsSection
          token={props.token}
          t={t}
          groups={props.groups}
          isTeacher={props.isTeacher}
          onChanged={props.onGroupsChanged}
          onOpenTeacher={props.onOpenTeacher}
        />
      </div>

      <div className="stack" style={{ gap: 18, alignContent: 'start' }}>
        <form
          className="field"
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim()) void saveProfile({ displayName: name.trim() });
          }}
        >
          <label htmlFor="account-name">{t.displayName}</label>
          <div style={{ display: 'flex', gap: 8 }}>
            <input
              id="account-name"
              type="text"
              value={name}
              maxLength={60}
              onChange={(e) => {
                setName(e.target.value);
                setSavedNote(false);
              }}
            />
            <button
              type="submit"
              className="btn"
              disabled={saving || !name.trim() || name.trim() === user.displayName}
            >
              {t.save}
            </button>
          </div>
        </form>
        {savedNote && (
          <p className="note good" role="status">
            <Icon name="check" />
            {t.saved}
          </p>
        )}
        {errorMsg && (
          <p className="note bad" role="alert">
            {errorMsg}
          </p>
        )}

        <label className="field">
          {t.goalLabel}
          <select
            value={user.learningGoal}
            onChange={(e) => props.onPreferences({ learningGoal: e.target.value })}
          >
            {LEARNING_GOALS.map((goal) => (
              <option key={goal.id} value={goal.id}>
                {goal.label}
              </option>
            ))}
          </select>
        </label>
        <div className="field">
          {t.accentLabel}
          <Segmented
            label={t.accentLabel}
            value={props.targetAccent}
            onChange={(targetAccent) => props.onPreferences({ targetAccent })}
            options={[
              { value: 'US', label: t.accentUS },
              { value: 'UK', label: t.accentUK },
            ]}
          />
        </div>
        {voices.length > 0 && (
          <VoiceRow
            label={t.voiceReader}
            about={aboutVoice(voices, reader, props.uiLang)}
            onOpen={() => setView('voice')}
          />
        )}
        <div className="field">
          {t.languageLabel}
          <Segmented
            label={t.languageLabel}
            layout="wrap"
            value={props.uiLang}
            onChange={(uiLang) => props.onPreferences({ uiLang })}
            options={(Object.keys(LANG_LABELS) as UiLang[]).map((value) => ({
              value,
              label: LANG_LABELS[value],
            }))}
          />
        </div>
        <div className="field">
          {t.themeLabel}
          <Segmented
            label={t.themeLabel}
            value={props.theme}
            onChange={props.onThemeChange}
            options={[
              { value: 'light', label: t.themeLight },
              { value: 'dark', label: t.themeDark },
            ]}
          />
        </div>

        {user.hasTelegram && (
          <label className="field">
            {t.reminderLabel}
            <select
              value={user.reminderHour ?? ''}
              onChange={(e) => {
                const reminderHour = e.target.value === '' ? null : Number(e.target.value);
                void (reminderHour === null ? Promise.resolve(true) : askToWrite()).then(
                  (allowed) => allowed && props.onPreferences({ reminderHour }),
                );
              }}
            >
              <option value="">{t.reminderOff}</option>
              {REMINDER_HOURS.map((hour) => (
                <option key={hour} value={hour}>
                  {`${String(hour).padStart(2, '0')}:00`}
                </option>
              ))}
            </select>
          </label>
        )}

        {user.hasTelegram ? (
          props.authMode === 'local' && <p className="small muted">{t.tgLinked}</p>
        ) : (
          <section className="stack" style={{ gap: 10 }}>
            <h3>Telegram</h3>
            <p className="small muted">{t.tgLinkAbout}</p>
            <TelegramDoor
              t={t}
              token={props.token}
              // The words and talks of the bot have come with it, so everything is loaded again
              onOpened={(session) => props.onAuthenticated({ ...session, mode: 'local' })}
            />
          </section>
        )}

        <SecuritySection
          token={props.token}
          user={user}
          uiLang={props.uiLang}
          onSessionReplaced={props.onSessionReplaced}
          onProfileUpdated={props.onProfileUpdated}
          onDeleted={props.onDeleted}
        />

        <div className="stack" style={{ gap: 4 }}>
          {!user.isPro && (
            <button type="button" className="btn primary" onClick={props.onOpenWaitlist}>
              {t.proCta}
            </button>
          )}
          {props.authMode === 'dev_preview' && (
            <button type="button" className="btn small" onClick={props.onToggleDevTier}>
              Dev: {user.isPro ? 'Free' : 'Pro'}
            </button>
          )}
          <button type="button" className="btn plain" onClick={() => setView('login')}>
            {t.switchAccount}
          </button>
          {props.authMode !== 'telegram' && (
            <button type="button" className="btn plain" onClick={props.onLogout}>
              <Icon name="logout" />
              {t.logout}
            </button>
          )}
        </div>
      </div>
    </Sheet>
  );
}

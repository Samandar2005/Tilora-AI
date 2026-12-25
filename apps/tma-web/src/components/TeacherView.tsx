import { useEffect, useState } from 'react';
import '../teacher.css';
import { TRANSLATIONS, type TranslationPack } from '../i18n/translations.ts';
import {
  createGroup,
  deleteGroup,
  deleteHomework,
  fetchGroup,
  fetchHomeworkAnswers,
  giveHomework,
  loadReport,
  removeStudent,
  renewGroupCode,
  triggerHaptic,
} from '../lib/apiClient.ts';
import { errorText } from '../lib/errorText.ts';
import { spacedCode, thingOfHomework } from '../lib/homework.ts';
import { nearDayText } from '../lib/profileHelpers.ts';
import { soundName } from '../lib/soundName.ts';
import type {
  GivenHomework,
  GroupDetail,
  HomeworkAnswer,
  HomeworkTaskInput,
  PhoneticRule,
  ScenarioItem,
  StudentRow,
  TeachingGroup,
  UiLang,
} from '../types.ts';
import { Icon } from './Icon.tsx';
import { Marks } from './Marks.tsx';
import { Model } from './Model.tsx';
import { Avatar, Segmented, Sheet } from './ui.tsx';

/** Groups of a teacher: who is in them, what was given, how it went, and all of it for Excel. */
export function TeacherView(props: {
  token: string;
  uiLang: UiLang;
  groups: TeachingGroup[];
  rules: PhoneticRule[];
  scenarios: ScenarioItem[];
  onGroupsChanged: () => Promise<void>;
  onBack: () => void;
}) {
  const t = TRANSLATIONS[props.uiLang];
  const { groups } = props;
  const [openId, setOpenId] = useState<string | null>(groups[0]?.id ?? null);
  const [name, setName] = useState('');
  const [creating, setCreating] = useState(groups.length === 0);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const open = groups.find((group) => group.id === openId) ?? groups[0];

  const create = async () => {
    setBusy(true);
    setErrorMsg(null);
    try {
      const group = await createGroup(props.token, name.trim());
      await props.onGroupsChanged();
      setOpenId(group.id);
      setName('');
      setCreating(false);
      triggerHaptic('success');
    } catch (err) {
      setErrorMsg(errorText(err, t));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="page teacher">
      <header className="page-head">
        <button type="button" className="icon-btn" aria-label={t.back} onClick={props.onBack}>
          <Icon name="back" />
        </button>
        <h1>{t.teacherTitle}</h1>
        {!creating && (
          <button
            type="button"
            className="icon-btn brand"
            aria-label={t.groupNew}
            title={t.groupNew}
            onClick={() => setCreating(true)}
          >
            <Icon name="plus" />
          </button>
        )}
      </header>

      {creating && (
        <form
          className="block group-new"
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim().length > 1 && !busy) void create();
          }}
        >
          <h2>{t.groupNew}</h2>
          {groups.length === 0 && <p className="muted">{t.teacherInvite}</p>}
          <label className="field">
            {t.groupName}
            <input
              type="text"
              value={name}
              maxLength={60}
              placeholder={t.groupNamePlaceholder}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          {errorMsg && (
            <p className="note bad" role="alert">
              {errorMsg}
            </p>
          )}
          <div className="test-actions">
            <button type="submit" className="btn primary" disabled={busy || name.trim().length < 2}>
              {busy && <span className="spinner" />}
              {t.groupCreate}
            </button>
            {groups.length > 0 && (
              <button type="button" className="btn plain" onClick={() => setCreating(false)}>
                {t.close}
              </button>
            )}
          </div>
        </form>
      )}

      {groups.length > 1 && (
        <Segmented
          label={t.teacherTitle}
          layout="scroll"
          value={open?.id ?? ''}
          onChange={setOpenId}
          options={groups.map((group) => ({ value: group.id, label: group.name }))}
        />
      )}
      {open && <GroupPage key={open.id} {...props} t={t} group={open} />}
    </div>
  );
}

function GroupPage(props: {
  token: string;
  uiLang: UiLang;
  t: TranslationPack;
  group: TeachingGroup;
  rules: PhoneticRule[];
  scenarios: ScenarioItem[];
  onGroupsChanged: () => Promise<void>;
}) {
  const { t, token, uiLang } = props;
  const [group, setGroup] = useState(props.group);
  const [detail, setDetail] = useState<GroupDetail | null>(null);
  const [tab, setTab] = useState<'students' | 'homework'>('students');
  const [student, setStudent] = useState<StudentRow | null>(null);
  const [homework, setHomework] = useState<GivenHomework | null>(null);
  const [giving, setGiving] = useState(false);
  const [copied, setCopied] = useState(false);
  const [asking, setAsking] = useState(false);
  const [loadingFile, setLoadingFile] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const load = () =>
    fetchGroup(token, group.id).then(
      (next) => {
        setDetail(next);
        setErrorMsg(null);
      },
      (err: unknown) => setErrorMsg(errorText(err, t)),
    );
  useEffect(() => void load(), [group.id]);

  const run = async (work: () => Promise<unknown>) => {
    setErrorMsg(null);
    try {
      await work();
    } catch (err) {
      setErrorMsg(errorText(err, t));
    }
  };
  const copy = () =>
    run(async () => {
      await navigator.clipboard.writeText(group.inviteLink ?? group.code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    });
  const download = () =>
    run(async () => {
      setLoadingFile(true);
      try {
        const { file, name } = await loadReport(token, group.id);
        const url = URL.createObjectURL(file);
        const link = document.createElement('a');
        link.href = url;
        link.download = name || `${group.name}.xlsx`;
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 10_000);
      } finally {
        setLoadingFile(false);
      }
    });

  return (
    <>
      <section className="group-code">
        <div>
          <p>{t.groupCode}</p>
          <strong lang="en">{spacedCode(group.code)}</strong>
          <span>{t.groupCodeHow}</span>
        </div>
        <div className="group-code-actions">
          {group.inviteLink && (
            <a
              className="btn small"
              href={`https://t.me/share/url?url=${encodeURIComponent(group.inviteLink)}&text=${encodeURIComponent(group.name)}`}
              target="_blank"
              rel="noreferrer"
            >
              <Icon name="share" size={18} />
              {t.groupShare}
            </a>
          )}
          <button type="button" className="btn small" onClick={() => void copy()}>
            <Icon name={copied ? 'check' : 'copy'} size={18} />
            {copied ? t.copied : t.copy}
          </button>
        </div>
      </section>

      {errorMsg && (
        <p className="note bad" role="alert">
          {errorMsg}
        </p>
      )}

      <div className="group-bar">
        <Segmented
          label={group.name}
          value={tab}
          onChange={setTab}
          options={[
            { value: 'students', label: `${t.studentsTab} ${detail?.students.length ?? ''}` },
            { value: 'homework', label: `${t.homeworkTab} ${detail?.homework.length ?? ''}` },
          ]}
        />
        <button
          type="button"
          className="btn"
          disabled={!detail || loadingFile}
          onClick={() => void download()}
        >
          {loadingFile ? <span className="spinner" /> : <Icon name="table" size={18} />}
          {t.report}
        </button>
      </div>

      {!detail && !errorMsg && (
        <div className="skeleton" style={{ height: 240 }} role="status" aria-label={t.loading} />
      )}
      {detail && tab === 'students' && (
        <Students detail={detail} t={t} uiLang={uiLang} rules={props.rules} onOpen={setStudent} />
      )}
      {detail && tab === 'homework' && (
        <>
          <button type="button" className="btn primary block" onClick={() => setGiving(true)}>
            <Icon name="plus" />
            {t.homeworkGive}
          </button>
          {detail.homework.length === 0 ? (
            <p className="muted group-empty">{t.homeworkNone}</p>
          ) : (
            <div className="rows">
              {[...detail.homework].reverse().map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className="row"
                  onClick={() => setHomework(item)}
                >
                  <span className="plan-thing">
                    <Model subject={thingOfHomework(item.task, props.scenarios)} />
                  </span>
                  <span className="row-main">
                    <strong>{item.title}</strong>
                    <span>
                      {t.hwDueBy(nearDayText(item.dueDate, uiLang))} ·{' '}
                      {t.hwDone(item.doneCount, detail.students.length)}
                    </span>
                  </span>
                  <Icon name="right" />
                </button>
              ))}
            </div>
          )}
        </>
      )}

      <div className="group-foot">
        <button
          type="button"
          className="btn plain small"
          onClick={() =>
            void run(async () => {
              setGroup(await renewGroupCode(token, group.id));
              await props.onGroupsChanged();
            })
          }
        >
          <Icon name="refresh" size={18} />
          {t.groupNewCode}
        </button>
        <button
          type="button"
          className={asking ? 'btn danger small' : 'btn plain small'}
          onBlur={() => setAsking(false)}
          onClick={() => {
            if (!asking) setAsking(true);
            else {
              void run(async () => {
                await deleteGroup(token, group.id);
                await props.onGroupsChanged();
              });
            }
          }}
        >
          <Icon name="trash" size={18} />
          {asking ? t.groupDeleteSure : t.groupDelete}
        </button>
      </div>

      {student && detail && (
        <StudentSheet
          student={student}
          detail={detail}
          t={t}
          uiLang={uiLang}
          onClose={() => setStudent(null)}
          onRemove={() =>
            void run(async () => {
              setStudent(null);
              await removeStudent(token, group.id, student.userId);
              await load();
            })
          }
        />
      )}
      {homework && (
        <HomeworkSheet
          token={token}
          groupId={group.id}
          homework={homework}
          detail={detail}
          t={t}
          uiLang={uiLang}
          onClose={() => setHomework(null)}
          onDelete={() =>
            void run(async () => {
              setHomework(null);
              await deleteHomework(token, group.id, homework.id);
              await load();
            })
          }
        />
      )}
      {giving && (
        <GiveSheet
          token={token}
          groupId={group.id}
          t={t}
          uiLang={uiLang}
          rules={props.rules}
          scenarios={props.scenarios}
          onClose={() => setGiving(false)}
          onGiven={() => {
            setGiving(false);
            setTab('homework');
            void load();
          }}
        />
      )}
    </>
  );
}

const toneOf = (score: number) => (score >= 70 ? 'strong' : score >= 45 ? 'mid' : 'weak');

function Score({ value }: { value: number | null }) {
  return value === null ? (
    <span className="mark none">–</span>
  ) : (
    <span className={`mark num ${toneOf(value)}`}>{value}</span>
  );
}

/** A table on wide screens; on phones every student is a card. */
export function Students(props: {
  detail: GroupDetail;
  t: TranslationPack;
  uiLang: UiLang;
  rules: PhoneticRule[];
  onOpen: (student: StudentRow) => void;
}) {
  const { t, detail } = props;
  if (detail.students.length === 0) return <p className="muted group-empty">{t.studentsNone}</p>;
  const soundOf = (ruleId: number | null) => {
    const rule = props.rules.find((item) => item.id === ruleId);
    return rule ? soundName(rule.title[props.uiLang]) : '–';
  };
  return (
    <table className="students">
      <thead>
        <tr>
          {[
            t.studentName,
            t.studentLevel,
            t.studentWeek,
            t.studentLast,
            t.studentClarity,
            t.studentSound,
            t.studentAverage,
          ].map((title) => (
            <th key={title} scope="col">
              {title}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {detail.students.map((student) => (
          <tr key={student.userId}>
            <th scope="row">
              <button type="button" onClick={() => props.onOpen(student)}>
                <Avatar name={student.name} url={null} />
                {student.name}
              </button>
            </th>
            <td>{student.cefrLevel}</td>
            <td className="num" data-label={t.studentWeek}>
              {t.minutes(student.weekMinutes)}
            </td>
            <td data-label={t.studentLast}>
              {student.lastActiveDate ? nearDayText(student.lastActiveDate, props.uiLang) : '–'}
            </td>
            <td className="num" data-label={t.studentClarity}>
              {student.clarityPct === null ? '–' : `${student.clarityPct}%`}
            </td>
            <td data-label={t.studentSound}>{soundOf(student.weakRuleId)}</td>
            <td>
              <Score value={student.average} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function StudentSheet(props: {
  student: StudentRow;
  detail: GroupDetail;
  t: TranslationPack;
  uiLang: UiLang;
  onClose: () => void;
  onRemove: () => void;
}) {
  const { t, student, detail } = props;
  const [asking, setAsking] = useState(false);
  return (
    <Sheet title={student.name} closeLabel={t.close} onClose={props.onClose}>
      <div className="stats">
        <div>
          <strong>{student.cefrLevel}</strong>
          <span>{t.studentLevel}</span>
        </div>
        <div>
          <strong className="num">{student.weekMinutes}</strong>
          <span>{t.studentMinutes}</span>
        </div>
        <div>
          <strong className="num">{student.average ?? '–'}</strong>
          <span>{t.studentAverage}</span>
        </div>
      </div>
      <h3>{t.homeworkTab}</h3>
      {detail.homework.length === 0 ? (
        <p className="muted">{t.homeworkNone}</p>
      ) : (
        <ul className="result-list">
          {[...detail.homework].reverse().map((item) => {
            const result = student.results[item.id];
            return (
              <li key={item.id}>
                <span>
                  {item.title}
                  <small>
                    {t.hwDueBy(nearDayText(item.dueDate, props.uiLang))}
                    {result?.isLate && ` · ${t.hwWasLate}`}
                  </small>
                </span>
                <Score value={result?.score ?? null} />
              </li>
            );
          })}
        </ul>
      )}
      <button
        type="button"
        className={asking ? 'btn danger' : 'btn plain'}
        onBlur={() => setAsking(false)}
        onClick={() => (asking ? props.onRemove() : setAsking(true))}
      >
        {t.studentRemove}
      </button>
    </Sheet>
  );
}

function HomeworkSheet(props: {
  token: string;
  groupId: string;
  homework: GivenHomework;
  detail: GroupDetail | null;
  t: TranslationPack;
  uiLang: UiLang;
  onClose: () => void;
  onDelete: () => void;
}) {
  const { t, homework, detail } = props;
  const [answers, setAnswers] = useState<HomeworkAnswer[] | null>(null);
  const [asking, setAsking] = useState(false);
  const isSpoken = homework.task.kind === 'speak';
  useEffect(() => {
    if (!isSpoken) return;
    fetchHomeworkAnswers(props.token, props.groupId, homework.id).then(setAnswers, () =>
      setAnswers([]),
    );
  }, [homework.id]);
  const students = detail?.students ?? [];
  const done = students.filter((student) => student.results[homework.id]);
  const missing = students.filter((student) => !student.results[homework.id]);
  const isLate = (userId: string) =>
    done.find((student) => student.userId === userId)?.results[homework.id].isLate;

  return (
    <Sheet title={homework.title} closeLabel={t.close} onClose={props.onClose}>
      <div>
        <p className="muted">{t.hwDueBy(nearDayText(homework.dueDate, props.uiLang))}</p>
        {homework.note && <p>{homework.note}</p>}
      </div>
      {done.length === 0 ? (
        <p className="muted">{t.hwNoAnswers}</p>
      ) : (
        !isSpoken && (
          <ul className="result-list">
            {done.map((student) => (
              <li key={student.userId}>
                <span>
                  {student.name}
                  {isLate(student.userId) && <small>{t.hwWasLate}</small>}
                </span>
                <Score value={student.results[homework.id].score} />
              </li>
            ))}
          </ul>
        )
      )}
      {isSpoken && answers === null && (
        <p className="pending-line" role="status">
          <span className="spinner" />
          {t.loading}
        </p>
      )}
      {answers?.map((answer) => (
        <details key={answer.userId} className="answer">
          <summary>
            <span>
              {answer.name}
              {isLate(answer.userId) && <small>{t.hwWasLate}</small>}
            </span>
            <Score value={answer.score} />
            <Icon name="down" size={18} />
          </summary>
          {answer.detail && (
            <>
              <p className="read" lang="en">
                {answer.detail.transcript}
              </p>
              <Marks detail={answer.detail} t={t} />
              {answer.detail.mistakes.map((mistake) => (
                <p key={mistake.said} className="read" lang="en">
                  <s>{mistake.said}</s> <b>{mistake.correct}</b>
                </p>
              ))}
              <p className="small">{answer.detail.comment}</p>
            </>
          )}
        </details>
      ))}
      {done.length > 0 && missing.length > 0 && (
        <p className="small muted">
          {t.hwMissing(missing.map((student) => student.name).join(', '))}
        </p>
      )}
      <button
        type="button"
        className={asking ? 'btn danger' : 'btn plain'}
        onBlur={() => setAsking(false)}
        onClick={() => (asking ? props.onDelete() : setAsking(true))}
      >
        {asking ? t.groupDeleteSure : t.hwDelete}
      </button>
    </Sheet>
  );
}

type Kind = HomeworkTaskInput['kind'];
const DAYS_TO_DO_IT = 3;

function GiveSheet(props: {
  token: string;
  groupId: string;
  t: TranslationPack;
  uiLang: UiLang;
  rules: PhoneticRule[];
  scenarios: ScenarioItem[];
  onClose: () => void;
  onGiven: () => void;
}) {
  const { t, uiLang } = props;
  const scenes = props.scenarios.filter((scene) => scene.goals.length > 0);
  const inDays = (days: number) =>
    new Date(Date.now() + (days * 24 + 5) * 60 * 60 * 1000).toISOString().slice(0, 10);
  const [kind, setKind] = useState<Kind>('speak');
  const [question, setQuestion] = useState('');
  const [words, setWords] = useState('');
  const [slug, setSlug] = useState(scenes[0]?.slug ?? '');
  const [ruleId, setRuleId] = useState(1);
  const [exam, setExam] = useState<'MULTILEVEL' | 'IELTS'>('MULTILEVEL');
  const [dueDate, setDueDate] = useState(inDays(DAYS_TO_DO_IT));
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const list = words
    .split(/[\n,;]+/)
    .map((word) => word.trim())
    .filter(Boolean)
    .slice(0, 15);
  const task: HomeworkTaskInput = {
    speak: { kind: 'speak' as const, question: question.trim() },
    scene: { kind: 'scene' as const, slug },
    sound: { kind: 'sound' as const, ruleId },
    words: { kind: 'words' as const, words: list },
    exam: { kind: 'exam' as const, exam },
  }[kind];
  const isReady =
    Boolean(dueDate) &&
    (kind !== 'speak' || question.trim().length >= 8) &&
    (kind !== 'words' || list.length > 0);

  const send = async () => {
    setSending(true);
    setErrorMsg(null);
    try {
      await giveHomework(props.token, props.groupId, { task, note: note.trim(), dueDate });
      triggerHaptic('success');
      props.onGiven();
    } catch (err) {
      setErrorMsg(errorText(err, t));
      setSending(false);
    }
  };

  return (
    <Sheet title={t.homeworkGive} closeLabel={t.close} onClose={props.onClose}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          if (isReady && !sending) void send();
        }}
      >
        <div className="field">
          {t.homeworkKind}
          <Segmented
            label={t.homeworkKind}
            layout="wrap"
            value={kind}
            onChange={setKind}
            options={[
              { value: 'speak', label: t.hwSpeak },
              { value: 'scene', label: t.hwScene },
              { value: 'words', label: t.hwWords },
              { value: 'sound', label: t.hwSound },
              { value: 'exam', label: t.hwExam },
            ]}
          />
        </div>
        {kind === 'speak' && (
          <label className="field">
            {t.hwQuestion}
            <textarea
              lang="en"
              rows={2}
              maxLength={300}
              value={question}
              placeholder={t.hwQuestionPlaceholder}
              onChange={(e) => setQuestion(e.target.value)}
            />
          </label>
        )}
        {kind === 'words' && (
          <label className="field">
            {t.hwWordsLabel}
            <textarea
              lang="en"
              rows={5}
              value={words}
              placeholder={'reliable\nlook forward to'}
              onChange={(e) => setWords(e.target.value)}
            />
          </label>
        )}
        {kind === 'scene' && (
          <label className="field">
            {t.hwScene}
            <select value={slug} onChange={(e) => setSlug(e.target.value)}>
              {scenes.map((scene) => (
                <option key={scene.slug} value={scene.slug}>
                  {scene.titleJson[uiLang]}
                </option>
              ))}
            </select>
          </label>
        )}
        {kind === 'sound' && (
          <label className="field">
            {t.hwSound}
            <select value={ruleId} onChange={(e) => setRuleId(Number(e.target.value))}>
              {props.rules.map((rule) => (
                <option key={rule.id} value={rule.id}>
                  {`${rule.ipa} · ${soundName(rule.title[uiLang])}`}
                </option>
              ))}
            </select>
          </label>
        )}
        {kind === 'exam' && (
          <Segmented
            label={t.hwExam}
            value={exam}
            onChange={setExam}
            options={[
              { value: 'MULTILEVEL', label: t.examCertificate },
              { value: 'IELTS', label: t.examIelts },
            ]}
          />
        )}
        <label className="field">
          {t.hwDue}
          <input
            type="date"
            min={inDays(0)}
            max={inDays(120)}
            value={dueDate}
            onChange={(e) => setDueDate(e.target.value)}
          />
        </label>
        <label className="field">
          {t.hwNote}
          <input
            type="text"
            value={note}
            maxLength={300}
            onChange={(e) => setNote(e.target.value)}
          />
        </label>
        {errorMsg && (
          <p className="note bad" role="alert">
            {errorMsg}
          </p>
        )}
        <button type="submit" className="btn primary block" disabled={!isReady || sending}>
          {sending && <span className="spinner" />}
          {t.hwSend}
        </button>
      </form>
    </Sheet>
  );
}

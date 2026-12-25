import type { TranslationPack } from '../i18n/translations.ts';
import { isOpenHomework, thingOfHomework } from '../lib/homework.ts';
import { nearDayText } from '../lib/profileHelpers.ts';
import type { HomeworkItem, ScenarioItem, UiLang } from '../types.ts';
import { Icon } from './Icon.tsx';
import { Model } from './Model.tsx';

/** Homework of the student's groups: what is still to do first, then what was marked. */
export function HomeworkList(props: {
  homework: HomeworkItem[];
  scenarios: ScenarioItem[];
  t: TranslationPack;
  uiLang: UiLang;
  onOpen: (item: HomeworkItem) => void;
}) {
  const { t } = props;
  if (props.homework.length === 0) return null;
  const sorted = [...props.homework].sort(
    (a, b) => Number(isOpenHomework(b)) - Number(isOpenHomework(a)),
  );
  return (
    <section className="section">
      <h2>{t.homeworkTitle}</h2>
      <div className="rows">
        {sorted.map((item) => (
          <button
            key={item.id}
            type="button"
            className={isOpenHomework(item) ? 'row' : 'row is-done'}
            onClick={() => props.onOpen(item)}
          >
            <span className="plan-thing">
              <Model subject={thingOfHomework(item.task, props.scenarios)} />
            </span>
            <span className="row-main">
              <strong>{item.title}</strong>
              <span>
                {item.teacherName} ·{' '}
                {item.isLate ? t.hwLate : t.hwDueBy(nearDayText(item.dueDate, props.uiLang))}
              </span>
            </span>
            {item.result ? <b className="mark num">{item.result.score}</b> : <Icon name="right" />}
          </button>
        ))}
      </div>
    </section>
  );
}

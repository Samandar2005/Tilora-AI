import { useId } from 'react';
import type { TranslationPack } from '../i18n/translations.ts';
import { weekdayText } from '../lib/profileHelpers.ts';
import type { UiLang, WeekReport } from '../types.ts';

const minutes = (seconds: number) => Math.round(seconds / 60);

/** The learner's week: how long they spoke each day, next to the week before. */
export function WeekCard({
  week,
  uiLang,
  t,
}: {
  week: WeekReport;
  uiLang: UiLang;
  t: TranslationPack;
}) {
  const titleId = useId();
  const most = Math.max(60, ...week.days.map((day) => day.seconds));
  const more = minutes(week.seconds) - minutes(week.secondsBefore);
  const facts: Array<[string, string]> = [
    [t.weekWords, String(week.wordsReviewed)],
    [t.weekMistakes, String(week.mistakesReviewed)],
    ...(week.clarityPct === null
      ? []
      : ([
          [
            t.statClarity,
            `${week.clarityPct}%${
              week.clarityBefore === null || week.clarityBefore === week.clarityPct
                ? ''
                : ` (${week.clarityPct > week.clarityBefore ? '+' : '−'}${Math.abs(week.clarityPct - week.clarityBefore)})`
            }`,
          ],
        ] as Array<[string, string]>)),
  ];
  return (
    <section className="block week" aria-labelledby={titleId}>
      <div className="block-top">
        <h2 id={titleId}>{t.weekTitle}</h2>
        <span className="small muted">{t.weekActive(week.activeDays)}</span>
      </div>
      <p className="week-sum">
        <strong className="num">{minutes(week.seconds)}</strong> {t.weekMinutes}
        {week.secondsBefore > 0 && more !== 0 && (
          <span className="small muted">{more > 0 ? t.weekMore(more) : t.weekLess(-more)}</span>
        )}
      </p>
      <ol className="week-bars">
        {week.days.map((day, i) => (
          <li
            key={day.dateKey}
            tabIndex={0}
            className={i === week.days.length - 1 ? 'today' : undefined}
            aria-label={`${weekdayText(day.dateKey, uiLang, 'long')}: ${minutes(day.seconds)} ${t.weekMinutes}`}
          >
            <b className="num" aria-hidden="true">
              {day.seconds > 0 ? Math.max(1, minutes(day.seconds)) : 0}
            </b>
            <i
              style={{
                height: `${Math.max(day.seconds > 0 ? 7 : 2.5, (day.seconds / most) * 100)}%`,
              }}
            />
            <span aria-hidden="true">{weekdayText(day.dateKey, uiLang, 'short')}</span>
          </li>
        ))}
      </ol>
      <dl className="week-facts">
        {facts.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd className="num">{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

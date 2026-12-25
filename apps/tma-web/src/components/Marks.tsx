import type { TranslationPack } from '../i18n/translations.ts';
import type { SpokenHomework } from '../types.ts';
import '../teacher.css';

/** Content, grammar and words out of ten, and how clear the voice was if it was heard. */
export function Marks(props: { detail: SpokenHomework; t: TranslationPack }) {
  const { detail, t } = props;
  const { marks, clarityPct } = detail;
  return (
    <ul className="marks">
      {(
        [
          [t.hwContent, `${marks.content}/10`],
          [t.critGrammar, `${marks.grammar}/10`],
          [t.critVocabulary, `${marks.vocabulary}/10`],
          [t.studentClarity, clarityPct === null ? '–' : `${clarityPct}%`],
        ] as const
      ).map(([label, value]) => (
        <li key={label}>
          <b className="num">{value}</b>
          <span>{label}</span>
        </li>
      ))}
    </ul>
  );
}

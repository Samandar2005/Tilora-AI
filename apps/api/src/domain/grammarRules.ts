import type { UiLang } from './phonetics.js';

/** Something about English that is got wrong again and again until it has been practised. */
export interface GrammarRule {
  id: string;
  name: Record<UiLang, string>;
  /** For the AI: what it is about. */
  en: string;
  /** For a partner: a question whose answer needs it. */
  ask: string;
}

const rule = (id: string, name: [string, string, string, string], en: string, ask: string): GrammarRule => ({
  id,
  name: { uz_latn: name[0], uz_cyrl: name[1], ru: name[2], en: name[3] },
  en,
  ask,
}); // prettier-ignore

/** What speakers of Uzbek get wrong most often. A mistake that fits none of them has no rule. */
export const GRAMMAR_RULES: readonly GrammarRule[] = [
  rule('past_simple', ['O‘tgan zamon', 'Ўтган замон', 'Прошедшее время', 'Past simple'],
    'the past simple (went, did, was)', 'what they did yesterday, last weekend or as a child'),
  rule('present_perfect', ['have/has done shakli', 'have/has done шакли', 'Форма have/has done', 'Present perfect'],
    'the present perfect (have been, has done)', 'what they have ever or never done or seen, or how long they have done something'),
  rule('third_person', ['he/she/it bilan -s', 'he/she/it билан -s', '-s после he/she/it', '-s after he, she, it'],
    'the -s after he, she and it (she works, he doesn’t)', 'what a friend or somebody in their family does every day'),
  rule('continuous', ['am/is/are doing shakli', 'am/is/are doing шакли', 'Форма am/is/are doing', 'am/is/are doing'],
    'the present continuous (I am working on)', 'what is going on around them now, or what they are busy with these days'),
  rule('future', ['Kelasi zamon', 'Келаси замон', 'Будущее время', 'The future'],
    'talking about the future (will, going to)', 'their plans for the weekend or for next year'),
  rule('be', ['am/is/are tushib qolishi', 'am/is/are тушиб қолиши', 'Пропуск am/is/are', 'Missing am, is, are'],
    'the verb be, which has no counterpart in Uzbek (she is tired, it was cold)', 'what somebody or something is like, or how they feel'),
  rule('articles', ['a/an va the', 'a/an ва the', 'Артикли a/an и the', 'a, an and the'],
    'the articles a, an and the', 'to describe a place or a thing they own'),
  rule('plural', ['Ko‘plik shakli', 'Кўплик шакли', 'Множественное число', 'Plurals'],
    'plural and uncountable nouns (two books, much money)', 'how many or what kinds of things there are'),
  rule('prepositions', ['Predloglar (in, on, at, to)', 'Предлоглар (in, on, at, to)', 'Предлоги (in, on, at, to)', 'Prepositions'],
    'prepositions (on Monday, at work, to school)', 'when and where something happens'),
  rule('questions', ['Savol tuzish', 'Савол тузиш', 'Построение вопроса', 'Asking questions'],
    'the word order of questions (Where do you live?)', 'what they would like to know about you: invite them to ask you'),
  rule('negation', ['Inkor: don’t, didn’t', 'Инкор: don’t, didn’t', 'Отрицание: don’t, didn’t', 'Negatives'],
    'negatives (I don’t like, he didn’t come)', 'something they do not like or did not manage to do'),
  rule('modals', ['can, must, should dan keyin', 'can, must, should дан кейин', 'После can, must, should', 'After can, must, should'],
    'modal verbs with the plain verb (can swim, should go)', 'what somebody can, must or should do'),
  rule('verb_forms', ['to do yoki doing', 'to do ёки doing', 'to do или doing', 'to do or doing'],
    'to do or doing after another verb (enjoy reading, want to go)', 'what they enjoy, want, hope or have decided to do'),
  rule('comparison', ['Qiyoslash', 'Қиёслаш', 'Сравнение', 'Comparing'],
    'comparing (bigger, more interesting, the best)', 'to compare two places, two people or two times'),
  rule('conditionals', ['if bilan gaplar', 'if билан гаплар', 'Предложения с if', 'Sentences with if'],
    'sentences with if (if I had time, I would)', 'what they would do in a situation you make up'),
  rule('he_she', ['he va she', 'he ва she', 'he и she', 'he and she'],
    'he and she, his and her (Uzbek has one word for both)', 'about a brother, a sister, a friend or a teacher'),
  rule('subject', ['Ega tushib qolishi', 'Эга тушиб қолиши', 'Пропуск подлежащего', 'Missing subject'],
    'a subject in every sentence (it is cold, I like it)', 'about the weather, the time or something that happened'),
  rule('word_order', ['So‘z tartibi', 'Сўз тартиби', 'Порядок слов', 'Word order'],
    'the order of words (I like football very much)', 'what they like, and how often they do it'),
  rule('word_choice', ['So‘z tanlash', 'Сўз танлаш', 'Выбор слова', 'Choice of words'],
    'the right word or the usual combination of words', ''),
]; // prettier-ignore

export const ruleOf = (id: string | null | undefined): GrammarRule | undefined =>
  GRAMMAR_RULES.find((item) => item.id === id);

/** For every prompt that asks for mistakes. */
export const RULE_FIELD = `"rule" is the id of what went wrong, one of ${GRAMMAR_RULES.map((item) => item.id).join(', ')}; "" if none fits.`;

import type { SessionMode } from '@prisma/client';
import type { UiLang } from './phonetics.js';
import type { Speaker } from './voices.js';

type Texts = Record<UiLang, string>;

/** A scene as the catalogue in the database has it. */
export interface ScenarioRecord {
  slug: string;
  mode: SessionMode;
  cefrTarget: string;
  isFreeTier: boolean;
  sortOrder: number;
  titleJson: Record<string, string>;
  descriptionJson: Record<string, string>;
  personaPrompt: string;
  missionTasks: string;
}

/** Something the learner should get done in the talk, checkable from their own words. */
export interface SceneGoal {
  id: string;
  /** For the partner. */
  en: string;
  /** For the learner. */
  text: Texts;
}

export interface ScenePhrase {
  english: string;
  meaning: Texts;
}

export interface SceneDetails {
  /** Whose voice the other person has. */
  speaker: Speaker;
  /** The first thing the other person says. */
  opening: string;
  goals: SceneGoal[];
  phrases: ScenePhrase[];
}

export type Scene = ScenarioRecord &
  SceneDetails & {
    /** The 3D thing on its card; without one the app chooses it. */
    thing: string | null;
    isOwn: boolean;
  };

/** Things an own scene can be shown with. */
export const SCENE_THINGS = [
  'laptop',
  'coins',
  'phone',
  'plane',
  'passport',
  'key',
  'bag',
  'medicine',
  'piyola',
  'truck',
  'warehouse',
  'registan',
  'cap',
  'notebook',
  'headset',
  'scales',
  'bubbles',
] as const;
export type SceneThing = (typeof SCENE_THINGS)[number];

/** A scene the AI made out of what the learner wrote. Its texts are in the learner's language. */
export interface OwnScene {
  title: string;
  situation: string;
  /** Who the AI plays, for the AI. */
  role: string;
  speaker: Speaker;
  thing: SceneThing;
  cefr: string;
  opening: string;
  goals: Array<{ id: string; en: string; text: string }>;
  phrases: Array<{ english: string; meaning: string }>;
}

export interface OwnSceneRecord {
  id: string;
  /** What the learner wrote. */
  request: string;
  scene: OwnScene;
  createdAt: string;
}

const OWN = 'own:';
export const ownSceneId = (slug: string): string | null =>
  slug.startsWith(OWN) ? slug.slice(OWN.length) : null;

const everywhere = (text: string): Texts => ({ uz_latn: text, uz_cyrl: text, ru: text, en: text });

export function sceneOfOwn({ id, scene }: OwnSceneRecord): Scene {
  return {
    slug: `${OWN}${id}`,
    mode: 'ROLEPLAY',
    cefrTarget: scene.cefr,
    isFreeTier: true,
    sortOrder: 0,
    titleJson: everywhere(scene.title),
    descriptionJson: everywhere(scene.situation),
    personaPrompt: scene.role,
    missionTasks: scene.goals.map((goal) => goal.en).join('; '),
    speaker: scene.speaker,
    opening: scene.opening,
    goals: scene.goals.map((goal) => ({ ...goal, text: everywhere(goal.text) })),
    phrases: scene.phrases.map((phrase) => ({ ...phrase, meaning: everywhere(phrase.meaning) })),
    thing: scene.thing,
    isOwn: true,
  };
}

export const sceneOfCatalog = (scenario: ScenarioRecord): Scene => ({
  ...scenario,
  ...(SCENE_DETAILS[scenario.slug] ?? {
    speaker: 'woman',
    opening: 'Hi! How can I help you?',
    goals: [],
    phrases: [],
  }),
  thing: null,
  isOwn: false,
});

/** Goals reached so far: what was reached stays reached, and only goals of this scene count. */
export function reachedGoals(
  scene: Pick<Scene, 'goals'>,
  before: readonly string[],
  now: unknown,
): string[] {
  const told = Array.isArray(now) ? now.map(String) : [];
  return scene.goals
    .map((goal) => goal.id)
    .filter((id) => before.includes(id) || told.includes(id));
}

const goal = (n: number, en: string, uz_latn: string, uz_cyrl: string, ru: string, own: string): SceneGoal => ({
  id: `g${n}`,
  en,
  text: { uz_latn, uz_cyrl, ru, en: own },
}); // prettier-ignore
const phrase = (english: string, uz_latn: string, uz_cyrl: string, ru: string, en: string): ScenePhrase => ({
  english,
  meaning: { uz_latn, uz_cyrl, ru, en },
}); // prettier-ignore

/** What the scenes of the catalogue have besides their text. Exam parts have no goals. */
export const SCENE_DETAILS: Record<string, SceneDetails> = {
  'ielts-part1-hometown': {
    speaker: 'woman2',
    opening:
      'Good afternoon. In this part I would like to ask you some questions about yourself. Where are you from?',
    goals: [],
    phrases: [],
  },
  'ielts-part2-cuecard-tech': {
    speaker: 'man4',
    opening:
      'I would like you to describe a piece of technology that is important to you. Say what it is, how you use it, and why it matters. Please begin.',
    goals: [],
    phrases: [],
  },
  'ielts-part3-education': {
    speaker: 'woman2',
    opening:
      'Let us talk about education in general. How do you think artificial intelligence will change universities?',
    goals: [],
    phrases: [],
  },
  'dtm-b2-picture-city': {
    speaker: 'man',
    opening: 'Hello. I will ask you some short questions. Do you prefer living in a city or in a village, and why?',
    goals: [],
    phrases: [],
  }, // prettier-ignore
  'dtm-c1-problem-monologue': {
    speaker: 'man3',
    opening:
      'Some people think that teachers should earn more only after passing an exam. What are the arguments for and against this?',
    goals: [],
    phrases: [],
  },
  'dispatch-rate-negotiation': {
    speaker: 'man',
    opening: 'TQL, this is Mike. You are calling about the Dallas to Atlanta load, right?',
    goals: [
      goal(1, 'asks how heavy the load is or what is in it', 'Yuk nima va qancha og‘irligini so‘rang', 'Юк нима ва қанча оғирлигини сўранг', 'Узнайте, что за груз и сколько он весит', 'Find out what the load is and its weight'),
      goal(2, 'asks when the load is picked up or delivered', 'Yukni olish yoki yetkazish vaqtini aniqlang', 'Юкни олиш ёки етказиш вақтини аниқланг', 'Уточните время загрузки или доставки', 'Ask about the pickup or delivery time'),
      goal(3, 'asks for more money than was offered and gives a reason', 'Ko‘proq narx so‘rang va sababini ayting', 'Кўпроқ нарх сўранг ва сабабини айтинг', 'Попросите ставку выше и объясните почему', 'Ask for a higher rate and say why'),
      goal(4, 'agrees on a final rate', 'Yakuniy narxga kelishing', 'Якуний нархга келишинг', 'Договоритесь об окончательной ставке', 'Agree on the final rate'),
    ],
    phrases: [
      phrase('What does it pay?', 'Buning uchun qancha to‘laysiz?', 'Бунинг учун қанча тўлайсиз?', 'Сколько вы за это платите?', 'asking for the rate'),
      phrase('Can you do any better?', 'Biroz oshira olasizmi?', 'Бироз ошира оласизми?', 'Можете предложить больше?', 'asking for more'),
      phrase('pickup appointment', 'yukni olish vaqti', 'юкни олиш вақти', 'время загрузки', 'the agreed loading time'),
      phrase('Send me the rate con.', 'Narx tasdig‘ini yuboring.', 'Нарх тасдиғини юборинг.', 'Пришлите подтверждение ставки.', 'asking for the written rate'),
    ],
  }, // prettier-ignore
  'dispatch-detention-layover': {
    speaker: 'woman2',
    opening: 'This is Karen in accounting. I see your truck is still at the warehouse. What is going on?',
    goals: [
      goal(1, 'says when the driver arrived or how long the driver has waited', 'Haydovchi qachondan beri kutayotganini ayting', 'Ҳайдовчи қачондан бери кутаётганини айтинг', 'Скажите, сколько ждёт водитель', 'Say how long the driver has waited'),
      goal(2, 'asks to be paid for the waiting time', 'Kutish uchun haq so‘rang', 'Кутиш учун ҳақ сўранг', 'Попросите оплату за простой', 'Ask to be paid for the waiting'),
      goal(3, 'asks for a written confirmation', 'Yozma tasdiq oling', 'Ёзма тасдиқ олинг', 'Получите письменное подтверждение', 'Get it confirmed in writing'),
    ],
    phrases: [
      phrase('My driver has been waiting for five hours.', 'Haydovchim besh soatdan beri kutyapti.', 'Ҳайдовчим беш соатдан бери кутяпти.', 'Мой водитель ждёт уже пять часов.', 'saying how long it takes'),
      phrase('detention pay', 'kutish uchun haq', 'кутиш учун ҳақ', 'оплата за простой', 'money for waiting'),
      phrase('He checked in at nine.', 'U to‘qqizda ro‘yxatdan o‘tgan.', 'У тўққизда рўйхатдан ўтган.', 'Он отметился в девять.', 'giving the arrival time'),
      phrase('Could you put that in writing?', 'Buni yozma yubora olasizmi?', 'Буни ёзма юбора оласизми?', 'Можете подтвердить письменно?', 'asking for a document'),
    ],
  }, // prettier-ignore
  'dispatch-dot-breakdown': {
    speaker: 'man2',
    opening: 'Hey, dispatch? I just blew a tire on I-40 and I am stuck on the shoulder. What do I do?',
    goals: [
      goal(1, 'finds out where exactly the driver is', 'Haydovchi aynan qayerdaligini bilib oling', 'Ҳайдовчи айнан қаердалигини билиб олинг', 'Узнайте, где именно водитель', 'Find out where exactly the driver is'),
      goal(2, 'makes sure the driver is safe', 'U xavfsiz joydaligiga ishonch hosil qiling', 'У хавфсиз жойдалигига ишонч ҳосил қилинг', 'Убедитесь, что он в безопасности', 'Make sure the driver is safe'),
      goal(3, 'promises road service and says when it comes', 'Usta yuboring va qachon borishini ayting', 'Уста юборинг ва қачон боришини айтинг', 'Вызовите помощь и скажите, когда она приедет', 'Send help and say when it comes'),
    ],
    phrases: [
      phrase('What is your mile marker?', 'Qaysi mil belgisidasiz?', 'Қайси миль белгисидасиз?', 'Какой у вас километровый знак?', 'asking for the exact place'),
      phrase('Are you in a safe spot?', 'Xavfsiz joydamisiz?', 'Хавфсиз жойдамисиз?', 'Вы в безопасном месте?', 'checking on somebody'),
      phrase('I am sending road service.', 'Yo‘l ustasini yuboryapman.', 'Йўл устасини юборяпман.', 'Я отправляю техпомощь.', 'promising help'),
      phrase('They will be there in an hour.', 'Ular bir soatda yetib boradi.', 'Улар бир соатда етиб боради.', 'Они будут через час.', 'saying when'),
    ],
  }, // prettier-ignore
  'visa-us-f1-student': {
    speaker: 'man3',
    opening: 'Good morning. Your passport, please. Why do you want to study in the United States?',
    goals: [
      goal(1, 'explains why this university or programme', 'Nega aynan shu universitetni tanlaganingizni ayting', 'Нега айнан шу университетни танлаганингизни айтинг', 'Объясните, почему этот университет', 'Explain why this university'),
      goal(2, 'says who pays for the studies', 'O‘qish pulini kim to‘lashini ayting', 'Ўқиш пулини ким тўлашини айтинг', 'Скажите, кто платит за учёбу', 'Say who pays for your studies'),
      goal(3, 'explains the plan to come back home', 'Qaytib kelish rejangizni tushuntiring', 'Қайтиб келиш режангизни тушунтиринг', 'Объясните, почему вернётесь домой', 'Explain why you will come back'),
    ],
    phrases: [
      phrase('I was accepted to', 'Men … ga qabul qilindim', 'Мен … га қабул қилиндим', 'Меня приняли в', 'naming the university'),
      phrase('My parents are paying for it.', 'Pulini ota-onam to‘laydi.', 'Пулини ота-онам тўлайди.', 'Платят мои родители.', 'saying who pays'),
      phrase('scholarship', 'stipendiya, grant', 'стипендия, грант', 'стипендия', 'money from the university'),
      phrase('After graduation I plan to return.', 'O‘qishni bitirgach, qaytmoqchiman.', 'Ўқишни битиргач, қайтмоқчиман.', 'После учёбы я планирую вернуться.', 'your plan for later'),
    ],
  }, // prettier-ignore
  'visa-us-j1-wat': {
    speaker: 'woman4',
    opening: 'Hi there. So you want to spend the summer in the States. Where are you going to work?',
    goals: [
      goal(1, 'says where and what the job is', 'Qayerda va kim bo‘lib ishlashingizni ayting', 'Қаерда ва ким бўлиб ишлашингизни айтинг', 'Скажите, где и кем будете работать', 'Say where you will work and as what'),
      goal(2, 'says where they are going to live', 'Qayerda yashashingizni ayting', 'Қаерда яшашингизни айтинг', 'Скажите, где будете жить', 'Say where you will live'),
      goal(3, 'explains that they will come back to finish their studies', 'O‘qishga qaytishingizni tushuntiring', 'Ўқишга қайтишингизни тушунтиринг', 'Объясните, что вернётесь к учёбе', 'Explain that you will return to your studies'),
    ],
    phrases: [
      phrase('My employer is', 'Ish beruvchim', 'Иш берувчим', 'Мой работодатель', 'naming the company'),
      phrase('I will be staying in', 'Men … da yashayman', 'Мен … да яшайман', 'Я буду жить в', 'saying where you live'),
      phrase('summer job', 'yozgi ish', 'ёзги иш', 'летняя работа', 'work for the holidays'),
      phrase('I have one more year at university.', 'O‘qishim yana bir yil bor.', 'Ўқишим яна бир йил бор.', 'Мне ещё год учиться.', 'a reason to come back'),
    ],
  }, // prettier-ignore
  'it-swe-interview': {
    speaker: 'woman4',
    opening: 'Thanks for joining the call. I am Rachel, the engineering manager. Could you tell me about a project you are proud of?',
    goals: [
      goal(1, 'describes a project and their own part in it', 'Loyihani va undagi o‘z ishingizni aytib bering', 'Лойиҳани ва ундаги ўз ишингизни айтиб беринг', 'Расскажите о проекте и своей роли', 'Describe a project and your part in it'),
      goal(2, 'explains a technical decision and what spoke against it', 'Bitta texnik qarorni asoslang', 'Битта техник қарорни асосланг', 'Обоснуйте одно техническое решение', 'Give reasons for a technical decision'),
      goal(3, 'tells about a problem and how it was solved', 'Muammo va uning yechimini ayting', 'Муаммо ва унинг ечимини айтинг', 'Расскажите о проблеме и её решении', 'Tell about a problem you solved'),
      goal(4, 'asks the interviewer a question', 'Suhbatdoshga savol bering', 'Суҳбатдошга савол беринг', 'Задайте вопрос собеседнику', 'Ask the interviewer something'),
    ],
    phrases: [
      phrase('I was responsible for', 'Men … uchun javobgar edim', 'Мен … учун жавобгар эдим', 'Я отвечал(а) за', 'saying what your job was'),
      phrase('The trade-off was', 'Buning evaziga', 'Бунинг эвазига', 'Компромисс был в том, что', 'what you gave up for it'),
      phrase('We ended up with', 'Oxiri … ga keldik', 'Охири … га келдик', 'В итоге мы пришли к', 'telling the result'),
      phrase('What does the team look like?', 'Jamoada kimlar bor?', 'Жамоада кимлар бор?', 'Как устроена команда?', 'a question to ask'),
    ],
  }, // prettier-ignore
  'it-upwork-client-pricing': {
    speaker: 'man',
    opening: 'Hi, I am Jason from Austin. I liked your proposal. So, can you build our booking app in three weeks?',
    goals: [
      goal(1, 'asks what exactly the client needs', 'Mijozga aynan nima kerakligini so‘rang', 'Мижозга айнан нима кераклигини сўранг', 'Узнайте, что именно нужно клиенту', 'Ask what exactly the client needs'),
      goal(2, 'gives their own deadline with a reason', 'O‘z muddatingizni sababi bilan ayting', 'Ўз муддатингизни сабаби билан айтинг', 'Назовите свой срок и объясните его', 'Give your own deadline and a reason'),
      goal(3, 'names a price and defends it', 'Narx ayting va uni asoslang', 'Нарх айтинг ва уни асосланг', 'Назовите цену и обоснуйте её', 'Name a price and defend it'),
      goal(4, 'agrees on the next step', 'Keyingi qadamga kelishing', 'Кейинги қадамга келишинг', 'Договоритесь о следующем шаге', 'Agree on the next step'),
    ],
    phrases: [
      phrase('Could you tell me more about', '… haqida ko‘proq ayta olasizmi', '… ҳақида кўпроқ айта оласизми', 'Расскажите подробнее о', 'asking for details'),
      phrase('That would take about', 'Bunga taxminan … ketadi', 'Бунга тахминан … кетади', 'Это займёт около', 'giving a deadline'),
      phrase('My rate is', 'Mening narxim', 'Менинг нархим', 'Моя ставка', 'naming your price'),
      phrase('Shall we start with a small milestone?', 'Kichik bosqichdan boshlaymizmi?', 'Кичик босқичдан бошлаймизми?', 'Начнём с небольшого этапа?', 'suggesting a first step'),
    ],
  }, // prettier-ignore
  'tourism-samarkand-guide': {
    speaker: 'woman3',
    opening: 'Excuse me! It is my first day in Samarkand. What should I see first, and how do I get there?',
    goals: [
      goal(1, 'recommends a place and says why', 'Bitta joyni tavsiya qiling va sababini ayting', 'Битта жойни тавсия қилинг ва сабабини айтинг', 'Посоветуйте место и скажите почему', 'Recommend a place and say why'),
      goal(2, 'explains how to get there', 'U yerga qanday borishni tushuntiring', 'У ерга қандай боришни тушунтиринг', 'Объясните, как туда добраться', 'Explain how to get there'),
      goal(3, 'recommends something to eat', 'Milliy taomdan tavsiya qiling', 'Миллий таомдан тавсия қилинг', 'Посоветуйте местное блюдо', 'Recommend something to eat'),
    ],
    phrases: [
      phrase('It is about a ten-minute walk.', 'Piyoda o‘n daqiqalik yo‘l.', 'Пиёда ўн дақиқалик йўл.', 'Это минут десять пешком.', 'saying how far it is'),
      phrase('You cannot miss it.', 'Adashib ketmaysiz.', 'Адашиб кетмайсиз.', 'Вы его точно заметите.', 'it is easy to find'),
      phrase('It was built in', 'U … da qurilgan', 'У … да қурилган', 'Его построили в', 'telling its age'),
      phrase('You should try', '… ni tatib ko‘ring', '… ни татиб кўринг', 'Попробуйте', 'recommending food'),
    ],
  }, // prettier-ignore
  'free-talk-daily': {
    speaker: 'woman',
    opening: 'Hey! How has your day been so far?',
    goals: [
      goal(1, 'tells about something that happened today', 'Bugun bo‘lgan bir voqeani aytib bering', 'Бугун бўлган бир воқеани айтиб беринг', 'Расскажите о чём-то из сегодняшнего дня', 'Tell about something from today'),
      goal(2, 'tells about a plan for the next days', 'Yaqin kunlardagi rejangizni ayting', 'Яқин кунлардаги режангизни айтинг', 'Расскажите о планах на ближайшие дни', 'Tell about a plan for the next days'),
      goal(3, 'asks the partner a question', 'Suhbatdoshga ham savol bering', 'Суҳбатдошга ҳам савол беринг', 'Задайте вопрос собеседнику', 'Ask your partner something, too'),
    ],
    phrases: [
      phrase('How about you?', 'Sizda-chi?', 'Сизда-чи?', 'А у вас?', 'asking back'),
      phrase('I have been busy with', 'Men … bilan band edim', 'Мен … билан банд эдим', 'Я был(а) занят(а)', 'what took your time'),
      phrase('I am looking forward to', 'Men … ni kutyapman', 'Мен … ни кутяпман', 'Я с нетерпением жду', 'something nice to come'),
      phrase('To be honest,', 'Rostini aytsam,', 'Ростини айтсам,', 'Честно говоря,', 'before an honest opinion'),
    ],
  }, // prettier-ignore
};

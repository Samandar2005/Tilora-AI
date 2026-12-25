import '../domain/models/phonetic_rule.dart';

/// Every text the learner can see, in all four interface languages.
///
/// The constructor takes all four on purpose: a text cannot be added without its translations.
/// `{name}` marks a value filled in by [AppStrings.call].
enum Tr {
  // Shared
  retry('Qayta urinish', 'Қайта уриниш', 'Попробовать ещё раз', 'Try again'),
  cancel('Bekor qilish', 'Бекор қилиш', 'Отмена', 'Cancel'),
  send('Yuborish', 'Юбориш', 'Отправить', 'Send'),
  slogan(
    'Inglizcha erkin va aniq gapiring',
    'Инглизча эркин ва аниқ гапиринг',
    'Говорите по-английски свободно и чётко',
    'Speak English freely and clearly',
  ),
  close('Yopish', 'Ёпиш', 'Закрыть', 'Close'),
  listen('Eshitish', 'Эшитиш', 'Прослушать', 'Listen'),
  listenSlow('Sekin eshitish', 'Секин эшитиш', 'Прослушать медленно', 'Listen slowly'),

  // Navigation
  tabToday('Bugun', 'Бугун', 'Сегодня', 'Today'),
  tabTalk('Suhbat', 'Суҳбат', 'Разговор', 'Talk'),
  tabWords('So‘zlar', 'Сўзлар', 'Слова', 'Words'),
  tabSounds('Talaffuz', 'Талаффуз', 'Звуки', 'Sounds'),
  tabScenes('Vaziyatlar', 'Вазиятлар', 'Ситуации', 'Scenes'),

  // Today
  streak('{n} kun ketma-ket', '{n} кун кетма-кет', 'Дней подряд: {n}', '{n}-day streak'),
  planWordsTodo(
    '{n} ta so‘z kutmoqda',
    '{n} та сўз кутмоқда',
    'Слов к повторению: {n}',
    'Words waiting: {n}',
  ),
  planMistakesTodo(
    '{n} ta xato kutmoqda',
    '{n} та хато кутмоқда',
    'Ошибок к повторению: {n}',
    'Mistakes waiting: {n}',
  ),
  planSoundTodo(
    '12 tovushdan birini mashq qiling',
    '12 товушдан бирини машқ қилинг',
    'Потренируйте один из 12 звуков',
    'Practise one of the 12 sounds',
  ),
  levelNext(
    '{level} gacha {n} ball',
    '{level} гача {n} балл',
    'До {level}: {n} б.',
    '{n} points to {level}',
  ),
  onWeb(
    'Saytda yoki Telegram ilovasida',
    'Сайтда ёки Telegram иловасида',
    'На сайте или в Telegram',
    'On the website or in Telegram',
  ),
  onlyOnWeb(
    'Bu qism hozircha saytda va Telegram ilovasida ishlaydi.',
    'Бу қисм ҳозирча сайтда ва Telegram иловасида ишлайди.',
    'Эта часть пока работает на сайте и в Telegram.',
    'For now this part works on the website and in Telegram.',
  ),
  offlineToday(
    'Internetsiz ham so‘zlarni takrorlash, tovushlar va imtihon mashqlari ishlaydi.',
    'Интернетсиз ҳам сўзларни такрорлаш, товушлар ва имтиҳон машқлари ишлайди.',
    'Без интернета можно повторять слова, смотреть звуки и делать экзаменационные задания.',
    'Without internet you can still review words, look at the sounds and do exam tasks.',
  ),
  hello('Salom, {name}', 'Салом, {name}', 'Привет, {name}', 'Hello, {name}'),
  streakNone('Bugun boshlang', 'Бугун бошланг', 'Начните сегодня', 'Start today'),
  heroNew(
    'Bugun nima haqida gaplashamiz?',
    'Бугун нима ҳақида гаплашамиз?',
    'О чём поговорим сегодня?',
    'What shall we talk about today?',
  ),
  heroResume(
    'Suhbat shu yerda to‘xtagan edi',
    'Суҳбат шу ерда тўхтаган эди',
    'Мы остановились здесь',
    'This is where we stopped',
  ),
  heroCta('Gapirish', 'Гапириш', 'Говорить', 'Speak'),
  planTitle('Bugungi reja', 'Бугунги режа', 'План на сегодня', 'Today’s plan'),
  planWords('So‘zlarni takrorlash', 'Сўзларни такрорлаш', 'Повторить слова', 'Review words'),
  planWordsDone(
    'Bugungi so‘zlar takrorlandi',
    'Бугунги сўзлар такрорланди',
    'Слова на сегодня повторены',
    'Today’s words are done',
  ),
  planTalk('Inglizcha suhbat', 'Инглизча суҳбат', 'Поговорить по-английски', 'Have a conversation'),
  planTalkTodo(
    'Kamida bitta fikr ayting',
    'Камида битта фикр айтинг',
    'Скажите хотя бы одну мысль',
    'Say at least one thought',
  ),
  planTalkDone(
    'Bugun gaplashdingiz',
    'Бугун гаплашдингиз',
    'Сегодня вы уже говорили',
    'You spoke today',
  ),
  planSound('Tovush mashqi', 'Товуш машқи', 'Отработать звук', 'Practise a sound'),
  planSoundWeak(
    'Eng zaif tovushingiz: {sound}',
    'Энг заиф товушингиз: {sound}',
    'Ваш слабый звук: {sound}',
    'Your weakest sound: {sound}',
  ),
  planSoundDone(
    'Bugungi tovush mashqi bajarildi',
    'Бугунги товуш машқи бажарилди',
    'Звук на сегодня отработан',
    'Today’s sound is done',
  ),
  planLevel(
    'Darajangizni aniqlash',
    'Даражангизни аниқлаш',
    'Определить ваш уровень',
    'Find your level',
  ),
  planLevelDone(
    'Darajangiz aniqlandi',
    'Даражангиз аниқланди',
    'Уровень определён',
    'Your level is set',
  ),
  planMistakes('Xatolarni tuzatish', 'Хатоларни тузатиш', 'Разобрать ошибки', 'Fix your mistakes'),
  planMistakesDone(
    'Bugungi xatolar takrorlandi',
    'Бугунги хатолар такрорланди',
    'Ошибки на сегодня разобраны',
    'Today’s mistakes are done',
  ),
  planExam('Sinov imtihoni', 'Синов имтиҳони', 'Пробный экзамен', 'Mock exam'),
  planExamDone('Bugun topshirildi', 'Бугун топширилди', 'Сдан сегодня', 'Done today'),
  levelTitle('Darajangiz', 'Даражангиз', 'Ваш уровень', 'Your level'),
  levelMax('Eng yuqori daraja', 'Энг юқори даража', 'Высший уровень', 'Top level reached'),

  // Conversation
  partnerTitle(
    'Kim bilan gaplashasiz?',
    'Ким билан гаплашасиз?',
    'С кем поговорим?',
    'Who would you like to talk to?',
  ),
  partnerBegin(
    '{name} gap boshlasin',
    '{name} гап бошласин',
    'Пусть начнёт {name}',
    'Let {name} begin',
  ),
  partnerOrSelf(
    'Yoki mikrofonni bosib, o‘zingiz boshlang',
    'Ёки микрофонни босиб, ўзингиз бошланг',
    'Или нажмите на микрофон и начните сами',
    'Or tap the microphone and begin yourself',
  ),
  talkGoOn(
    'Oxirgi suhbatni davom ettirish',
    'Охирги суҳбатни давом эттириш',
    'Продолжить последний разговор',
    'Go on with the last talk',
  ),
  topicTitle(
    'Nima haqida gaplashamiz?',
    'Нима ҳақида гаплашамиз?',
    'О чём поговорим?',
    'What shall we talk about?',
  ),
  topicDaily('Kundalik hayot', 'Кундалик ҳаёт', 'Повседневная жизнь', 'Everyday life'),
  topicIntroduction('Tanishuv', 'Танишув', 'Знакомство', 'Meeting people'),
  topicWork('Ish va IT', 'Иш ва IT', 'Работа и IT', 'Work and IT'),
  topicTravel('Sayohat va viza', 'Саёҳат ва виза', 'Поездки и виза', 'Travel and visa'),
  topicDispatch('US Dispatch', 'US Dispatch', 'US Dispatch', 'US Dispatch'),
  topicExam('IELTS va DTM', 'IELTS ва DTM', 'IELTS и DTM', 'IELTS and DTM'),
  newConversation('Yangi suhbat', 'Янги суҳбат', 'Новый разговор', 'New conversation'),
  micIdle(
    'Bosing va inglizcha gapiring',
    'Босинг ва инглизча гапиринг',
    'Нажмите и говорите по-английски',
    'Tap and speak English',
  ),
  micStarting(
    'Mikrofon yoqilmoqda',
    'Микрофон ёқилмоқда',
    'Включаю микрофон',
    'Turning the microphone on',
  ),
  micListening(
    'Eshityapman, bemalol gapiring',
    'Эшитяпман, бемалол гапиринг',
    'Слушаю, говорите спокойно',
    'Listening, take your time',
  ),
  micHearing(
    'Gapiryapsiz. To‘xtasangiz, o‘zi yuboriladi',
    'Гапиряпсиз. Тўхтасангиз, ўзи юборилади',
    'Говорите. Замолчите, и реплика уйдёт сама',
    'Keep going. It sends when you pause',
  ),
  thinking('O‘ylayapman', 'Ўйлаяпман', 'Думаю', 'Thinking'),
  playingPartner(
    'Suhbatdosh gapiryapti',
    'Суҳбатдош гапиряпти',
    'Собеседник говорит',
    'Your partner is speaking',
  ),
  micStart('Gapirishni boshlash', 'Гапиришни бошлаш', 'Начать говорить', 'Start speaking'),
  micFinish('Gapirib bo‘ldim', 'Гапириб бўлдим', 'Я закончил(а)', 'I’m done speaking'),
  typeInstead('Yozib yuborish', 'Ёзиб юбориш', 'Написать', 'Type instead'),
  speakInstead('Gapirishga o‘tish', 'Гапиришга ўтиш', 'Перейти к голосу', 'Speak instead'),
  typeHint('Inglizcha yozing', 'Инглизча ёзинг', 'Напишите по-английски', 'Type in English'),
  clearPercent('{pct}% tushunarli', '{pct}% тушунарли', 'Понятно на {pct}%', '{pct}% clear'),
  notRated(
    'Bu safar AI ovozingizni eshita olmadi, faqat so‘zlaringizni oldi. Shuning uchun talaffuz baholanmadi.',
    'Бу сафар AI овозингизни эшита олмади, фақат сўзларингизни олди. Шунинг учун талаффуз баҳоланмади.',
    'В этот раз AI не смог послушать ваш голос и получил только слова, поэтому произношение не оценено.',
    'This time the AI only got your words and couldn’t listen to your voice, so pronunciation was not rated.',
  ),
  feedback('Izoh', 'Изоҳ', 'Разбор', 'Feedback'),
  fixesTitle('Nimani tuzatish kerak', 'Нимани тузатиш керак', 'Что исправить', 'What to fix'),
  betterTitle(
    'Tabiiyroq aytilishi',
    'Табиийроқ айтилиши',
    'Как сказать естественнее',
    'A more natural way',
  ),
  repeatTitle('Qayta aytib ko‘ring', 'Қайта айтиб кўринг', 'Скажите ещё раз', 'Say it once more'),
  skip('O‘tkazib yuborish', 'Ўтказиб юбориш', 'Пропустить', 'Skip'),
  listenFeedback('Izohni eshitish', 'Изоҳни эшитиш', 'Прослушать разбор', 'Hear the feedback'),
  ideasTitle(
    'Shunday javob berishingiz mumkin',
    'Шундай жавоб беришингиз мумкин',
    'Можно ответить так',
    'You could answer like this',
  ),
  analysing('Tahlil qilinyapti', 'Таҳлил қилиняпти', 'Идёт разбор', 'Being checked'),
  mistakesHere('Xatolar', 'Хатолар', 'Ошибки', 'Mistakes'),
  why('Nega?', 'Нега?', 'Почему?', 'Why?'),
  keepWord('So‘zlarimga qo‘shish', 'Сўзларимга қўшиш', 'Добавить в мои слова', 'Add to my words'),
  keptWord('So‘zlaringizda bor', 'Сўзларингизда бор', 'Есть в ваших словах', 'In your words'),
  talkFinish('Yakunlash', 'Якунлаш', 'Завершить', 'Finish'),
  summaryTitle('Suhbat xulosasi', 'Суҳбат хулосаси', 'Итоги разговора', 'Talk summary'),
  summaryLoading(
    'Suhbatingiz ko‘rib chiqilmoqda',
    'Суҳбатингиз кўриб чиқилмоқда',
    'Просматриваем ваш разговор',
    'Looking back at your talk',
  ),
  summaryMistakes('Asosiy xatolar', 'Асосий хатолар', 'Главные ошибки', 'Main mistakes'),
  summaryNoMistakes(
    'Bu suhbatda jiddiy xato topilmadi.',
    'Бу суҳбатда жиддий хато топилмади.',
    'Серьёзных ошибок в этом разговоре нет.',
    'No serious mistakes in this talk.',
  ),
  summaryPhrases(
    'Shu suhbatga mos iboralar',
    'Шу суҳбатга мос иборалар',
    'Фразы для этого разговора',
    'Phrases for this talk',
  ),
  summaryNext('Keyingi qadam', 'Кейинги қадам', 'Следующий шаг', 'Next step'),

  // Words
  showAnswer('Javobni ko‘rish', 'Жавобни кўриш', 'Показать ответ', 'Show the answer'),
  gradeHard('Qiyin', 'Қийин', 'Трудно', 'Hard'),
  gradeGood('O‘rtacha', 'Ўртача', 'Нормально', 'OK'),
  gradeEasy('Oson', 'Осон', 'Легко', 'Easy'),
  reviewWords(
    '{n} ta so‘zni takrorlash vaqti keldi',
    '{n} та сўзни такрорлаш вақти келди',
    'Пора повторить слова: {n}',
    'Words to review: {n}',
  ),
  reviewMistakes(
    '{n} ta xatoni takrorlash vaqti keldi',
    '{n} та хатони такрорлаш вақти келди',
    'Пора повторить ошибки: {n}',
    'Mistakes to review: {n}',
  ),
  wordsReviewed(
    '{n} ta so‘z takrorlandi',
    '{n} та сўз такрорланди',
    'Повторено слов: {n}',
    'Words reviewed: {n}',
  ),
  mistakesReviewed(
    '{n} ta xato takrorlandi',
    '{n} та хато такрорланди',
    'Повторено ошибок: {n}',
    'Mistakes reviewed: {n}',
  ),
  reviewsWaiting(
    'Internet kelganda {n} ta natija saytdagi so‘zlaringizga ham o‘tadi.',
    'Интернет келганда {n} та натижа сайтдаги сўзларингизга ҳам ўтади.',
    'Когда появится интернет, результаты ({n}) перейдут и на сайт.',
    'Once you are online, {n} results will reach the website too.',
  ),
  starterHint(
    'Bular boshlash uchun so‘zlar. Akkauntga kirsangiz, shu yerda o‘z so‘zlaringiz chiqadi.',
    'Булар бошлаш учун сўзлар. Аккаунтга кирсангиз, шу ерда ўз сўзларингиз чиқади.',
    'Это слова для начала. Войдите в аккаунт, и здесь появятся ваши слова.',
    'These are words to start with. Sign in and your own words will be here.',
  ),
  wordAdded('“{word}” qo‘shildi', '“{word}” қўшилди', '«{word}» добавлено', '“{word}” added'),
  myWords('So‘zlar', 'Сўзлар', 'Слова', 'Words'),
  myMistakes('Xatolarim', 'Хатоларим', 'Мои ошибки', 'My mistakes'),
  reviewHint(
    'Javobni eslang, keyin qanchalik oson bo‘lganini belgilang.',
    'Жавобни эсланг, кейин қанчалик осон бўлганини белгиланг.',
    'Вспомните перевод, потом отметьте, насколько это было легко.',
    'Recall the meaning, then mark how easy it was.',
  ),
  reviewStart('Takrorlash', 'Такрорлаш', 'Повторить', 'Review'),
  reviewDoneHint(
    'Endi ularni suhbatda ishlatib ko‘ring, shunda yodda qoladi.',
    'Энди уларни суҳбатда ишлатиб кўринг, шунда ёдда қолади.',
    'Теперь используйте их в разговоре, так они запомнятся.',
    'Use them in a conversation now and they will stick.',
  ),
  reviewToTalk('Suhbatga o‘tish', 'Суҳбатга ўтиш', 'К разговору', 'Go to a conversation'),
  reviewNone(
    'Bugun takrorlanadigan so‘z qolmadi',
    'Бугун такрорланадиган сўз қолмади',
    'На сегодня повторять нечего',
    'Nothing left to review today',
  ),
  gradeAsk(
    'Eslash oson bo‘ldimi?',
    'Эслаш осон бўлдими?',
    'Легко вспомнили?',
    'Was it easy to recall?',
  ),
  inDays('{n} kundan keyin', '{n} кундан кейин', 'через {n} дн.', 'in {n} days'),
  filterToday('Bugungi', 'Бугунги', 'Сегодня', 'Today'),
  filterAll('Hammasi', 'Ҳаммаси', 'Все', 'All'),
  wordsEmpty(
    'Bu ro‘yxat hozircha bo‘sh',
    'Бу рўйхат ҳозирча бўш',
    'В этом списке пока пусто',
    'This list is empty for now',
  ),
  ownWordHint(
    'O‘z so‘zingiz, inglizcha',
    'Ўз сўзингиз, инглизча',
    'Своё слово на английском',
    'Your own word',
  ),
  ownWordAdd('Qo‘shish', 'Қўшиш', 'Добавить', 'Add'),
  ownWordKnown(
    'Bu so‘z ro‘yxatingizda bor.',
    'Бу сўз рўйхатингизда бор.',
    'Это слово уже в вашем списке.',
    'This word is already on your list.',
  ),
  mistakesHint(
    'To‘g‘risini ayting, keyin tekshiring.',
    'Тўғрисини айтинг, кейин текширинг.',
    'Скажите правильно, потом проверьте.',
    'Say it right, then check.',
  ),
  mistakesEmpty(
    'Hali xato yo‘q. Suhbat va imtihondagi xatolaringiz shu yerda yig‘iladi.',
    'Ҳали хато йўқ. Суҳбат ва имтиҳондаги хатоларингиз шу ерда йиғилади.',
    'Пока ошибок нет. Здесь появятся ошибки из разговоров и экзаменов.',
    'No mistakes yet. The ones from your talks and exams will be collected here.',
  ),
  mistakeAsk(
    'Buni qanday to‘g‘ri aytasiz?',
    'Буни қандай тўғри айтасиз?',
    'Как сказать это правильно?',
    'How do you say this right?',
  ),
  mistakeReveal(
    'To‘g‘risini ko‘rish',
    'Тўғрисини кўриш',
    'Показать правильный вариант',
    'Show the right one',
  ),
  mistakeRemove(
    'Bu xato emas, o‘chirish',
    'Бу хато эмас, ўчириш',
    'Это не ошибка, удалить',
    'Not a mistake, remove it',
  ),
  mistakesDoneHint(
    'Endi suhbatda to‘g‘ri variantini ishlating.',
    'Энди суҳбатда тўғри вариантини ишлатинг.',
    'Теперь используйте правильный вариант в разговоре.',
    'Now use the right version in a conversation.',
  ),

  // Sounds
  howToSay('Qanday aytiladi', 'Қандай айтилади', 'Как произносить', 'How to say it'),
  examples('Misollar', 'Мисоллар', 'Примеры', 'Examples'),
  sayYourself('O‘zingiz ayting', 'Ўзингиз айтинг', 'Скажите сами', 'Say it yourself'),
  askWords(
    'Shu so‘zlarni ketma-ket ayting. Tovush ajratilgan harflarda.',
    'Шу сўзларни кетма-кет айтинг. Товуш ажратилган ҳарфларда.',
    'Произнесите эти слова подряд. Звук в выделенных буквах.',
    'Say these words one after another. The sound is in the marked letters.',
  ),
  otherWords('Boshqa so‘zlar', 'Бошқа сўзлар', 'Другие слова', 'Other words'),
  soundGood(
    'Tovush aniq chiqdi.',
    'Товуш аниқ чиқди.',
    'Звук получился чётко.',
    'The sound came out clearly.',
  ),
  soundAlmost(
    'Yaxshi. Faqat “{word}” so‘zini yana mashq qiling.',
    'Яхши. Фақат “{word}” сўзини яна машқ қилинг.',
    'Хорошо. Только слово «{word}» повторите ещё.',
    'Good. Only “{word}” needs another try.',
  ),
  soundMore(
    'Tovush hali aniq emas. Namunani eshitib, yana ayting.',
    'Товуш ҳали аниқ эмас. Намунани эшитиб, яна айтинг.',
    'Звук пока нечёткий. Послушайте образец и скажите ещё раз.',
    'The sound is not clear yet. Listen to the sample and say it again.',
  ),
  heardInstead(
    '/{sound}/ eshitildi',
    '/{sound}/ эшитилди',
    'прозвучало /{sound}/',
    'heard as /{sound}/',
  ),
  soundsHint(
    'Tovushni bosing: qanday aytilishi va misollarni ko‘rasiz.',
    'Товушни босинг: қандай айтилиши ва мисолларни кўрасиз.',
    'Нажмите на звук: как его произносить и примеры.',
    'Tap a sound to see how to say it, with examples.',
  ),
  mistakeLabel('Ko‘p uchraydigan xato', 'Кўп учрайдиган хато', 'Частая ошибка', 'Common mistake'),

  // Scenes and exam tasks
  ownScenes('O‘z vaziyatlaringiz', 'Ўз вазиятларингиз', 'Ваши ситуации', 'Your own scenes'),
  drillsTitle('Imtihon mashqlari', 'Имтиҳон машқлари', 'Экзаменационные задания', 'Exam practice'),
  scenesHint(
    'Haqiqiy suhbatdan oldin shu yerda mashq qiling.',
    'Ҳақиқий суҳбатдан олдин шу ерда машқ қилинг.',
    'Потренируйтесь здесь перед настоящим разговором.',
    'Practise here before the real conversation.',
  ),
  groupDispatch('US Dispatch', 'US Dispatch', 'US Dispatch', 'US Dispatch'),
  groupVisa('Elchixona', 'Элчихона', 'Посольство', 'Embassy'),
  groupOther('Ish va hayot', 'Иш ва ҳаёт', 'Работа и жизнь', 'Work and life'),
  sceneGoals('Maqsadlar', 'Мақсадлар', 'Цели', 'Goals'),
  goalNext('Keyingi maqsad', 'Кейинги мақсад', 'Следующая цель', 'Next goal'),
  goalsReached(
    '{of} ta maqsaddan {n} tasi bajarildi',
    '{of} та мақсаддан {n} таси бажарилди',
    'Выполнено целей: {n} из {of}',
    '{n} of {of} goals reached',
  ),
  goalsAll(
    'Hamma maqsad bajarildi.',
    'Ҳамма мақсад бажарилди.',
    'Все цели выполнены.',
    'All goals reached.',
  ),
  scenePhrases('Foydali iboralar', 'Фойдали иборалар', 'Полезные фразы', 'Useful phrases'),
  sceneAgain('Qaytadan boshlash', 'Қайтадан бошлаш', 'Начать заново', 'Start again'),
  onlyPro(
    'Pro tarifda ochiladi',
    'Pro тарифда очилади',
    'Доступно в тарифе Pro',
    'Part of the Pro plan',
  ),
  drillPicture(
    'Rasmlarni solishtirish',
    'Расмларни солиштириш',
    'Сравнение картинок',
    'Comparing pictures',
  ),
  drillCueCard(
    'Kartochka bo‘yicha nutq',
    'Карточка бўйича нутқ',
    'Монолог по карточке',
    'Cue card talk',
  ),
  drillShadowing('Ortidan takrorlash', 'Ортидан такрорлаш', 'Повтор за образцом', 'Shadowing'),
  drillTimes(
    'Tayyorlanish {prep} s, gapirish {speak} s',
    'Тайёрланиш {prep} с, гапириш {speak} с',
    'Подготовка {prep} с, речь {speak} с',
    'Prepare {prep} s, speak {speak} s',
  ),
  timerStart('Vaqtni boshlash', 'Вақтни бошлаш', 'Запустить таймер', 'Start the timer'),
  timerPrepare(
    'Tayyorlaning: {sec} s. To‘xtatish',
    'Тайёрланинг: {sec} с. Тўхтатиш',
    'Готовьтесь: {sec} с. Остановить',
    'Prepare: {sec} s. Stop',
  ),
  timerSpeak(
    'Gapiring: {sec} s. To‘xtatish',
    'Гапиринг: {sec} с. Тўхтатиш',
    'Говорите: {sec} с. Остановить',
    'Speak: {sec} s. Stop',
  ),

  // Homework
  homeworkTitle('Uy vazifasi', 'Уй вазифаси', 'Домашнее задание', 'Homework'),
  homeworkDue('Muddati: {day}', 'Муддати: {day}', 'Срок: {day}', 'Due {day}'),
  homeworkLate('Muddati o‘tgan', 'Муддати ўтган', 'Срок прошёл', 'The day has passed'),
  homeworkHow(
    'Savolga 2 daqiqagacha ovoz bilan javob bering. Eng yaxshi natijangiz hisobga olinadi.',
    'Саволга 2 дақиқагача овоз билан жавоб беринг. Энг яхши натижангиз ҳисобга олинади.',
    'Ответьте на вопрос голосом, до 2 минут. Засчитывается лучший результат.',
    'Answer the question aloud, for up to 2 minutes. Your best result counts.',
  ),
  homeworkMarking(
    'Javob baholanyapti',
    'Жавоб баҳоланяпти',
    'Ответ оценивается',
    'Marking your answer',
  ),
  homeworkBest(
    'Eng yaxshi natijangiz: {score}',
    'Энг яхши натижангиз: {score}',
    'Ваш лучший результат: {score}',
    'Your best result: {score}',
  ),
  homeworkContent('Mazmun', 'Мазмун', 'Содержание', 'Content'),
  homeworkGrammar('Grammatika', 'Грамматика', 'Грамматика', 'Grammar'),
  homeworkVocabulary('So‘z boyligi', 'Сўз бойлиги', 'Словарный запас', 'Vocabulary'),
  homeworkClear('Tushunarlilik', 'Тушунарлилик', 'Понятность', 'Clarity'),
  homeworkAgain('Yana bir marta', 'Яна бир марта', 'Ещё раз', 'Once more'),
  homeworkTapStop(
    'Gapirib bo‘lgach, yana bosing',
    'Гапириб бўлгач, яна босинг',
    'Закончите и нажмите ещё раз',
    'Tap again when you finish',
  ),
  errorNoAttempts(
    'Bu vazifani 5 marta topshirdingiz. Eng yaxshi natija hisobga olindi.',
    'Бу вазифани 5 марта топширдингиз. Энг яхши натижа ҳисобга олинди.',
    'Вы сдали это задание 5 раз. Засчитан лучший результат.',
    'You have answered this 5 times. Your best result counts.',
  ),
  errorHomeworkClosed(
    'Vazifa muddati o‘tgan. Oldingi natijangiz saqlangan.',
    'Вазифа муддати ўтган. Олдинги натижангиз сақланган.',
    'Срок задания прошёл. Ваш прежний результат сохранён.',
    'The last day has passed. Your earlier result is saved.',
  ),
  errorTooShort(
    'Javob juda qisqa. To‘liq gap ayting.',
    'Жавоб жуда қисқа. Тўлиқ гап айтинг.',
    'Ответ слишком короткий. Скажите целую фразу.',
    'That was too short. Say a whole sentence.',
  ),

  // Groups
  groupsTitle('Guruhlar', 'Гуруҳлар', 'Группы', 'Groups'),
  groupTeacher('Ustoz: {name}', 'Устоз: {name}', 'Преподаватель: {name}', 'Teacher: {name}'),
  groupCode(
    'Ustozingiz bergan kod',
    'Устозингиз берган код',
    'Код от преподавателя',
    'The code from your teacher',
  ),
  groupFind('Topish', 'Топиш', 'Найти', 'Find'),
  groupConsent(
    'Qo‘shilsangiz, ustoz ismingiz, darajangiz, mashq vaqtingiz, zaif tovushlaringiz va uy vazifalaringizni ko‘radi. Suhbatlaringizni ko‘rmaydi. Guruhdan istalgan payt chiqasiz.',
    'Қўшилсангиз, устоз исмингиз, даражангиз, машқ вақтингиз, заиф товушларингиз ва уй вазифаларингизни кўради. Суҳбатларингизни кўрмайди. Гуруҳдан исталган пайт чиқасиз.',
    'После вступления преподаватель увидит ваше имя, уровень, время занятий, слабые звуки и домашние задания. Ваши разговоры он не увидит. Выйти можно в любой момент.',
    'If you join, the teacher sees your name, level, practice time, weak sounds and homework. Your talks are not shown. You can leave at any time.',
  ),
  groupJoin('Qo‘shilaman', 'Қўшиламан', 'Вступить', 'Join'),
  groupLeave('Chiqish', 'Чиқиш', 'Выйти', 'Leave'),
  groupLeaveSure('Ha, chiqaman', 'Ҳа, чиқаман', 'Да, выйти', 'Yes, leave'),
  errorWrongCode(
    'Bunday kodli guruh yo‘q. Kodni qayta tekshiring.',
    'Бундай кодли гуруҳ йўқ. Кодни қайта текширинг.',
    'Группы с таким кодом нет. Проверьте код.',
    'There is no group with this code. Check it again.',
  ),
  errorOwnGroup(
    'Bu o‘zingizning guruhingiz.',
    'Бу ўзингизнинг гуруҳингиз.',
    'Это ваша собственная группа.',
    'This is your own group.',
  ),
  errorGroupFull(
    'Guruh to‘lgan. Ustozingizga ayting.',
    'Гуруҳ тўлган. Устозингизга айтинг.',
    'Группа заполнена. Скажите преподавателю.',
    'The group is full. Tell your teacher.',
  ),
  errorGone(
    'Bu guruh yoki vazifa o‘chirilgan.',
    'Бу гуруҳ ёки вазифа ўчирилган.',
    'Эта группа или задание удалены.',
    'This group or homework has been deleted.',
  ),

  // Errors
  errorGeneric(
    'Nimadir xato ketdi. Qayta urinib ko‘ring.',
    'Нимадир хато кетди. Қайта уриниб кўринг.',
    'Что-то пошло не так. Попробуйте ещё раз.',
    'Something went wrong. Please try again.',
  ),
  errorConnection(
    'Serverga ulanib bo‘lmadi. Internetni tekshirib, qayta urinib ko‘ring.',
    'Серверга уланиб бўлмади. Интернетни текшириб, қайта уриниб кўринг.',
    'Нет связи с сервером. Проверьте интернет и попробуйте ещё раз.',
    'Can’t reach the server. Check your connection and try again.',
  ),
  errorDailyLimit(
    'Bugungi bepul limit tugadi. Ertaga davom eting.',
    'Бугунги бепул лимит тугади. Эртага давом этинг.',
    'Бесплатный лимит на сегодня исчерпан. Продолжите завтра.',
    'Today’s free limit is used up. Continue tomorrow.',
  ),
  errorTooManyAttempts(
    'Urinishlar juda ko‘p bo‘ldi. Birozdan keyin qayta urinib ko‘ring.',
    'Уринишлар жуда кўп бўлди. Бироздан кейин қайта уриниб кўринг.',
    'Слишком много попыток. Попробуйте немного позже.',
    'Too many attempts. Please try again a little later.',
  ),
  errorWrongLogin(
    'Foydalanuvchi nomi, email yoki parol noto‘g‘ri.',
    'Фойдаланувчи номи, email ёки парол нотўғри.',
    'Неверное имя пользователя, email или пароль.',
    'Wrong username, email or password.',
  ),
  errorWrongPassword('Parol noto‘g‘ri.', 'Парол нотўғри.', 'Неверный пароль.', 'Wrong password.'),
  errorNameTaken(
    'Bu foydalanuvchi nomi yoki email band. Boshqasini tanlang.',
    'Бу фойдаланувчи номи ёки email банд. Бошқасини танланг.',
    'Это имя пользователя или email уже заняты. Выберите другие.',
    'This username or email is already taken. Choose another one.',
  ),
  errorInvalidInput(
    'Kiritilgan ma’lumotlarni tekshirib, qayta yuboring.',
    'Киритилган маълумотларни текшириб, қайта юборинг.',
    'Проверьте введённые данные и отправьте ещё раз.',
    'Check what you entered and send it again.',
  ),
  errorNoMail(
    'Parolni email orqali tiklash hozircha ishlamayapti.',
    'Паролни email орқали тиклаш ҳозирча ишламаяпти.',
    'Восстановление пароля по email пока не работает.',
    'Resetting the password by email is not available yet.',
  ),
  errorNoSpeech(
    'Ovozingiz eshitilmadi. Mikrofonga yaqinroq gapirib ko‘ring.',
    'Овозингиз эшитилмади. Микрофонга яқинроқ гапириб кўринг.',
    'Вас не было слышно. Говорите ближе к микрофону.',
    'We couldn’t hear you. Try speaking closer to the microphone.',
  ),
  errorMicDenied(
    'Mikrofonga ruxsat yo‘q. Telefon sozlamalarida Tilora AI uchun mikrofonni yoqing.',
    'Микрофонга рухсат йўқ. Телефон созламаларида Tilora AI учун микрофонни ёқинг.',
    'Нет доступа к микрофону. Включите его для Tilora AI в настройках телефона.',
    'No microphone access. Turn it on for Tilora AI in your phone settings.',
  ),
  errorMicFailed(
    'Mikrofonni yoqib bo‘lmadi. Uni boshqa ilova ishlatayotgan bo‘lishi mumkin.',
    'Микрофонни ёқиб бўлмади. Уни бошқа илова ишлатаётган бўлиши мумкин.',
    'Не удалось включить микрофон. Возможно, его использует другое приложение.',
    'The microphone could not start. Another app may be using it.',
  ),
  errorSessionEnded(
    'Akkauntga qaytadan kiring.',
    'Аккаунтга қайтадан киринг.',
    'Войдите в аккаунт заново.',
    'Please sign in again.',
  ),

  // Signing in
  signInTitle('Akkauntga kirish', 'Аккаунтга кириш', 'Вход в аккаунт', 'Sign in'),
  offlineHint(
    'Tovushlar, imtihon mashqlari va bir nechta so‘z akkauntsiz ham ishlaydi.',
    'Товушлар, имтиҳон машқлари ва бир нечта сўз аккаунтсиз ҳам ишлайди.',
    'Звуки, экзаменационные задания и несколько слов доступны и без аккаунта.',
    'Sounds, exam tasks and a few words work without an account too.',
  ),
  signIn('Kirish', 'Кириш', 'Войти', 'Sign in'),
  createAccount('Akkaunt yaratish', 'Аккаунт яратиш', 'Создать аккаунт', 'Create account'),
  forgotPassword('Parolni unutdim', 'Паролни унутдим', 'Забыли пароль?', 'Forgot password?'),
  forgotHint(
    'Akkauntingizdagi emailni yozing. Unga parolni tiklash havolasini yuboramiz.',
    'Аккаунтингиздаги emailни ёзинг. Унга паролни тиклаш ҳаволасини юборамиз.',
    'Введите email от аккаунта. Мы пришлём ссылку для нового пароля.',
    'Enter the email of your account. We will send a link to set a new password.',
  ),
  forgotSend('Havola yuborish', 'Ҳавола юбориш', 'Отправить ссылку', 'Send the link'),
  forgotSent(
    'Shu email bilan akkaunt bo‘lsa, unga xat yubordik. Spam papkasini ham tekshiring.',
    'Шу email билан аккаунт бўлса, унга хат юбордик. Спам папкасини ҳам текширинг.',
    'Если аккаунт с таким email есть, мы отправили письмо. Проверьте и папку «Спам».',
    'If an account uses this email, we have sent a message to it. Check your spam folder too.',
  ),
  usernameOrEmail(
    'Foydalanuvchi nomi yoki email',
    'Фойдаланувчи номи ёки email',
    'Имя пользователя или email',
    'Username or email',
  ),
  username('Foydalanuvchi nomi', 'Фойдаланувчи номи', 'Имя пользователя', 'Username'),
  displayName('Ismingiz', 'Исмингиз', 'Имя', 'Your name'),
  email('Email', 'Email', 'Email', 'Email'),
  emailOptional(
    'Email (ixtiyoriy, parolni tiklash uchun)',
    'Email (ихтиёрий, паролни тиклаш учун)',
    'Email (необязательно, для восстановления пароля)',
    'Email (optional, to reset the password)',
  ),
  password('Parol', 'Парол', 'Пароль', 'Password'),
  passwordShow('Parolni ko‘rsatish', 'Паролни кўрсатиш', 'Показать пароль', 'Show the password'),
  passwordHide('Parolni yashirish', 'Паролни яшириш', 'Скрыть пароль', 'Hide the password'),
  needValue(
    'Bu maydonni to‘ldiring',
    'Бу майдонни тўлдиринг',
    'Заполните это поле',
    'Fill this in',
  ),
  needUsername(
    'Kamida 3 ta belgi',
    'Камида 3 та белги',
    'Не меньше 3 символов',
    'At least 3 characters',
  ),
  needPassword(
    'Kamida 6 ta belgi',
    'Камида 6 та белги',
    'Не меньше 6 символов',
    'At least 6 characters',
  ),
  needEmail(
    'Email to‘liq yozilmagan',
    'Email тўлиқ ёзилмаган',
    'Проверьте адрес email',
    'Check the email address',
  ),
  offlineTitle(
    'Hozir serverga ulanib bo‘lmayapti',
    'Ҳозир серверга уланиб бўлмаяпти',
    'Сейчас нет связи с сервером',
    'The server can’t be reached right now',
  ),
  noServerTitle(
    'Ilova to‘liq sozlanmagan',
    'Илова тўлиқ созланмаган',
    'Приложение настроено не полностью',
    'The app is not fully set up',
  ),
  noServerBody(
    'Bu nusxada xavfsiz (https) server manzili ko‘rsatilmagan, shuning uchun suhbat ishlamaydi. '
        'Ilovani rasmiy do‘kondan qayta o‘rnating.',
    'Бу нусхада хавфсиз (https) сервер манзили кўрсатилмаган, шунинг учун суҳбат ишламайди. '
        'Иловани расмий дўкондан қайта ўрнатинг.',
    'В этой сборке не указан безопасный (https) адрес сервера, поэтому разговор не работает. '
        'Установите приложение заново из официального магазина.',
    'This build has no secure (https) server address, so conversations don’t work. '
        'Install the app again from the official store.',
  ),

  // Profile and settings
  profile('Profil', 'Профил', 'Профиль', 'Profile'),
  themeSystem('Avto', 'Авто', 'Авто', 'Auto'),
  theme('Ko‘rinish', 'Кўриниш', 'Оформление', 'Appearance'),
  themeLight('Kunduzgi', 'Кундузги', 'Светлое', 'Light'),
  themeDark('Tungi', 'Тунги', 'Тёмное', 'Dark'),
  planPro('Pro tarif', 'Pro тариф', 'Тариф Pro', 'Pro plan'),
  planFree('Bepul tarif', 'Бепул тариф', 'Бесплатный тариф', 'Free plan'),
  statClear(
    'O‘rtacha tushunarlilik',
    'Ўртача тушунарлилик',
    'Средняя понятность',
    'Average clarity',
  ),
  statTurns('Aytilgan gaplar', 'Айтилган гаплар', 'Реплик', 'Turns spoken'),
  language('Til', 'Тил', 'Язык', 'Language'),
  accent('Qaysi aksent', 'Қайси акцент', 'Какой акцент', 'Which accent'),
  accentUs('Amerika', 'Америка', 'Американский', 'American'),
  accentUk('Britaniya', 'Британия', 'Британский', 'British'),
  voiceConsentTitle(
    'Aksent modelini o‘rgatishga yordam berish',
    'Акцент моделини ўргатишга ёрдам бериш',
    'Помочь обучению модели акцента',
    'Help teach the accent model',
  ),
  voiceConsentBody(
    'Yoqsangiz, yozuvlaringiz ismingizsiz serverda saqlanadi. O‘chirilgan bo‘lsa, ovozingiz saqlanmaydi.',
    'Ёқсангиз, ёзувларингиз исмингизсиз серверда сақланади. Ўчирилган бўлса, овозингиз сақланмайди.',
    'Если включить, записи хранятся на сервере без вашего имени. Если выключено, голос не сохраняется.',
    'When on, your recordings are kept on the server without your name. When off, your voice is not stored.',
  ),
  account('Akkaunt', 'Аккаунт', 'Аккаунт', 'Account'),
  accountNone(
    'Siz akkauntga kirmagansiz.',
    'Сиз аккаунтга кирмагансиз.',
    'Вы не вошли в аккаунт.',
    'You are not signed in.',
  ),
  emailMissing(
    'Email qo‘shilmagan. Usiz unutilgan parolni tiklab bo‘lmaydi.',
    'Email қўшилмаган. Усиз унутилган паролни тиклаб бўлмайди.',
    'Email не указан. Без него нельзя восстановить забытый пароль.',
    'No email added. Without one, a forgotten password cannot be recovered.',
  ),
  addEmail('Email qo‘shish', 'Email қўшиш', 'Добавить email', 'Add an email'),
  changeEmail('Emailni o‘zgartirish', 'Emailни ўзгартириш', 'Изменить email', 'Change email'),
  emailSaved('Email saqlandi', 'Email сақланди', 'Email сохранён', 'Email saved'),
  changePassword(
    'Parolni o‘zgartirish',
    'Паролни ўзгартириш',
    'Изменить пароль',
    'Change password',
  ),
  currentPassword('Hozirgi parol', 'Ҳозирги парол', 'Текущий пароль', 'Current password'),
  newPassword('Yangi parol', 'Янги парол', 'Новый пароль', 'New password'),
  save('Saqlash', 'Сақлаш', 'Сохранить', 'Save'),
  passwordChanged(
    'Parol o‘zgartirildi',
    'Парол ўзгартирилди',
    'Пароль изменён',
    'Password changed',
  ),
  signOut('Chiqish', 'Чиқиш', 'Выйти', 'Sign out'),
  deleteAccount('Akkauntni o‘chirish', 'Аккаунтни ўчириш', 'Удалить аккаунт', 'Delete account'),
  deleteTitle(
    'Akkaunt butunlay o‘chirilsinmi?',
    'Аккаунт бутунлай ўчирилсинми?',
    'Удалить аккаунт навсегда?',
    'Delete the account for good?',
  ),
  deleteWarning(
    'Suhbatlaringiz, darajangiz va profilingiz o‘chadi. Ularni qaytarib bo‘lmaydi.',
    'Суҳбатларингиз, даражангиз ва профилингиз ўчади. Уларни қайтариб бўлмайди.',
    'Разговоры, уровень и профиль будут удалены. Вернуть их нельзя.',
    'Your conversations, level and profile will be deleted. This can’t be undone.',
  ),
  deleteConfirm(
    'Ha, butunlay o‘chirilsin',
    'Ҳа, бутунлай ўчирилсин',
    'Да, удалить навсегда',
    'Yes, delete for good',
  ),
  accountDeleted('Akkaunt o‘chirildi', 'Аккаунт ўчирилди', 'Аккаунт удалён', 'Account deleted');

  const Tr(this.uzLatn, this.uzCyrl, this.ru, this.en);

  final String uzLatn;
  final String uzCyrl;
  final String ru;
  final String en;

  String of(UiLang lang) => switch (lang) {
    UiLang.uzLatn => uzLatn,
    UiLang.uzCyrl => uzCyrl,
    UiLang.ru => ru,
    UiLang.en => en,
  };
}

/// The texts of one language: `s(Tr.signIn)`, `s(Tr.clearPercent, {'pct': 82})`.
class AppStrings {
  const AppStrings(this.lang);

  final UiLang lang;

  String call(Tr text, [Map<String, Object> values = const {}]) {
    var result = text.of(lang);
    for (final MapEntry(:key, :value) in values.entries) {
      result = result.replaceAll('{$key}', '$value');
    }
    return result;
  }
}

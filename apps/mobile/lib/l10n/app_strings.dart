import '../domain/models/phonetic_rule.dart';

/// Every text the learner can see, in all four interface languages.
///
/// The constructor takes all four on purpose: a text cannot be added without its translations.
/// `{name}` marks a value filled in by [AppStrings.call].
enum Tr {
  // Navigation
  tabTalk('Suhbat', 'Суҳбат', 'Разговор', 'Talk'),
  tabRules('12 qoida', '12 қоида', '12 правил', '12 rules'),
  tabDrills('Imtihon', 'Имтиҳон', 'Экзамен', 'Exams'),
  tabWords('So‘zlar', 'Сўзлар', 'Слова', 'Words'),
  tabSettings('Sozlamalar', 'Созламалар', 'Настройки', 'Settings'),

  // Shared
  retry('Qayta urinish', 'Қайта уриниш', 'Попробовать ещё раз', 'Try again'),
  cancel('Bekor qilish', 'Бекор қилиш', 'Отмена', 'Cancel'),
  send('Yuborish', 'Юбориш', 'Отправить', 'Send'),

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
  errorWrongPassword(
    'Parol noto‘g‘ri.',
    'Парол нотўғри.',
    'Неверный пароль.',
    'Wrong password.',
  ),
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

  // Conversation
  topicTitle(
    'Nima haqida gaplashamiz?',
    'Нима ҳақида гаплашамиз?',
    'О чём поговорим?',
    'What shall we talk about?',
  ),
  topicHint(
    'Mavzuni tanlang, keyin mikrofonni bosib inglizcha gapiring.',
    'Мавзуни танланг, кейин микрофонни босиб инглизча гапиринг.',
    'Выберите тему, затем нажмите на микрофон и говорите по-английски.',
    'Pick a topic, then tap the microphone and speak English.',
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
  playingFeedback(
    'Izohni tinglang',
    'Изоҳни тингланг',
    'Послушайте пояснение',
    'Listen to the feedback',
  ),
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
  fixesTitle(
    'Nimani tuzatish kerak',
    'Нимани тузатиш керак',
    'Что исправить',
    'What to fix',
  ),
  betterTitle(
    'Tabiiyroq aytilishi',
    'Табиийроқ айтилиши',
    'Как сказать естественнее',
    'A more natural way',
  ),
  repeatTitle('Qayta aytib ko‘ring', 'Қайта айтиб кўринг', 'Скажите ещё раз', 'Say it once more'),
  skip('O‘tkazib yuborish', 'Ўтказиб юбориш', 'Пропустить', 'Skip'),
  listenFeedback(
    'Izohni eshitish',
    'Изоҳни эшитиш',
    'Прослушать разбор',
    'Hear the feedback',
  ),
  listenPartner(
    'Javobni eshitish',
    'Жавобни эшитиш',
    'Прослушать ответ',
    'Hear the reply',
  ),
  listenSample(
    'To‘g‘ri aytilishini eshitish',
    'Тўғри айтилишини эшитиш',
    'Прослушать образец',
    'Hear how to say it',
  ),

  // Signing in
  signInTitle(
    'Suhbat uchun akkauntga kiring',
    'Суҳбат учун аккаунтга киринг',
    'Войдите, чтобы начать разговор',
    'Sign in to start talking',
  ),
  offlineHint(
    'Qoidalar, imtihon mashqlari va so‘zlar akkauntsiz ham ishlaydi.',
    'Қоидалар, имтиҳон машқлари ва сўзлар аккаунтсиз ҳам ишлайди.',
    'Правила, экзаменационные задания и слова доступны и без аккаунта.',
    'Rules, exam tasks and words work without an account too.',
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
  needValue('Bu maydonni to‘ldiring', 'Бу майдонни тўлдиринг', 'Заполните это поле', 'Fill this in'),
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

  // Settings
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
  changeEmail(
    'Emailni o‘zgartirish',
    'Emailни ўзгартириш',
    'Изменить email',
    'Change email',
  ),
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
  deleteAccount(
    'Akkauntni o‘chirish',
    'Аккаунтни ўчириш',
    'Удалить аккаунт',
    'Delete account',
  ),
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
  accountDeleted(
    'Akkaunt o‘chirildi',
    'Аккаунт ўчирилди',
    'Аккаунт удалён',
    'Account deleted',
  ),

  // Pronunciation rules
  rulesTitle(
    'O‘zbeklar uchun qiyin 12 tovush',
    'Ўзбеклар учун қийин 12 товуш',
    '12 трудных звуков для носителей узбекского',
    '12 sounds that are hard for Uzbek speakers',
  ),
  worksOffline(
    'Internetsiz ham ishlaydi',
    'Интернетсиз ҳам ишлайди',
    'Работает без интернета',
    'Works without internet',
  ),
  commonMistake(
    'Ko‘p uchraydigan xato: {mistake}',
    'Кўп учрайдиган хато: {mistake}',
    'Частая ошибка: {mistake}',
    'Common mistake: {mistake}',
  ),

  // Exam tasks
  brokerTitle(
    'Yozma mashq: broker bilan narx kelishish',
    'Ёзма машқ: брокер билан нарх келишиш',
    'Письменная практика: торг с брокером',
    'Written practice: agree a rate with a broker',
  ),
  brokerHint(
    'Siz Dallasdan Atlantaga yuk olib borasiz. Brokerga inglizcha yozib, narxni ko‘taring.',
    'Сиз Далласдан Атлантага юк олиб борасиз. Брокерга инглизча ёзиб, нархни кўтаринг.',
    'Вы везёте груз из Далласа в Атланту. Напишите брокеру по-английски и поднимите ставку.',
    'You haul a load from Dallas to Atlanta. Write to the broker in English and raise the rate.',
  ),
  drillPicture('Rasmlarni solishtirish', 'Расмларни солиштириш', 'Сравнение картинок', 'Comparing pictures'),
  drillCueCard('Kartochka bo‘yicha nutq', 'Карточка бўйича нутқ', 'Монолог по карточке', 'Cue card talk'),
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

  // Words
  reviewCount(
    'Bugun takrorlash: {left} / {total}',
    'Бугун такрорлаш: {left} / {total}',
    'Повторить сегодня: {left} / {total}',
    'To review today: {left} / {total}',
  ),
  ruleNumber('{n}-qoida', '{n}-қоида', 'Правило {n}', 'Rule {n}'),
  showAnswer('Javobni ko‘rish', 'Жавобни кўриш', 'Показать ответ', 'Show the answer'),
  gradeAgain('Eslolmadim', 'Эслолмадим', 'Не вспомнил(а)', 'Forgot'),
  gradeHard('Qiyin', 'Қийин', 'Трудно', 'Hard'),
  gradeGood('O‘rtacha', 'Ўртача', 'Нормально', 'OK'),
  gradeEasy('Oson', 'Осон', 'Легко', 'Easy'),
  reviewDone(
    'Bugun takrorlanadigan so‘z qolmadi',
    'Бугун такрорланадиган сўз қолмади',
    'На сегодня повторять нечего',
    'Nothing left to review today',
  );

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

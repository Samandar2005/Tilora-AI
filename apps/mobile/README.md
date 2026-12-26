# Tilora AI mobile app

Flutter app for Android and iOS, with the same five parts and the same look as the web app: the day's
plan and homework, a spoken conversation that corrects mistakes and pronunciation, words and mistakes
to review, 12 sounds, and role-plays.

Words and mistakes are the learner's own, shared with the web app and the Telegram bot. They are kept on
the phone too: reviews made without internet wait there and are sent later. Sounds, exam tasks and a few
words to start with need neither internet nor an account.

Mock exams, the level test, scenes of one's own, the melody practice and live calls are only in the web
app and the Telegram app for now; the plan says so where it leads to one of them.

## Run it

```bash
flutter pub get
flutter run
```

A debug build talks to the local API (`npm run dev:api` in the repository root) on port `3010`:
`http://10.0.2.2:3010` from the Android emulator, `http://127.0.0.1:3010` elsewhere. For a real phone
pass the address of your computer, or change it at the bottom of the profile page:

```bash
flutter run --dart-define=API_BASE_URL=http://192.168.1.20:3010
```

## Check it

```bash
flutter analyze
flutter test
```

## Build a release

The Android app that people download from the site is built and put there with one command from the
repository root. `TILORA_SERVER` in `.env` names the server, and SSH has to be open to this computer:

```bash
npm run app:release              # a new number, the build, the upload
npm run app:release -- --build   # only the build, for a look at it first
```

It raises the build number in `pubspec.yaml` (commit that: the next one has to be higher), builds for
phones only, and puts `tilora.apk` and `app.json` on the site. A phone with an older build asks for
`app.json` when the app starts, and its first page then offers the newer one. It is installed over the
old one and nothing is lost, as long as it is signed with the same key.

For the stores, a release build needs the address of the real API. It must be `https://`; without it the
app opens but says that it is not set up, and sends nothing. A build without `APP_BUILD` never looks for a
newer one, which is right for a store.

```bash
flutter build appbundle --release --dart-define=API_BASE_URL=https://api.example.uz
flutter build ipa --release --dart-define=API_BASE_URL=https://api.example.uz
```

The app is `uz.tilora.app` for Google Play and for phones. That name can never change: a phone would take
the app for another one.

### Android signing

The build stops with an explanation if there is no upload key. Create one once and keep it, with its
passwords, somewhere safe outside the repository, and keep a copy in a second place: phones accept an
update only when it is signed with the same key, and so does Google Play. Without the key everybody would
have to delete the app and install it again.

```bash
keytool -genkey -v -keystore upload-keystore.jks -keyalg RSA -keysize 2048 -validity 10000 -alias upload
```

Then create `android/key.properties`. Git ignores it, as well as `*.jks` and `*.keystore`.

```properties
storeFile=C:/keys/upload-keystore.jks
storePassword=...
keyAlias=upload
keyPassword=...
```

A relative `storeFile` is looked up in the `android` folder.

## How it is built

* `lib/config` – the API address and what a release build accepts, and the number of the build.
* `lib/data` – API client, microphone, speaker, token storage, saved settings and the starter words.
* `lib/domain` – models, speech detection and the WAV header, the review schedule, days in Tashkent.
* `lib/l10n/app_strings.dart` – every text in four languages: Uzbek (Latin and Cyrillic), Russian, English.
* `lib/ui/core` – the design: colours and text styles (`abr.dart`), icons, the silk, shared pieces, and
  what every screen with a microphone has in common (`speaking_view_model.dart`, `speaking_parts.dart`).
* `lib/ui/features` – the screens and their view models.
* `shaders/silk.frag` – the ikat silk. It rests when nobody can see it, and a flat pattern takes its place
  on phones that cannot run it.
* `assets/things` – pictures of the web app's 3D things. A scene of one's own can have any of
  them, so a new thing in the web app (`apps/tma-web/src/lib/solids.ts`) needs its picture here.

The review schedule is the server's (`computeSm2ReviewUpdate`). `test/fixtures/review_schedule.json` holds
examples that the tests of both sides check, so neither can change alone.

The learner's voice exists only in memory. It is recorded as a 16 kHz mono stream, sent once and then
overwritten; it is never written to a file. The session token is kept in the Keychain (iOS) or
encrypted with a Keystore key (Android).

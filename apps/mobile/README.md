# Tilora AI mobile app

Flutter app for Android and iOS: a spoken English conversation with an AI partner that corrects
pronunciation, plus rules, exam tasks and word cards that work without internet.

## Run it

```bash
flutter pub get
flutter run
```

A debug build talks to the local API (`npm run dev:api` in the repository root) on port `3010`:
`http://10.0.2.2:3010` from the Android emulator, `http://127.0.0.1:3010` elsewhere. For a real phone
pass the address of your computer, or change it in the app under Settings:

```bash
flutter run --dart-define=API_BASE_URL=http://192.168.1.20:3010
```

## Check it

```bash
flutter analyze
flutter test
```

## Build a release

A release build needs the address of the real API. It must be `https://`; without it the app opens
but says that it is not set up, and sends nothing.

```bash
flutter build appbundle --release --dart-define=API_BASE_URL=https://api.example.uz
flutter build ipa --release --dart-define=API_BASE_URL=https://api.example.uz
```

### Android signing

The build stops with an explanation if there is no upload key. Create one once and keep it, with its
passwords, somewhere safe outside the repository: updates in Google Play must be signed with the same key.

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

* `lib/config` – the API address and what a release build accepts.
* `lib/data` – API client, microphone, speaker, token storage, saved settings and review progress.
* `lib/domain` – models, speech detection and the WAV header, the spaced-repetition schedule.
* `lib/l10n/app_strings.dart` – every text in four languages: Uzbek (Latin and Cyrillic), Russian, English.
* `lib/ui` – screens and their view models.

The learner's voice exists only in memory. It is recorded as a 16 kHz mono stream, sent once and then
overwritten; it is never written to a file. The session token is kept in the Keychain (iOS) or
encrypted with a Keystore key (Android).

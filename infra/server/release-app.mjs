// Builds the Android app for the server and puts it there:  npm run app:release
//
//   npm run app:release              a new build number, the build, the upload
//   npm run app:release -- --build   only the build, for a look at it before it is handed out
//
// Phones with an older build are told about it at their next start (GET /app.json), and get it from
// https://<server>/tilora.apk. The signing key and its passwords stay on this computer, see
// apps/mobile/README.md.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { runOnServer, serverAddress } from './send-keys.mjs';

const MOBILE = fileURLToPath(new URL('../../apps/mobile/', import.meta.url));
const PUBSPEC = `${MOBILE}pubspec.yaml`;
const APK = `${MOBILE}build/app/outputs/flutter-apk/app-release.apk`;
/** Flutter is often not on the PATH of Windows. */
const FLUTTER =
  process.env.FLUTTER_BIN ??
  (existsSync('C:/src/flutter/bin/flutter.bat') ? 'C:/src/flutter/bin/flutter.bat' : 'flutter');

/** "1.0.0+7" is version 1.0.0, build 7. Every build that is handed out needs a higher number. */
export function nextVersion(pubspec) {
  const [line, name, build] = /^version:\s*(\d+\.\d+)\.\d+\+(\d+)\s*$/m.exec(pubspec) ?? [];
  if (!line) throw new Error('apps/mobile/pubspec.yaml da version topilmadi');
  const number = Number(build) + 1;
  const version = `${name}.${number}`;
  return {
    version,
    number,
    pubspec: pubspec.replace(line.trimEnd(), `version: ${version}+${number}`),
  };
}

/** Runs a command in the folder of the app; the .bat of Flutter runs only in a shell. */
const run = (command) =>
  new Promise((resolve) => {
    spawn(command, { cwd: MOBILE, stdio: 'inherit', shell: true }).on('close', resolve);
  });

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const server = serverAddress();
  const domain = server.split('@').at(-1);
  if (!/^[a-z0-9.-]+$/i.test(domain)) throw new Error(`TILORA_SERVER noto'g'ri: ${domain}`);
  const site = `https://${domain}`;
  const { version, number, pubspec } = nextVersion(readFileSync(PUBSPEC, 'utf8'));
  writeFileSync(PUBSPEC, pubspec);
  console.log(`Tilora ${version} (${number}) yig'ilmoqda: ${site}`);
  const code = await run(
    [
      FLUTTER,
      'build apk --release',
      // Phones only: the processors of emulators would add a third to the size
      '--target-platform android-arm,android-arm64',
      `--dart-define=API_BASE_URL=${site}`,
      `--dart-define=APP_BUILD=${number}`,
    ].join(' '),
  );
  if (code !== 0) process.exit(1);

  const apk = readFileSync(APK);
  const megabytes = (apk.length / 1024 / 1024).toFixed(1);
  console.log(`Tayyor: ${APK} (${megabytes} MB)`);
  if (process.argv.includes('--build')) process.exit(0);

  const about = {
    version,
    build: number,
    url: `${site}/tilora.apk`,
    bytes: apk.length,
    sha256: createHash('sha256').update(apk).digest('hex'),
  };
  // The app first and the news of it second, both in one step: nobody downloads half a file
  const place = (name) =>
    `sudo sh -c 'cat > /opt/tilora/public/${name}.new && mv /opt/tilora/public/${name}.new /opt/tilora/public/${name}'`;
  const isSent =
    (await runOnServer(server, place('tilora.apk'), apk)) &&
    (await runOnServer(server, place('app.json'), `${JSON.stringify(about)}\n`));
  if (!isSent) process.exit(1);
  const there = await fetch(about.url, { method: 'HEAD' });
  if (!there.ok || Number(there.headers.get('content-length')) !== apk.length) {
    throw new Error(`Saytda boshqa fayl turibdi (${there.status}): ${about.url}`);
  }
  console.log(`Chiqdi: ${about.url}`);
  console.log(
    "pubspec.yaml dagi yangi raqamni commit qiling: keyingisi undan katta bo'lishi kerak.",
  );
}

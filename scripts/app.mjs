// Builds the Android test app. Run it as `npm run app`, which builds the game first.
// Uses the Java inside Android Studio and the Android tools it installed, unless told otherwise.
import { spawnSync } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const android = join(dirname(fileURLToPath(import.meta.url)), '..', 'android');
const windows = process.platform === 'win32';
const first = (...paths) => paths.find((path) => path && existsSync(path));
const java = first(process.env.JAVA_HOME, 'C:/Program Files/Android/Android Studio/jbr', '/Applications/Android Studio.app/Contents/jbr/Contents/Home');
const sdk = first(process.env.ANDROID_HOME, join(process.env.LOCALAPPDATA ?? '', 'Android', 'Sdk'), join(homedir(), 'Library', 'Android', 'sdk'));
if (!java || !sdk) {
  console.error('app: Android Studio was not found. Install it, or set JAVA_HOME and ANDROID_HOME.');
  process.exit(1);
}
const run = spawnSync(windows ? `"${join(android, 'gradlew.bat')}"` : './gradlew', ['assembleDebug', '--console=plain', '-q'], {
  cwd: android, stdio: 'inherit', shell: windows, env: { ...process.env, JAVA_HOME: java, ANDROID_HOME: sdk },
});
if (run.status !== 0) process.exit(run.status ?? 1);
const apk = join(android, 'app', 'build', 'outputs', 'apk', 'debug', 'app-debug.apk');
console.log(`app: ${apk}, ${(statSync(apk).size / 1024 / 1024).toFixed(1)} MB`);

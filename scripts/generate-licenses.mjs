// Collects the licences of every package that ships inside the app and writes
//   - src/generated/licenses.json   (shown in Settings > Open-source licences)
//   - THIRD-PARTY-NOTICES.md        (for the repository and app-store listings)
//
// Run automatically by `npm run dev` and `npm run build`.
// Only runtime dependencies are listed: build tools are not distributed.

import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const rootPackage = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));

// Native components that the Android build pulls in through Gradle.
// They are not npm packages, so they are listed here by hand.
// Keep in sync with android/app/build.gradle, @capacitor/android and the Capacitor plugins in use.
// Their licence texts are in licenses/, because npm does not install them.
const ANDROID_COMPONENTS = [
  { name: 'Capacitor Android runtime', license: 'MIT', file: 'node_modules/@capacitor/android/LICENSE', url: 'https://github.com/ionic-team/capacitor' },
  { name: 'AndroidX (Jetpack) libraries', license: 'Apache-2.0', file: 'licenses/Apache-2.0.txt', url: 'https://developer.android.com/jetpack/androidx' },
  { name: 'Ionic Filesystem library for Android', license: 'MIT', file: 'licenses/ion-android-filesystem.txt', url: 'https://github.com/ionic-team/ion-android-filesystem' },
  { name: 'Kotlin standard library and kotlinx.coroutines', license: 'Apache-2.0', file: 'licenses/Apache-2.0.txt', url: 'https://github.com/JetBrains/kotlin' },
  { name: 'Guava ListenableFuture', license: 'Apache-2.0', file: 'licenses/Apache-2.0.txt', url: 'https://github.com/google/guava' },
  { name: 'JetBrains annotations', license: 'Apache-2.0', file: 'licenses/Apache-2.0.txt', url: 'https://github.com/JetBrains/java-annotations' },
  { name: 'JSpecify annotations', license: 'Apache-2.0', file: 'licenses/Apache-2.0.txt', url: 'https://github.com/jspecify/jspecify' },
];

function findPackageDir(name, fromDir) {
  let dir = fromDir;
  for (;;) {
    const candidate = join(dir, 'node_modules', name);
    if (existsSync(join(candidate, 'package.json'))) return candidate;
    const parent = dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

function repositoryUrl(meta) {
  const raw = typeof meta.repository === 'string' ? meta.repository : meta.repository?.url;
  if (raw) {
    const url = raw
      .replace(/^git\+/, '')
      .replace(/^git:\/\//, 'https://')
      .replace(/^ssh:\/\/git@/, 'https://')
      .replace(/^git@github\.com:/, 'https://github.com/')
      .replace(/^github:/, 'https://github.com/')
      .replace(/\.git$/, '');
    if (/^https?:\/\//.test(url)) return url;
    if (/^[\w.-]+\/[\w.-]+$/.test(url)) return `https://github.com/${url}`;
  }
  return typeof meta.homepage === 'string' && /^https?:\/\//.test(meta.homepage) ? meta.homepage : '';
}

function licenseText(dir) {
  const file = readdirSync(dir).find((entry) => /^(licen[sc]e|copying)(\.|-|$)/i.test(entry));
  return file ? readFileSync(join(dir, file), 'utf8').replace(/\r\n/g, '\n').trim() : '';
}

function licenseName(meta) {
  if (typeof meta.license === 'string') return meta.license;
  if (meta.license?.type) return meta.license.type;
  if (Array.isArray(meta.licenses)) return meta.licenses.map((l) => l.type ?? l).join(' OR ');
  return 'UNKNOWN';
}

const packages = new Map();

function visit(name, fromDir, required) {
  const dir = findPackageDir(name, fromDir);
  if (!dir) {
    if (required) throw new Error(`Dependency "${name}" is not installed. Run "npm install" first.`);
    return;
  }
  const meta = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
  const key = `${meta.name}@${meta.version}`;
  if (packages.has(key)) return;
  packages.set(key, {
    name: meta.name,
    version: meta.version,
    license: licenseName(meta),
    repository: repositoryUrl(meta),
    licenseText: licenseText(dir),
  });
  for (const dependency of Object.keys(meta.dependencies ?? {})) visit(dependency, dir, true);
  for (const dependency of Object.keys(meta.optionalDependencies ?? {})) visit(dependency, dir, false);
}

for (const name of Object.keys(rootPackage.dependencies ?? {})) visit(name, root, true);

const readText = (file) => readFileSync(join(root, file), 'utf8').replace(/\r\n/g, '\n').replace(/^\n+|\s+$/g, '');

/** Data inside the app that npm does not know. */
const DATA = [
  {
    name: 'name-suggestion-index',
    version: '9.0.20261216',
    license: 'BSD-3-Clause',
    repository: 'https://github.com/osmlab/name-suggestion-index',
    licenseText: readText('licenses/name-suggestion-index.txt'),
  },
];

const list = [...packages.values(), ...DATA].sort(
  (a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version),
);

const unknown = list.filter((pkg) => pkg.license === 'UNKNOWN' || !pkg.licenseText);
for (const pkg of unknown) {
  console.warn(`[licenses] ${pkg.name}@${pkg.version}: ${pkg.license === 'UNKNOWN' ? 'no licence declared' : 'no licence file found'}`);
}

/** Licence texts used by the Android components, each one once. */
const androidTexts = [...new Set(ANDROID_COMPONENTS.map((item) => item.file))].map((file) => {
  const items = ANDROID_COMPONENTS.filter((item) => item.file === file);
  return {
    names: items.map((item) => item.name),
    license: items[0].license,
    text: readText(file),
  };
});
const android = ANDROID_COMPONENTS.map(({ name, license, url }) => ({ name, license, url }));

mkdirSync(join(root, 'src', 'generated'), { recursive: true });
writeFileSync(
  join(root, 'src', 'generated', 'licenses.json'),
  `${JSON.stringify({ packages: list, android, androidTexts }, null, 2)}\n`,
);

const notices = [
  '# Third-party notices',
  '',
  'Ordi includes the open-source software listed below. This file is generated by',
  '`npm run licenses`; do not edit it by hand.',
  '',
  '## Bundled in the web app and the Android app',
  '',
  '| Package | Version | Licence | Source |',
  '| --- | --- | --- | --- |',
  ...list.map((pkg) => `| ${pkg.name} | ${pkg.version} | ${pkg.license} | ${pkg.repository || '-'} |`),
  '',
  '## Additionally included in the Android app',
  '',
  '| Component | Licence | Source |',
  '| --- | --- | --- |',
  ...ANDROID_COMPONENTS.map((item) => `| ${item.name} | ${item.license} | ${item.url} |`),
  '',
  '## Trademarks',
  '',
  'Names of third-party services that can be selected in the app (for example streaming,',
  'music or cloud services) are trademarks of their respective owners. They are used as plain',
  'text only, to describe which service an entry refers to. Ordi is not affiliated with,',
  'sponsored by or endorsed by any of these companies and does not use their logos.',
  '',
  '## Licence texts',
  '',
  ...list.flatMap((pkg) => [
    `### ${pkg.name} ${pkg.version} (${pkg.license})`,
    '',
    pkg.licenseText ? `\`\`\`\n${pkg.licenseText}\n\`\`\`` : '_No licence file is shipped with this package; see its source repository._',
    '',
  ]),
  ...androidTexts.flatMap((item) => [
    `### ${item.names.join(', ')} (${item.license})`,
    '',
    `\`\`\`\n${item.text}\n\`\`\``,
    '',
  ]),
];
writeFileSync(join(root, 'THIRD-PARTY-NOTICES.md'), notices.join('\n'));

console.log(`[licenses] ${list.length} packages written to src/generated/licenses.json and THIRD-PARTY-NOTICES.md`);

// Runs the unit tests (`npm test`).
//
// On Windows, Vitest loads two copies of itself when the working directory is
// spelled with a lower-case drive letter (o:\… instead of O:\…), and every test
// file then fails before it starts. Some terminals open folders that way, so
// normalise the drive letter before starting Vitest.

import { spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const upperDrive = (path) => path.replace(/^[a-z]:/, (drive) => drive.toUpperCase());
const root = upperDrive(resolve(dirname(fileURLToPath(import.meta.url)), '..'));

const result = spawnSync(
  process.execPath,
  [join(root, 'node_modules', 'vitest', 'vitest.mjs'), 'run', ...process.argv.slice(2)],
  { cwd: root, stdio: 'inherit' },
);
process.exit(result.status ?? 1);

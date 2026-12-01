// Starts Spec Vault on sample specs, never on your own files: `npm run start:demo`.
// Each run copies test/fixtures/demo/home into a fresh temporary folder, with its own vault and
// settings folder, adds the sample project folder, and launches the dev app there.
import { spawn } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const FIXTURE = join(ROOT, 'test/fixtures/demo/home');

/** Copies the sample home into `dir` and returns the env vars that point the app at it. */
export function prepareDemo(dir) {
  const home = join(dir, 'home');
  const vault = join(dir, 'vault');
  const data = join(dir, 'data');
  cpSync(FIXTURE, home, { recursive: true });
  mkdirSync(data, { recursive: true });
  writeFileSync(
    join(data, 'settings.json'),
    JSON.stringify(
      { addedFolders: [join(home, 'projects/docs-site')] },
      null,
      2,
    ) + '\n',
  );
  return {
    SPEC_VAULT_HOME: home,
    SPEC_VAULT_DIR: vault,
    SPEC_VAULT_USER_DATA: data,
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dir = mkdtempSync(join(tmpdir(), 'spec-vault-demo-'));
  const env = prepareDemo(dir);
  console.log(`Spec Vault demo: sample specs in ${env.SPEC_VAULT_HOME}`);
  console.log(
    'Edit or delete files there to see new versions and the Deleted group.',
  );
  const child = spawn('npx', ['electron-forge', 'start'], {
    cwd: ROOT,
    stdio: 'inherit',
    env: { ...process.env, ...env },
  });
  child.on('exit', (code) => process.exit(code ?? 0));
}

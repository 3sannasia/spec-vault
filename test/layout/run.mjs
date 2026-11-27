// Builds the renderer and runs every test/layout/*.layout.mjs in a hidden Electron window.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const root = fileURLToPath(new URL('../..', import.meta.url));
const outDir = mkdtempSync(join(tmpdir(), 'spec-vault-layout-'));
let code = 1;
try {
  await build({
    root,
    configFile: join(root, 'config/vite.renderer.config.mts'),
    base: './',
    logLevel: 'warn',
    build: { outDir, emptyOutDir: true },
  });
  const electron = (await import('electron')).default;
  const args = [join(root, 'test/layout/electron-main.mjs')];
  if (process.env.CI) args.unshift('--no-sandbox');
  code =
    spawnSync(electron, args, {
      stdio: 'inherit',
      env: { ...process.env, SPEC_VAULT_LAYOUT_OUT: outDir },
    }).status ?? 1;
} finally {
  rmSync(outDir, { recursive: true, force: true });
}
process.exit(code);

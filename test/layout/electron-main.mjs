// Runs inside Electron: opens each layout check's windows and prints PASS or FAIL per window.
import { app, BrowserWindow } from 'electron';
import { readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const outDir = process.argv.find(
  (a, i) => i > 0 && !a.startsWith('--') && a !== process.argv[1],
);

async function checkWindow(mod, { width, height, sidebarWidth }) {
  const win = new BrowserWindow({
    width,
    height,
    show: false,
    useContentSize: true,
    webPreferences: {
      contextIsolation: false,
      preload: join(here, 'stub-preload.cjs'),
    },
  });
  try {
    await win.loadFile(join(outDir, 'index.html'), {
      query: { specs: String(mod.specCount), sidebar: String(sidebarWidth) },
    });
    const exec = (js) => win.webContents.executeJavaScript(js);
    for (
      let i = 0;
      i < 100 && !(await exec(`!!document.querySelector('.side-foot')`));
      i++
    ) {
      await new Promise((r) => setTimeout(r, 100));
    }
    return await mod.check(exec);
  } catch (e) {
    return [`check crashed: ${e instanceof Error ? e.message : e}`];
  } finally {
    win.destroy();
  }
}

// Closing a window must not quit the app between checks.
app.on('window-all-closed', () => {});
// Not a top-level await: Electron holds "ready" until the main module finishes loading.
app.whenReady().then(async () => {
  let failed = false;
  for (const file of readdirSync(here)
    .filter((f) => f.endsWith('.layout.mjs'))
    .sort()) {
    const mod = (await import(pathToFileURL(join(here, file)).href)).default;
    for (const w of mod.windows) {
      const failures = await checkWindow(mod, w);
      const label = `${mod.name} (${w.width}×${w.height}, sidebar ${w.sidebarWidth})`;
      if (failures.length) failed = true;
      console.log(
        failures.length
          ? `FAIL ${label} — ${failures.join('; ')}`
          : `PASS ${label}`,
      );
    }
  }
  app.exit(failed ? 1 : 0);
});

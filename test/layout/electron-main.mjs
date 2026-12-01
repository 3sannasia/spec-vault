// Runs inside Electron: opens each layout check's windows and prints PASS or FAIL per window.
import { app, BrowserWindow } from 'electron';
import { readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
// run.mjs passes the folder in the environment: Electron keeps Chromium switches in argv, so argv is unreliable.
const outDir = process.env.SPEC_VAULT_LAYOUT_OUT;

async function checkWindow(mod, { width, height, sidebarWidth, query = {} }) {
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
      query: {
        specs: String(mod.specCount),
        sidebar: String(sidebarWidth),
        ...query,
      },
    });
    const exec = (js) => win.webContents.executeJavaScript(js);
    for (
      let i = 0;
      i < 100 && !(await exec(`!!document.querySelector('.side-foot')`));
      i++
    ) {
      await new Promise((r) => setTimeout(r, 100));
    }
    // The app fades and scales in for 0.3 s. Measure after that, or every size is 2% off.
    await new Promise((r) => setTimeout(r, 500));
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
    const exported = (await import(pathToFileURL(join(here, file)).href))
      .default;
    // A file exports one check or a list of them.
    for (const mod of [exported].flat()) {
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
  }
  app.exit(failed ? 1 : 0);
});

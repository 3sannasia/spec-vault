// v4 layout checks: [SB-29] icons at the right edge, [SB-32] top edges, [VIEW-08] history column, [VIEW-09] one-row toolbar, [SB-33] one-line footer.
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function until(exec, js) {
  for (let i = 0; i < 50; i++) {
    if (await exec(js)) return true;
    await sleep(100);
  }
  return false;
}

const clickTab = (name) =>
  `[...document.querySelectorAll('.tiles button')].find((b) => b.textContent.trim() === '${name}')?.click()`;
const openFirstSpec = `document.querySelector('.spec-name')?.click()`;
const tops = (sels) =>
  `(() => Object.fromEntries(${JSON.stringify(sels)}.map(([k, s]) => [k, document.querySelector(s)?.getBoundingClientRect().top])))()`;

function withinOne(name, t) {
  const vals = Object.entries(t);
  const missing = vals.filter(([, v]) => typeof v !== 'number');
  if (missing.length)
    return [`${missing.map(([k]) => k).join(', ')} not found`];
  const lo = Math.min(...vals.map(([, v]) => v));
  const hi = Math.max(...vals.map(([, v]) => v));
  return hi - lo <= 1
    ? []
    : [
        `${name} tops differ by ${(hi - lo).toFixed(1)} px (${vals.map(([k, v]) => `${k} ${v.toFixed(1)}`).join(', ')})`,
      ];
}

export default [
  {
    name: '[SB-29] Icons end at the right edge in Folders and Backup',
    specCount: 8,
    windows: [
      {
        width: 1000,
        height: 600,
        sidebarWidth: 260,
        query: { longName: '1', deleted: '2', connected: '1' },
      },
      {
        width: 1000,
        height: 600,
        sidebarWidth: 200,
        query: { longName: '1', deleted: '2', connected: '1' },
      },
    ],
    async check(exec) {
      const failures = [];
      // A Mac set to always show scroll bars, and Linux CI, give the list a 15 px scroll bar.
      await exec(`document.head.insertAdjacentHTML('beforeend',
        '<style>.side-scroll::-webkit-scrollbar { width: 15px }</style>')`);
      for (const view of ['Folders', 'Backup']) {
        await exec(clickTab(view));
        await until(
          exec,
          `!!document.querySelector('.side-scroll .spec-row, .side-scroll .folder-row')`,
        );
        // Open every closed group so all rows are in the layout.
        await exec(
          `[...document.querySelectorAll('.side-scroll [aria-expanded="false"]')].forEach((b) => b.click())`,
        );
        await sleep(200);
        const m = await exec(`(() => {
          const el = document.querySelector('.side-scroll');
          // The scroll area ends where its scroll bar starts, not at the outer edge.
          const sc = { right: el.getBoundingClientRect().left + el.clientLeft + el.clientWidth };
          const edge = (sel) =>
            [...document.querySelectorAll(sel)].map((e) => {
              const r = e.getBoundingClientRect();
              return sc.right - r.right;
            });
          const long = [...document.querySelectorAll('.spec-name')].find((n) =>
            n.textContent.startsWith('long-'),
          );
          return {
            // The status icon is the rightmost thing in every row.
            status: [...document.querySelectorAll('.spec-row .status-switch')].map(
              (sw) => sc.right - sw.getBoundingClientRect().right,
            ),
            hscroll: ['auto', 'scroll'].includes(getComputedStyle(document.querySelector('.side-scroll')).overflowX) && document.querySelector('.side-scroll').scrollWidth > document.querySelector('.side-scroll').clientWidth,
            remove: edge('.folder-remove'),
            del: edge('.spec-delete'),
            long: long
              ? getComputedStyle(long).textOverflow + '/' + (long.scrollWidth > long.clientWidth)
              : null,
          };
        })()`);
        if (m.hscroll) failures.push(`${view}: the list scrolls sideways`);
        if (!m.status.length) failures.push(`${view}: no status icons found`);
        if (view === 'Folders' && !m.remove.length)
          failures.push(`${view}: no project folder icons found`);
        if (view === 'Folders' && !m.del.length)
          failures.push(`${view}: no Deleted x found`);
        for (const [kind, list] of [
          ['status icon', m.status],
          ['folder icon', m.remove],
          ['Deleted x', m.del],
        ])
          for (const gap of list)
            if (!(gap >= -0.5 && gap <= 4))
              failures.push(
                `${view}: a ${kind} ends ${gap.toFixed(1)} px from the right edge`,
              );
        if (m.long === null) failures.push(`${view}: long name not found`);
        else if (!m.long.startsWith('ellipsis/true'))
          failures.push(
            `${view}: long name is not cut with an ellipsis (${m.long})`,
          );
      }
      return failures;
    },
  },
  {
    name: '[SB-32] Top edges line up',
    specCount: 8,
    windows: [
      { width: 1000, height: 600, sidebarWidth: 260 },
      { width: 760, height: 600, sidebarWidth: 200 },
    ],
    async check(exec) {
      const failures = [
        ...withinOne(
          'search page',
          await exec(
            tops([
              ['search box', '.sbox'],
              ['heading', '.page-head'],
            ]),
          ),
        ),
      ];
      await exec(openFirstSpec);
      await until(exec, `!!document.querySelector('.hist-head')`);
      failures.push(
        ...withinOne(
          'viewer',
          await exec(
            tops([
              ['search box', '.sbox'],
              ['toolbar', '.vbar'],
              ['Version history', '.hist-head'],
            ]),
          ),
        ),
      );
      const card = await exec(
        `(() => ({ bar: document.querySelector('.vbar')?.getBoundingClientRect().bottom, card: document.querySelector('.viewer .page')?.getBoundingClientRect().top }))()`,
      );
      if (typeof card.bar !== 'number' || typeof card.card !== 'number')
        failures.push('toolbar or page card not found');
      else if (card.card < card.bar)
        failures.push(
          `the page card starts at ${card.card.toFixed(1)} px, above the toolbar's bottom (${card.bar.toFixed(1)} px)`,
        );
      return failures;
    },
  },
  {
    name: '[VIEW-08] Version history stays a column beside the text',
    specCount: 8,
    windows: [
      { width: 760, height: 600, sidebarWidth: 200, query: { history: '420' } },
      { width: 760, height: 600, sidebarWidth: 260, query: { history: '200' } },
    ],
    async check(exec) {
      await exec(openFirstSpec);
      await until(exec, `!!document.querySelector('.hist-head')`);
      const m = await exec(`(() => {
        const r = (s) => document.querySelector(s)?.getBoundingClientRect();
        const text = r('.viewer > .page-wrap'), hist = r('.hist'), label = r('.hist-head span');
        return {
          text, hist, labelHeight: label?.height,
          min: parseFloat(getComputedStyle(document.querySelector('.hist')).minWidth),
          innerWidth,
        };
      })()`);
      if (!m.text || !m.hist) return ['text column or history not found'];
      const failures = [];
      if (m.hist.left < m.text.right - 0.5)
        failures.push(
          `history starts at ${m.hist.left}, over the text that ends at ${m.text.right}`,
        );
      if (m.hist.top !== m.text.top)
        failures.push('history is not beside the text');
      if (m.text.width < 320)
        failures.push(`the text is ${m.text.width} px wide, under 320`);
      if (m.hist.width < m.min - 0.5)
        failures.push(
          `history is ${m.hist.width} px, under its minimum ${m.min}`,
        );
      if (m.hist.right > m.innerWidth + 0.5)
        failures.push(`history ends at ${m.hist.right}, outside the window`);
      if (m.labelHeight > 30)
        failures.push(
          `the Version history heading wraps (${m.labelHeight} px tall)`,
        );
      return failures;
    },
  },
  {
    name: '[VIEW-09] Toolbar stays one 32 px row with a long name',
    specCount: 8,
    windows: [
      {
        width: 760,
        height: 600,
        sidebarWidth: 420,
        query: { longName: '1', history: '420' },
      },
      {
        width: 760,
        height: 600,
        sidebarWidth: 200,
        query: { longName: '1' },
      },
    ],
    async check(exec) {
      await exec(openFirstSpec);
      await until(exec, `!!document.querySelector('.vbar .ib')`);
      const m = await exec(`(() => {
        const bar = document.querySelector('.vbar').getBoundingClientRect();
        const wrap = document.querySelector('.viewer > .page-wrap').getBoundingClientRect();
        return {
          height: bar.height, wrapRight: wrap.right, innerWidth,
          btns: [...document.querySelectorAll('.vbar .ib')].map((b) => {
            const r = b.getBoundingClientRect();
            return { top: r.top, bottom: r.bottom, left: r.left, right: r.right };
          }),
        };
      })()`);
      const failures = [];
      if (m.height !== 32)
        failures.push(`the toolbar is ${m.height} px tall, not 32`);
      if (!m.btns.length) failures.push('no toolbar buttons');
      for (const b of m.btns) {
        if (b.right > m.innerWidth || b.left < 0)
          failures.push(
            `a button is outside the window (${b.left}-${b.right})`,
          );
        if (b.right > m.wrapRight + 0.5)
          failures.push(
            `a button ends at ${b.right}, past the text column (${m.wrapRight})`,
          );
        if (b.bottom - b.top > 32 || Math.abs(b.top - m.btns[0].top) > 0.5)
          failures.push('buttons are not on one row');
      }
      return failures;
    },
  },
  {
    id: 'SB-33',
    name: '[SB-33] Footer status never overlaps its action',
    specCount: 8,
    windows: ['', 'idle', 'error', 'paused'].flatMap((github) =>
      [200, 260].map((sidebarWidth) => ({
        width: 1000,
        height: 600,
        sidebarWidth,
        query: github ? { github } : {},
      })),
    ),
    async check(exec) {
      await until(
        exec,
        `!!document.querySelector('.footer-row .footer-action')`,
      );
      const m = await exec(`(() => {
        const s = document.querySelector('.footer-status')?.getBoundingClientRect();
        const a = document.querySelector('.footer-action')?.getBoundingClientRect();
        const add = [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Add folder')?.getBoundingClientRect();
        const foot = document.querySelector('.side-foot')?.getBoundingClientRect();
        return s && a && add && foot && { sr: s.right, st: s.top, sb: s.bottom, al: a.left, ar: a.right, at: a.top, ab: a.bottom, addTop: add.top, addH: add.height, fr: foot.right };
      })()`);
      if (!m) return ['footer status, action or Add folder not found'];
      const f = [];
      if (m.sr > m.al + 0.5)
        f.push(
          `status ends at ${m.sr.toFixed(1)}, past the action's start ${m.al.toFixed(1)}`,
        );
      if (m.at < m.st - 0.5 || (m.ab > m.sb + 0.5 && m.at > m.st + 4))
        f.push('action is not on the status row');
      if (m.sr > m.fr + 0.5)
        f.push(
          `status ends at ${m.sr.toFixed(1)}, past the sidebar (${m.fr.toFixed(1)})`,
        );
      if (m.ar > m.fr + 0.5)
        f.push(
          `action ends at ${m.ar.toFixed(1)}, past the sidebar (${m.fr.toFixed(1)})`,
        );
      if (m.addTop < m.sb) f.push('Add folder overlaps the status');
      if (Math.abs(m.addH - 34) > 0.5)
        f.push(`Add folder is ${m.addH} px tall, not 34`);
      return f;
    },
  },
  {
    name: '[PICK-02] the dialog list scrolls inside the dialog and the buttons stay visible',
    specCount: 2,
    windows: [
      {
        width: 760,
        height: 440,
        sidebarWidth: 260,
        query: { choose: '1' },
      },
    ],
    async check(exec) {
      await until(
        exec,
        `!![...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Add folder')`,
      );
      await exec(
        `[...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Add folder')?.click()`,
      );
      if (!(await until(exec, `!!document.querySelector('.pick-dialog')`)))
        return ['the Choose files dialog did not open'];
      await sleep(200);
      const m = await exec(`(() => {
        const d = document.querySelector('.pick-dialog').getBoundingClientRect();
        const l = document.querySelector('.pick-list');
        const add = [...document.querySelectorAll('.pick-dialog button')].find((b) => b.textContent.trim() === 'Add folder')?.getBoundingClientRect();
        return { bottom: d.bottom, vh: window.innerHeight, addTop: add?.top, addBottom: add?.bottom, scroll: l.scrollHeight, client: l.clientHeight };
      })()`);
      const f = [];
      if (m.bottom > m.vh + 0.5)
        f.push(
          `dialog ends at ${m.bottom.toFixed(1)}, below the window (${m.vh})`,
        );
      if (typeof m.addTop !== 'number') f.push('Add folder button not found');
      else if (m.addTop < 0 || m.addBottom > m.vh + 0.5)
        f.push(
          `Add folder button is outside the window (${m.addTop}-${m.addBottom})`,
        );
      if (!(m.scroll > m.client))
        f.push(
          `list does not scroll (scrollHeight ${m.scroll}, clientHeight ${m.client})`,
        );
      return f;
    },
  },
];

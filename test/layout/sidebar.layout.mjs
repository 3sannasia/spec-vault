// [SB-26] The sidebar's footer stays in view however many specs there are.
export default {
  id: 'SB-26',
  name: '[SB-26] Sidebar fits the window',
  specCount: 60,
  windows: [
    { width: 1000, height: 440, sidebarWidth: 260 },
    { width: 1000, height: 440, sidebarWidth: 200 },
    { width: 1000, height: 440, sidebarWidth: 420 },
  ],
  async check(exec) {
    const m = await exec(`(() => {
      const r = (sel) => document.querySelector(sel)?.getBoundingClientRect();
      const scroll = document.querySelector('.side-scroll');
      const add = [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Add folder');
      return {
        scrollHeight: scroll?.scrollHeight, clientHeight: scroll?.clientHeight,
        footBottom: r('.side-foot')?.bottom, addBottom: add?.getBoundingClientRect().bottom,
        sideHeight: r('.side')?.height, innerHeight,
      };
    })()`);
    const failures = [];
    if (!(m.scrollHeight > m.clientHeight))
      failures.push(
        `the folder list does not scroll (${m.scrollHeight} vs ${m.clientHeight})`,
      );
    if (!(m.footBottom <= m.innerHeight))
      failures.push(
        `the footer ends at ${m.footBottom}, below the window (${m.innerHeight})`,
      );
    if (!(m.addBottom <= m.innerHeight))
      failures.push(
        `Add folder ends at ${m.addBottom}, below the window (${m.innerHeight})`,
      );
    if (!(m.sideHeight <= m.innerHeight))
      failures.push(
        `the sidebar is ${m.sideHeight} tall in a ${m.innerHeight} window`,
      );
    return failures;
  },
};

// node test/e2e.js <url> <outdir> — chạy vài ván thật trong Chromium (WebGL swiftshader), chụp màn hình.
const { chromium } = require(process.env.PWC || 'playwright-core');
const fs = require('fs');
const url = process.argv[2] || 'http://127.0.0.1:8123/', out = process.argv[3] || '/tmp/bc';
fs.mkdirSync(out, { recursive: true });
const exe = fs.readdirSync(process.env.HOME + '/.cache/ms-playwright').filter(d => /^chromium-\d/.test(d)).map(d => process.env.HOME + '/.cache/ms-playwright/' + d + '/chrome-linux64/chrome').find(f => fs.existsSync(f));
(async () => {
  const b = await chromium.launch({ executablePath: exe, args: [...(process.env.HRR ? ['--host-resolver-rules=' + process.env.HRR] : []), '--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const errs = [];
  async function run(vp, tag, rounds) {
    const ctx = await b.newContext({ viewport: vp, deviceScaleFactor: 1, isMobile: !!vp.mobile, hasTouch: !!vp.mobile });
    const p = await ctx.newPage();
    p.on('pageerror', e => errs.push(tag + ': ' + e.message)); p.on('console', m => { if (m.type() === 'error') errs.push(tag + ' console: ' + m.text()); });
    await p.goto(url); await p.waitForFunction(() => window.game);
    await p.waitForTimeout(800);
    await p.screenshot({ path: `${out}/${tag}-0-bet.png` });
    const res = [];
    for (let r = 0; r < rounds; r++) {
      await p.evaluate(() => { game.bet('cua'); game.bet('bau'); });
      await p.keyboard.down('Space'); await p.waitForTimeout(700 + r * 150);
      if (r === 0) await p.screenshot({ path: `${out}/${tag}-1-shake.png` });
      await p.keyboard.up('Space');
      await p.waitForFunction(() => game.state.locked, null, { timeout: 240000 });
      if (r === 0) await p.screenshot({ path: `${out}/${tag}-2-predict.png` });
      await p.waitForFunction(() => game.scene === 'covered', null, { timeout: 240000 });
      await p.keyboard.press('KeyO');
      await p.waitForFunction(() => game.scene === 'done', null, { timeout: 60000 });
      await p.waitForTimeout(400);
      if (r === 0) await p.screenshot({ path: `${out}/${tag}-3-open.png` });
      res.push(await p.evaluate(() => ({ locked: game.state.locked.join(','), result: game.state.result.join(','), pts: game.state.pts })));
    }
    const over = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    console.log(tag, JSON.stringify(res), 'overflowX', over);
    await ctx.close();
  }
  if (!process.env.PHONE_ONLY) await run({ width: 1920, height: 1080 }, 'desk', +process.argv[4] || 3);
  await run({ width: 390, height: 844, mobile: true }, 'phone', 1);
  console.log('errors', errs.length ? errs : 'none');
  await b.close();
})();

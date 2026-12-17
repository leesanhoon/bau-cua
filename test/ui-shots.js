// node test/ui-shots.js <base> <out> — chụp 3 tab trên máy tính + điện thoại, có dạy nhanh vài mẫu và 60 ván giả.
const { chromium } = require(process.env.PWC);
const fs = require('fs');
const BASE = process.argv[2], OUT = process.argv[3]; fs.mkdirSync(OUT, { recursive: true });
const exe = fs.readdirSync(process.env.HOME + '/.cache/ms-playwright').filter(d => /^chromium-\d/.test(d)).map(d => process.env.HOME + '/.cache/ms-playwright/' + d + '/chrome-linux64/chrome').find(f => fs.existsSync(f));
(async () => {
  const b = await chromium.launch({ executablePath: exe, args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', ...(process.env.HRR ? ['--host-resolver-rules=' + process.env.HRR] : [])] });
  const gen = await b.newPage({ viewport: { width: 1300, height: 1000 } });
  await gen.goto((process.env.GEN || BASE) + '/test/photogen.html'); await gen.waitForFunction(() => window.ready);
  const shots = []; for (let i = 0; i < 8; i++) shots.push(await gen.evaluate(s => window.shot(s), 900 + i));
  const errs = [];
  for (const [tag, vp] of [['desk', { width: 1920, height: 1080 }], ['phone', { width: 390, height: 844, isMobile: true, hasTouch: true }]]) {
    const ctx = await b.newContext({ viewport: { width: vp.width, height: vp.height }, isMobile: !!vp.isMobile, hasTouch: !!vp.hasTouch });
    const p = await ctx.newPage(); p.on('pageerror', e => errs.push(tag + ' ' + e.message));
    p.on('response', r => { if (r.status() >= 400) errs.push(tag + ' ' + r.status() + ' ' + r.url()); });
    await p.goto(BASE + '/' + (process.env.PAGE || 'game/')); await p.waitForFunction(() => window.app);
    await p.waitForTimeout(800); await p.screenshot({ path: `${OUT}/${tag}-0-empty.png`, fullPage: false });
    await p.evaluate(() => app.ensureModel());
    // dạy nhanh 6 ảnh
    for (let i = 0; i < 6; i++) await p.evaluate(async (s) => {
      const im = new Image(); im.src = s.png; await im.decode();
      const src = app.toSource(im, im.naturalWidth, im.naturalHeight), k = src.width / 1280, ed = app.teachEd; ed.src = src; ed.boxes = [];
      s.boxes.forEach((bx, j) => { const bb = ed.add(bx.x * k, bx.y * k, bx.s * k * 1.1, true); bb.label = s.faces[j]; bb.user = true; });
      await ed.teachConfirmed(false); ed.src = null;
    }, shots[i]);
    // đọc 1 ảnh mới
    await p.evaluate(async (s) => { const im = new Image(); im.src = s.png; await im.decode(); await app.showSource(app.toSource(im, im.naturalWidth, im.naturalHeight)); }, shots[7]);
    await p.waitForTimeout(500);
    const r = await p.evaluate(() => ({ n: app.readEd.boxes.length, labels: app.readEd.boxes.map(b => b.label), save: !document.getElementById('save').disabled }));
    console.log(tag, 'read: boxes', r.n, 'labels', r.labels.join(''), 'truth', shots[7].faces.join(''), 'save enabled', r.save);
    await p.screenshot({ path: `${OUT}/${tag}-1-read.png`, fullPage: tag === 'phone' });
    if (r.save) { await p.click('#save'); await p.waitForTimeout(600); }
    // tab dạy
    await p.click('#t-teach'); await p.waitForTimeout(400); await p.screenshot({ path: `${OUT}/${tag}-2-teach.png` });
    // 60 ván nhập tay giả, lệch về Cua
    await p.click('#t-stats'); await p.click('#manualBtn');
    await p.evaluate(async () => {
      let a = 12345; const rnd = () => { a = (a * 16807) % 2147483647; return a / 2147483647; };
      const w = [1, 1.7, 1, 1, 1, 1], s = w.reduce((x, y) => x + y), pick = () => { let u = rnd() * s; for (let i = 0; i < 6; i++) { u -= w[i]; if (u < 0) return i; } return 5; };
      const tiles = document.querySelectorAll('#manualBoard .tile');
      for (let r = 0; r < 60; r++) { for (let k = 0; k < 3; k++) { tiles[pick()].click(); await new Promise(z => setTimeout(z, 2)); } await new Promise(z => setTimeout(z, 4)); }
    });
    await p.waitForTimeout(700); await p.click('#manualBtn');
    const v = await p.evaluate(() => ({ verdict: document.getElementById('verdict').innerText.split('\n')[0], rounds: app.rounds.length, ox: document.documentElement.scrollWidth - innerWidth }));
    console.log(tag, 'stats', JSON.stringify(v));
    await p.screenshot({ path: `${OUT}/${tag}-3-stats.png`, fullPage: tag === 'phone' });
    await ctx.close();
  }
  console.log('errors', errs.length ? errs : 'none');
  await b.close();
})();

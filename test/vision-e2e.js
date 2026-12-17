// node test/vision-e2e.js [train] [test] — dựng ảnh 3D giả "chụp thật", dạy máy bằng nhãn đúng, rồi đo tìm viên + đọc mặt trên ảnh mới.
const { chromium } = require(process.env.PWC || 'playwright-core');
const fs = require('fs');
const BASE = process.env.BASE || 'http://127.0.0.1:8123';
const NTRAIN = +process.argv[2] || 40, NTEST = +process.argv[3] || 30, OUT = process.env.OUT || '/tmp/bcv';
fs.mkdirSync(OUT, { recursive: true });
const exe = fs.readdirSync(process.env.HOME + '/.cache/ms-playwright').filter(d => /^chromium-\d/.test(d)).map(d => process.env.HOME + '/.cache/ms-playwright/' + d + '/chrome-linux64/chrome').find(f => fs.existsSync(f));
(async () => {
  const b = await chromium.launch({ executablePath: exe, args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const gen = await b.newPage({ viewport: { width: 1300, height: 1000 } });
  await gen.goto(BASE + '/test/photogen.html'); await gen.waitForFunction(() => window.ready);
  const shots = [];
  for (let i = 0; i < NTRAIN + NTEST; i++) shots.push(await gen.evaluate(s => window.shot(s), 500 + i));
  fs.writeFileSync(OUT + '/sample0.jpg', Buffer.from(shots[NTRAIN].png.split(',')[1], 'base64'));
  fs.writeFileSync(OUT + '/sample1.jpg', Buffer.from(shots[NTRAIN + 1].png.split(',')[1], 'base64'));
  const p = await b.newPage({ viewport: { width: 1920, height: 1080 } });
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto(BASE + '/game/'); await p.waitForFunction(() => window.app);
  await p.evaluate(() => app.ensureModel());
  const t0 = Date.now();
  // dạy
  for (let i = 0; i < NTRAIN; i++) {
    await p.evaluate(async (s) => {
      const im = new Image(); im.src = s.png; await im.decode();
      const src = app.toSource(im, im.naturalWidth, im.naturalHeight), k = src.width / 1280;
      const ed = app.teachEd; ed.src = src; ed.boxes = [];
      s.boxes.forEach((bx, j) => { const b = ed.add(bx.x * k, bx.y * k, bx.s * k * 1.1, true); b.label = s.faces[j]; b.user = true; });
      await ed.teachConfirmed(false);
    }, shots[i]);
  }
  const teachMs = Date.now() - t0;
  // kiểm tra
  let det = 0, detTot = 0, hit = 0, tot = 0, roundsOk = 0, autoHit = 0, autoTot = 0; const t1 = Date.now();
  for (let i = NTRAIN; i < NTRAIN + NTEST; i++) {
    const r = await p.evaluate(async (s) => {
      const im = new Image(); im.src = s.png; await im.decode();
      const src = app.toSource(im, im.naturalWidth, im.naturalHeight), k = src.width / 1280;
      const found = BauVision.detect(src);
      // khớp ô tự tìm với ô thật
      const matched = s.boxes.map(bx => found.some(f => Math.hypot(f.x - bx.x * k, f.y - bx.y * k) < bx.s * k * 0.5));
      // đọc mặt trên ô thật (đo riêng bộ phân loại)
      const labels = s.boxes.map(bx => { const c = BauVision.classify(src, bx.x * k, bx.y * k, bx.s * k * 1.1); return c ? [c.label, c.conf] : [-1, 0]; });
      // đọc mặt trên ô tự tìm (luồng thật)
      const auto = found.map(f => { const c = BauVision.classify(src, f.x, f.y, f.s); let j = s.boxes.findIndex(bx => Math.hypot(f.x - bx.x * k, f.y - bx.y * k) < bx.s * k * 0.5); return { ok: j >= 0 && c.label === s.faces[j] }; });
      return { matched, labels, nfound: found.length, auto };
    }, shots[i]);
    detTot += 3; det += r.matched.filter(Boolean).length;
    let ok = 0; r.labels.forEach((l, j) => { tot++; if (l[0] === shots[i].faces[j]) { hit++; ok++; } });
    if (ok === 3) roundsOk++;
    r.auto.forEach(a => { autoTot++; if (a.ok) autoHit++; });
    if (i < NTRAIN + 3) console.log('test', i, 'faces', shots[i].faces.join(''), 'pred', r.labels.map(l => l[0] + '@' + l[1].toFixed(2)).join(' '), 'found', r.nfound);
  }
  const loo = await p.evaluate(() => app.evaluate());
  console.log(`train ${NTRAIN} ảnh (${NTRAIN * 3} viên) dạy ${teachMs} ms`);
  console.log(`tìm viên tự động: ${det}/${detTot}; đọc mặt trên ô đúng: ${hit}/${tot} (${Math.round(hit / tot * 100)}%); ván đọc đúng cả 3: ${roundsOk}/${NTEST}; luồng tự động đúng: ${autoHit}/${detTot}`);
  console.log('kiểm tra giấu-từng-mẫu trong app:', JSON.stringify(loo), 'thời gian đọc/ảnh', ((Date.now() - t1) / NTEST).toFixed(0), 'ms');
  console.log('errors', errs.length ? errs : 'none');
  await b.close();
})();

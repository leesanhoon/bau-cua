// In-page accuracy + liveness: manual stepping, many rounds.
const { chromium } = require(process.env.PWC);
const fs = require('fs');
const exe = fs.readdirSync(process.env.HOME + '/.cache/ms-playwright').filter(d => /^chromium-\d/.test(d)).map(d => process.env.HOME + '/.cache/ms-playwright/' + d + '/chrome-linux64/chrome').find(f => fs.existsSync(f));
(async () => {
  const b = await chromium.launch({ executablePath: exe, args: ['--no-sandbox'] });
  const p = await b.newPage({ viewport: { width: 800, height: 600 } });
  p.on('pageerror', e => console.log('ERR', e.message));
  await p.goto('http://127.0.0.1:8123/?manual=1&render=cheap'); await p.waitForFunction(() => window.game);
  let hit = 0, all = 0, stuck = 0;
  for (let r = 0; r < +(process.argv[2] || 15); r++) {
    const o = await p.evaluate(async (r) => {
      game.hold(0.6 + (r % 5) * 0.25);
      for (let i = 0; i < 40 && game.scene === 'slam'; i++) game.step(1);
      let k = 0;
      while (game.scene === 'rolling' && k < 120 * 12) { game.step(6); k += 6; if (!game.state.locked && game.state.pred) await new Promise(r => setTimeout(r, 0)); }
      const t0 = Date.now(); while (!game.state.locked && Date.now() - t0 < 60000) await new Promise(r => setTimeout(r, 50));
      const res = { scene: game.scene, k, locked: game.state.locked, faces: game.world.dice.map(b => BauSim.faceUp(b)) };
      game.open(); return res;
    }, r);
    await p.waitForFunction(() => game.scene === 'done', null, { timeout: 30000 }).catch(() => {});
    const f = o.faces.map(x => x.face); const h = o.locked ? o.locked.filter((x, i) => x === f[i]).length : 0;
    hit += h; all += 3; if (o.scene !== 'covered') stuck++;
    console.log(r, o.scene, o.k, 'locked', o.locked && o.locked.join(''), 'truth', f.join(''), 'flat', o.faces.map(x => x.flat.toFixed(2)).join(','));
  }
  console.log('accuracy', hit + '/' + all, 'stuck', stuck);
  await b.close();
})();

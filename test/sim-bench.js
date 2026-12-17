// node test/sim-bench.js [rounds] — kiểm: phân bố mặt đều, dự đoán chính xác tăng dần theo thời gian quan sát, tốc độ rollout.
const fs = require('fs'), path = require('path');
const G = path.join(__dirname, '..', 'game');
global.self = globalThis;
eval(fs.readFileSync(path.join(G, 'vendor/cannon.js'), 'utf8') + ';globalThis.CANNON=CANNON;');
eval(fs.readFileSync(path.join(G, 'sim.js'), 'utf8'));
const S = globalThis.BauSim;
const ROUNDS = +process.argv[2] || 40, N = +process.argv[3] || 12, OBS = [0, 0.15, 0.3, 0.5, 0.8];
const counts = [0, 0, 0, 0, 0, 0], hit = OBS.map(() => 0); let total = 0, rollMs = 0, rolls = 0, cocked = 0, escaped = 0;
const pw = S.makeWorld();
for (let r = 0; r < ROUNDS; r++) {
  const W = S.makeWorld();
  S.playRound(W, 1000 + r, 0.9 + (r % 5) * 0.2);
  const t0 = W.t, snaps = {};
  let calm = 0, nudges = 0;
  for (let k = 0; k < 120 * 6; k++) {
    for (const o of OBS) if (!snaps[o] && W.t - t0 >= o) snaps[o] = S.snapshot(W);
    S.stepWorld(W);
    if (k % 6 === 0) { if (S.settled(W) && W.t - t0 > 0.85) { calm++; if (calm > 2) { if (nudges < 6 && S.nudgeCocked(W)) { nudges++; calm = 0; } else break; } } else calm = 0; }
  }
  const truth = W.dice.map(b => S.faceUp(b));
  truth.forEach(f => { counts[f.face]++; if (f.flat < 0.97) cocked++; });
  W.dice.forEach(b => { if (Math.hypot(b.position.x, b.position.z) > 3 || b.position.y < -0.2 || b.position.y > 2.5) escaped++; });
  OBS.forEach((o, oi) => {
    const hist = [0, 1, 2].map(() => [0, 0, 0, 0, 0, 0]);
    const rng = S.rng(r * 77 + oi);
    for (let n = 0; n < N; n++) {
      const a = Date.now(); const res = S.rollout(pw, snaps[o], 1, rng, 4); rollMs += Date.now() - a; rolls++;
      res.faces.forEach((f, i) => hist[i][f]++);
    }
    hist.forEach((h, i) => { if (h.indexOf(Math.max(...h)) === truth[i].face) hit[oi]++; });
  });
  total += 3;
}
console.log('faces', S.ANIMALS.map((a, i) => a + ':' + counts[i]).join(' '), 'cocked', cocked, 'escaped', escaped);
console.log('accuracy by obs time after slam:', OBS.map((o, i) => o + 's=' + Math.round(hit[i] / total * 100) + '%').join('  '));
console.log('rollout avg ms', (rollMs / rolls).toFixed(1));

// node test/stats.test.js — kiểm p-value chi bình phương và phát hiện lệch.
const fs = require('fs'), path = require('path'), assert = require('assert');
global.self = globalThis;
eval(fs.readFileSync(path.join(__dirname, '..', 'game', 'stats.js'), 'utf8'));
const S = globalThis.BauStats;
// giá trị tra bảng: chi2 df=5 tại 11.0705 -> p=0.05 ; 15.0863 -> 0.01 ; 1.6103 -> 0.90
assert(Math.abs(S.chiSquareP(11.0705, 5) - 0.05) < 1e-3);
assert(Math.abs(S.chiSquareP(15.0863, 5) - 0.01) < 1e-3);
assert(Math.abs(S.chiSquareP(1.6103, 5) - 0.90) < 1e-3);
assert(Math.abs(S.chiSquareP(3, 2) - Math.exp(-1.5)) < 1e-9);
assert.strictEqual(S.payout({ cua: 100, bau: 50 }, [1, 1, 3]), 200 - 50);
function rng(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
function sim(n, w, seed) {
  const r = rng(seed), cum = []; let s = 0; w.forEach(x => cum.push(s += x));
  const pick = () => { const u = r() * s; return cum.findIndex(c => u < c); };
  return Array.from({ length: n }, () => ({ faces: [pick(), pick(), pick()] }));
}
// xúc xắc đều: tỉ lệ báo "lệch" (p<0.01) ~1%
let fp = 0; for (let k = 0; k < 400; k++) if (S.analyse(sim(100, [1, 1, 1, 1, 1, 1], k)).level === 'biased') fp++;
// xúc xắc lệch: cua ra 25% thay vì 16.7%
let tp = 0; for (let k = 0; k < 200; k++) if (S.analyse(sim(200, [1, 1.8, 1, 1, 1, 1], 9000 + k)).level === 'biased') tp++;
console.log('fair dice flagged biased:', fp + '/400', ' biased dice (cua≈26%, 200 ván) flagged:', tp + '/200');
assert(fp < 12); assert(tp > 120);
const few = S.analyse(sim(10, [1, 1, 1, 1, 1, 1], 1)); assert.strictEqual(few.level, 'few');
console.log('ok');

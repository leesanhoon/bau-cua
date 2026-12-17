/* Thống kê độ lệch xúc xắc bầu cua. Thuần JS, không DOM — chạy được cả trong node để test. */
(function (root) {
  var ANIMALS = ['bau', 'cua', 'tom', 'ca', 'ga', 'nai'];
  var NAMES = { bau: 'Bầu', cua: 'Cua', tom: 'Tôm', ca: 'Cá', ga: 'Gà', nai: 'Nai' };

  // ln Gamma (Lanczos)
  function lgamma(x) {
    var g = 7, c = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313,
      -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
    if (x < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * x)) - lgamma(1 - x);
    x -= 1; var a = c[0], t = x + g + 0.5;
    for (var i = 1; i < g + 2; i++) a += c[i] / (x + i);
    return 0.5 * Math.log(2 * Math.PI) + (x + 0.5) * Math.log(t) - t + Math.log(a);
  }
  // P(a,x) chuẩn hoá dưới, trả về Q = 1-P (đuôi trên)
  function gammaQ(a, x) {
    if (x <= 0) return 1;
    if (x < a + 1) {
      var sum = 1 / a, del = sum, ap = a;
      for (var n = 0; n < 500; n++) { ap++; del *= x / ap; sum += del; if (Math.abs(del) < Math.abs(sum) * 1e-12) break; }
      return 1 - sum * Math.exp(-x + a * Math.log(x) - lgamma(a));
    }
    var b = x + 1 - a, c = 1e300, d = 1 / b, h = d;
    for (var i = 1; i < 500; i++) {
      var an = -i * (i - a); b += 2; d = an * d + b; if (Math.abs(d) < 1e-300) d = 1e-300;
      c = b + an / c; if (Math.abs(c) < 1e-300) c = 1e-300; d = 1 / d; var del2 = d * c; h *= del2;
      if (Math.abs(del2 - 1) < 1e-12) break;
    }
    return Math.exp(-x + a * Math.log(x) - lgamma(a)) * h;
  }
  function chiSquareP(chi2, df) { return gammaQ(df / 2, chi2 / 2); }

  // nhị thức: P(X >= k) với X~Bin(n,p) (dùng cho bộ ba giống nhau)
  function binomUpper(k, n, p) {
    if (k <= 0) return 1;
    var s = 0;
    for (var i = k; i <= n; i++) s += Math.exp(lgamma(n + 1) - lgamma(i + 1) - lgamma(n - i + 1) + i * Math.log(p) + (n - i) * Math.log(1 - p));
    return Math.min(1, s);
  }

  /* rounds: [{faces:[i,i,i]}] với i = chỉ số con vật 0..5 */
  function analyse(rounds) {
    var n = rounds.length, counts = [0, 0, 0, 0, 0, 0], triples = 0, perPos = [0, 1, 2].map(function () { return [0, 0, 0, 0, 0, 0]; });
    rounds.forEach(function (r) {
      r.faces.forEach(function (f, i) { counts[f]++; perPos[i][f]++; });
      if (r.faces[0] === r.faces[1] && r.faces[1] === r.faces[2]) triples++;
    });
    var total = n * 3, exp = total / 6, chi2 = 0;
    counts.forEach(function (c) { chi2 += exp ? (c - exp) * (c - exp) / exp : 0; });
    var p = total ? chiSquareP(chi2, 5) : 1;
    var share = counts.map(function (c) { return total ? c / total : 0; });
    // z từng con (nhị thức xấp xỉ chuẩn)
    var sd = Math.sqrt(total * (1 / 6) * (5 / 6));
    var z = counts.map(function (c) { return sd ? (c - exp) / sd : 0; });
    var tripleP = binomUpper(triples, n, 1 / 36);
    var verdict, level;
    if (n < 30) { level = 'few'; verdict = 'Mới có ' + n + ' ván. Cần ít nhất 30 ván (tốt nhất trên 100) thì mới kết luận được, ít hơn thì chênh lệch chủ yếu là do may rủi.'; }
    else if (p < 0.01) { level = 'biased'; verdict = 'Có dấu hiệu lệch rõ: nếu xúc xắc đều thì chỉ khoảng ' + pctText(p) + ' khả năng ra phân bố chênh như thế này.'; }
    else if (p < 0.05) { level = 'maybe'; verdict = 'Hơi đáng ngờ: chênh lệch hiếm gặp (khả năng ' + pctText(p) + ' nếu xúc xắc đều). Ghi thêm ván để chắc chắn.'; }
    else { level = 'fair'; verdict = 'Chưa thấy lệch: chênh lệch hiện tại nằm trong mức may rủi bình thường (khả năng ' + pctText(p) + ').'; }
    var hot = [], cold = [];
    z.forEach(function (v, i) { if (n >= 30 && v > 2.5) hot.push(i); if (n >= 30 && v < -2.5) cold.push(i); });
    return { n: n, total: total, counts: counts, share: share, expected: exp, chi2: chi2, p: p, z: z, triples: triples, tripleExpected: n / 36, tripleP: tripleP, perPos: perPos, verdict: verdict, level: level, hot: hot, cold: cold };
  }
  function pctText(p) {
    if (p < 0.001) return 'dưới 0,1%';
    var v = p * 100; return (v < 10 ? v.toFixed(1) : Math.round(v).toString()).replace('.', ',') + '%';
  }

  /* tiền cược điểm ảo: bets {bau:..}, faces [i,i,i] → số điểm thay đổi */
  function payout(bets, faces) {
    var d = 0;
    ANIMALS.forEach(function (a, i) {
      var b = bets[a] || 0; if (!b) return;
      var c = faces.filter(function (f) { return f === i; }).length;
      d += c ? b * c : -b;
    });
    return d;
  }

  root.BauStats = { ANIMALS: ANIMALS, NAMES: NAMES, analyse: analyse, chiSquareP: chiSquareP, binomUpper: binomUpper, payout: payout, pctText: pctText };
})(typeof self !== 'undefined' ? self : globalThis);

/* Nhận diện mặt xúc xắc bầu cua trên máy (offline):
   MobileNetV2 (đã tải sẵn trong vendor/) → vector đặc trưng → so láng giềng gần (kNN) với các mẫu người dùng đã dạy.
   Mẫu lưu trong IndexedDB của trình duyệt. */
(function (root) {
  var N_AUG = 8, SIZE = 224;
  var BG = 6;
  var model = null, samples = [], matrix = null, labelsT = null, matrixB = null, dirty = true, fracs = [];

  function load() {
    if (model) return Promise.resolve(model);
    return tf.ready().then(function () { return tf.loadGraphModel('vendor/mobilenet/model.json?v=__V__'); }).then(function (m) {
      model = m;
      tf.tidy(function () { model.predict(tf.zeros([1, SIZE, SIZE, 3])); }); // khởi động
      return m;
    });
  }

  /* cắt hình vuông quanh (x,y) cạnh s, xoay rot (rad), sáng br → canvas 224 */
  var tmp = document.createElement('canvas'); tmp.width = tmp.height = SIZE;
  function crop(src, x, y, s, rot, br, scale) {
    var c = document.createElement('canvas'); c.width = c.height = SIZE;
    var g = c.getContext('2d');
    g.fillStyle = '#808080'; g.fillRect(0, 0, SIZE, SIZE);
    g.save(); g.translate(SIZE / 2, SIZE / 2); g.rotate(rot || 0);
    var k = SIZE / (s * (scale || 1));
    g.scale(k, k);
    if (br && br !== 1) g.filter = 'brightness(' + br + ')';
    g.drawImage(src, -x, -y);
    g.restore();
    return c;
  }
  function augments(src, x, y, s, n, seed) {
    var out = [], r = seed || 1;
    function rnd() { r = (r * 16807) % 2147483647; return r / 2147483647; }
    for (var i = 0; i < n; i++) {
      var rot = i === 0 ? 0 : (i % 4) * Math.PI / 2 + (rnd() - 0.5) * 0.5;
      var dx = i ? (rnd() - 0.5) * s * 0.12 : 0, dy = i ? (rnd() - 0.5) * s * 0.12 : 0;
      out.push(crop(src, x + dx, y + dy, s, rot, i ? 0.8 + rnd() * 0.4 : 1, i ? 0.9 + rnd() * 0.25 : 1));
    }
    return out;
  }
  function embed(canvases) {
    return tf.tidy(function () {
      var x = tf.stack(canvases.map(function (c) { return tf.browser.fromPixels(c); })).toFloat().div(255);
      var e = model.predict(x);
      return e.div(e.norm('euclidean', 1, true));
    });
  }

  function toMat(list) {
    if (!list.length) return null;
    var d = list[0].emb.length, all = new Float32Array(list.length * d);
    list.forEach(function (s, i) { all.set(s.emb, i * d); });
    return tf.tensor2d(all, [list.length, d]);
  }
  function rebuild() {
    if (matrix) { matrix.dispose(); matrix = null; }
    if (matrixB) { matrixB.dispose(); matrixB = null; }
    var faces = samples.filter(function (s) { return s.label < BG; }), bg = samples.filter(function (s) { return s.label === BG; });
    matrix = toMat(faces); matrixB = toMat(bg);
    labelsT = faces.map(function (s) { return s.label; });
    dirty = false;
  }

  /* đọc một vùng: trả về {label, conf, scores[6]} hoặc null nếu chưa có mẫu */
  function classify(src, x, y, s) {
    if (dirty) rebuild();
    if (!matrix) return null;
    // trung bình trên 4 góc xoay để ổn định
    var views = [0, 1, 2, 3].map(function (k) { return crop(src, x, y, s, k * Math.PI / 2, 1, 1); });
    var q = embed(views);
    var sims = tf.tidy(function () { return tf.matMul(q, matrix, false, true); });
    var arr = sims.arraySync(); q.dispose(); sims.dispose();
    var scores = [0, 0, 0, 0, 0, 0], K = Math.min(9, labelsT.length);
    arr.forEach(function (row) {
      var idx = row.map(function (v, i) { return [v, i]; }).sort(function (a, b) { return b[0] - a[0]; }).slice(0, K);
      idx.forEach(function (p, rank) { scores[labelsT[p[1]]] += Math.exp((p[0] - idx[0][0]) * 20) / (1 + rank * 0.15); });
    });
    var tot = scores.reduce(function (a, b) { return a + b; }, 0) || 1;
    scores = scores.map(function (v) { return v / tot; });
    var best = scores.indexOf(Math.max.apply(null, scores));
    return { label: best, conf: scores[best], scores: scores };
  }

  /* thêm mẫu đã gán nhãn (tự sinh 8 biến thể xoay/sáng/dịch) */
  function teach(src, x, y, s, label, meta) {
    var ims = augments(src, x, y, s, N_AUG, Math.floor(x * 31 + y * 17 + label * 7) || 3);
    var e = embed(ims), data = e.arraySync(); e.dispose();
    var thumb = crop(src, x, y, s, 0, 1, 1), t = document.createElement('canvas'); t.width = t.height = 72; t.getContext('2d').drawImage(thumb, 0, 0, 72, 72);
    var group = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), label: label, thumb: t.toDataURL('image/jpeg', 0.8), ts: Date.now(), meta: meta || null };
    var added = data.map(function (v) { return { gid: group.id, label: label, emb: new Float32Array(v) }; });
    samples = samples.concat(added); dirty = true;
    return { group: group, embs: added };
  }

  function setSamples(list, fr) { samples = list; dirty = true; if (fr) fracs = fr; }
  function count() { var c = [0, 0, 0, 0, 0, 0]; samples.forEach(function (s) { if (s.label < BG) c[s.label]++; }); return c.map(function (v) { return v / N_AUG; }); }

  /* Mẫu nền: các mẩu ảnh không phải mặt trên xúc xắc (đĩa, khăn, mép viên, mặt bên) — để máy học tìm viên. */
  function teachBackground(src, boxes) {
    if (!boxes.length) return null;
    var s = boxes.reduce(function (a, b) { return a + b.s; }, 0) / boxes.length, W = src.width, H = src.height, r = 7 + boxes.length * 13 + Math.floor(boxes[0].x);
    function rnd() { r = (r * 16807) % 2147483647; return r / 2147483647; }
    function far(x, y, k) { return boxes.every(function (b) { return Math.hypot(x - b.x, y - b.y) > b.s * k; }); }
    var ims = [], tries = 0;
    while (ims.length < 10 && tries++ < 200) {
      var x = s / 2 + rnd() * (W - s), y = s / 2 + rnd() * (H - s);
      if (far(x, y, 1.1)) ims.push(crop(src, x, y, s * (0.8 + rnd() * 0.5), 0, 1, 1));
    }
    boxes.forEach(function (b) {
      for (var k = 0; k < 4; k++) {
        var a = k * Math.PI / 2 + rnd(), d = b.s * (0.55 + rnd() * 0.25);
        ims.push(crop(src, b.x + Math.cos(a) * d, b.y + Math.sin(a) * d, b.s, 0, 1, 1));
      }
    });
    var embs = [];
    for (var i = 0; i < ims.length; i += 16) { var e = embed(ims.slice(i, i + 16)); embs = embs.concat(e.arraySync()); e.dispose(); }
    var group = { id: 'bg' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), label: BG, ts: Date.now() };
    var added = embs.map(function (v) { return { gid: group.id, label: BG, emb: new Float32Array(v) }; });
    samples = samples.concat(added); dirty = true;
    return { group: group, embs: added };
  }

  /* Tìm viên bằng mẫu đã học: quét lưới cửa sổ, điểm = giống mặt xúc xắc − giống nền. */
  function topMean(simT, k) { var kk = Math.min(k, simT.shape[1]); return tf.topk(simT, kk).values.mean(1); }
  function scoreWindows(src, wins) {
    var out = [];
    for (var i = 0; i < wins.length; i += 24) {
      var part = wins.slice(i, i + 24);
      var sc = tf.tidy(function () {
        var q = embed(part.map(function (w) { return crop(src, w.x, w.y, w.s, 0, 1, 1); }));
        var f = topMean(tf.matMul(q, matrix, false, true), 3), b = topMean(tf.matMul(q, matrixB, false, true), 3);
        return f.sub(b);
      });
      out = out.concat(Array.prototype.slice.call(sc.dataSync())); sc.dispose();
    }
    return out;
  }
  function detectLearned(src) {
    if (dirty) rebuild();
    if (!matrix || !matrixB || matrix.shape[0] < 6 * N_AUG || !fracs.length) return null;
    var fr = fracs.slice().sort(function (a, b) { return a - b; }), med = fr[fr.length >> 1];
    var W = src.width, H = src.height, m = Math.min(W, H), cands = [];
    var s0 = med * m, st = s0 * 0.6;
    for (var y = s0 * 0.5; y <= H - s0 * 0.4; y += st) for (var x = s0 * 0.5; x <= W - s0 * 0.4; x += st) cands.push({ x: x, y: y, s: s0 });
    var sc = scoreWindows(src, cands);
    cands.forEach(function (c, i) { c.score = sc[i]; });
    cands.sort(function (a, b) { return b.score - a.score; });
    var picks = [];
    for (var i = 0; i < cands.length && picks.length < 3; i++) {
      var c = cands[i]; if (c.score <= 0) break;
      if (picks.every(function (p) { return Math.hypot(p.x - c.x, p.y - c.y) > Math.max(p.s, c.s) * 0.75; })) picks.push(c);
    }
    // tinh chỉnh 2 vòng: dời ±1/4 rồi ±1/8 ô, thử cỡ to/nhỏ
    return picks.map(function (p) {
      var cur = p;
      [0.25, 0.12].forEach(function (f, round) {
        var d = cur.s * f, opts = [cur];
        [[-d, 0], [d, 0], [0, -d], [0, d], [-d, -d], [d, d], [-d, d], [d, -d]].forEach(function (o) { opts.push({ x: cur.x + o[0], y: cur.y + o[1], s: cur.s }); });
        if (round === 0) [0.8, 1.2].forEach(function (k) { opts.push({ x: cur.x, y: cur.y, s: cur.s * k }); });
        var s2 = scoreWindows(src, opts), bi = s2.indexOf(Math.max.apply(null, s2));
        cur = { x: opts[bi].x, y: opts[bi].y, s: opts[bi].s, score: s2[bi] };
      });
      return cur;
    });
  }

  function detect(src) { var l = detectLearned(src); return l && l.length ? l : detectBright(src); }
  /* Tự tìm xúc xắc khi chưa học: vùng sáng ít màu (mặt xúc xắc trắng/kem), gần vuông. Trả về tối đa 3 ô {x,y,s}. */
  function detectBright(src) {
    var W = 200, H = Math.round(src.height / src.width * W), sc = src.width / W;
    var c = document.createElement('canvas'); c.width = W; c.height = H; var g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(src, 0, 0, W, H);
    var d = g.getImageData(0, 0, W, H).data, n = W * H, lum = new Float32Array(n), sat = new Float32Array(n);
    var sum = 0;
    for (var i = 0; i < n; i++) {
      var r = d[i * 4], gg = d[i * 4 + 1], b = d[i * 4 + 2], mx = Math.max(r, gg, b), mn = Math.min(r, gg, b);
      lum[i] = mx; sat[i] = mx ? (mx - mn) / mx : 0; sum += mx;
    }
    var mean = sum / n, thr = Math.max(150, Math.min(235, mean + 40));
    var mask = new Uint8Array(n);
    for (i = 0; i < n; i++) mask[i] = lum[i] >= thr && sat[i] < 0.38 ? 1 : 0;
    // đóng lỗ: mặt xúc xắc có hình vẽ tối → giãn rồi co
    mask = morph(mask, W, H, 2, true); mask = morph(mask, W, H, 2, false);
    var lab = new Int32Array(n), comps = [], id = 0, stack = [];
    for (i = 0; i < n; i++) {
      if (!mask[i] || lab[i]) continue;
      id++; var minx = W, miny = H, maxx = 0, maxy = 0, area = 0; stack.push(i); lab[i] = id;
      while (stack.length) {
        var p = stack.pop(), px = p % W, py = (p / W) | 0; area++;
        if (px < minx) minx = px; if (px > maxx) maxx = px; if (py < miny) miny = py; if (py > maxy) maxy = py;
        var nb = [p - 1, p + 1, p - W, p + W];
        for (var k = 0; k < 4; k++) { var q = nb[k]; if (q >= 0 && q < n && mask[q] && !lab[q] && Math.abs((q % W) - px) <= 1) { lab[q] = id; stack.push(q); } }
      }
      var bw = maxx - minx + 1, bh = maxy - miny + 1, fill = area / (bw * bh), asp = Math.min(bw, bh) / Math.max(bw, bh);
      if (area > n * 0.004 && area < n * 0.2 && asp > 0.45 && fill > 0.45 && minx > 0 && miny > 0 && maxx < W - 1 && maxy < H - 1)
        comps.push({ x: (minx + bw / 2) * sc, y: (miny + bh / 2) * sc, s: Math.max(bw, bh) * sc * 1.05, area: area, score: area * fill * asp });
    }
    comps.sort(function (a, b) { return b.score - a.score; });
    // giữ các ô cỡ tương đương ô lớn nhất
    if (comps.length) { var ref = comps[0].s; comps = comps.filter(function (o) { return o.s > ref * 0.5 && o.s < ref * 1.8; }); }
    return comps.slice(0, 3);
  }
  function morph(m, W, H, r, dilate) {
    var o = new Uint8Array(m.length);
    for (var y = 0; y < H; y++) for (var x = 0; x < W; x++) {
      var v = dilate ? 0 : 1;
      for (var dy = -r; dy <= r && (dilate ? !v : v); dy++) for (var dx = -r; dx <= r; dx++) {
        var xx = x + dx, yy = y + dy, s = (xx < 0 || yy < 0 || xx >= W || yy >= H) ? 0 : m[yy * W + xx];
        if (dilate && s) { v = 1; break; } if (!dilate && !s) { v = 0; break; }
      }
      o[y * W + x] = v;
    }
    return o;
  }

  root.BauVision = { load: load, classify: classify, teach: teach, teachBackground: teachBackground, detectLearned: detectLearned, BG: BG, setSamples: setSamples, count: count, detect: detect, crop: crop, N_AUG: N_AUG, get samples() { return samples; } };
})(window);

/* Bầu Cua Lab — đọc ván từ ảnh thật, dạy máy, thống kê độ lệch. */
(function () {
  var AN = BauStats.ANIMALS, NM = BauStats.NAMES, COLORS = ['#e0b354', '#ef7a4f', '#7cc471', '#6fb3e0', '#c58be0'];
  var $ = function (id) { return document.getElementById(id); };
  var fmt = function (n) { return Math.round(n).toLocaleString('vi-VN'); };
  var store = (function () { try { localStorage.setItem('_t', '1'); return localStorage; } catch (e) { var m = {}; return { getItem: function (k) { return m[k] || null; }, setItem: function (k, v) { m[k] = v; } }; } })();

  /* ---------------- dữ liệu ---------------- */
  var DB = null;
  function idb() {
    if (DB) return Promise.resolve(DB);
    return new Promise(function (res, rej) {
      var r = indexedDB.open('baucua-lab', 1);
      r.onupgradeneeded = function () { var d = r.result; d.createObjectStore('groups', { keyPath: 'id' }); d.createObjectStore('rounds', { keyPath: 'id' }); };
      r.onsuccess = function () { DB = r.result; res(DB); }; r.onerror = function () { rej(r.error); };
    });
  }
  function tx(storeName, mode, fn) {
    return idb().then(function (d) { return new Promise(function (res, rej) { var t = d.transaction(storeName, mode), s = t.objectStore(storeName), out = fn(s); t.oncomplete = function () { res(out && out.result !== undefined ? out.result : out); }; t.onerror = function () { rej(t.error); }; }); });
  }
  function all(storeName) { return idb().then(function (d) { return new Promise(function (res) { var r = d.transaction(storeName).objectStore(storeName).getAll(); r.onsuccess = function () { res(r.result || []); }; }); }); }

  var groups = [], rounds = [], pts = +(store.getItem('bc.pts') || 1000);
  function syncSamples() {
    var list = [];
    groups.forEach(function (g) { g.embs.forEach(function (e) { list.push({ gid: g.id, label: g.label, emb: e }); }); });
    var c = [0, 0, 0, 0, 0, 0], fr = [];
    groups.forEach(function (g) { if (g.label < 6) { c[g.label]++; if (g.frac) fr.push(g.frac); } });
    BauVision.setSamples(list, fr);
    $('teachBadge').textContent = faceGroups().length;
    renderProgress(c);
    return c;
  }
  function faceGroups() { return groups.filter(function (g) { return g.label < 6; }); }
  function saveGroup(g) { groups.push(g); syncSamples(); return tx('groups', 'readwrite', function (s) { return s.put(g); }); }

  /* ---------------- nạp model ---------------- */
  var ready = null;
  function ensureModel() {
    if (!ready) { $('loading').hidden = false; ready = BauVision.load().then(function () { $('loading').hidden = true; }, function (e) { $('loading').hidden = true; toast('Không nạp được bộ nhận diện: ' + e.message); ready = null; throw e; }); }
    return ready;
  }

  /* ---------------- ảnh nguồn ---------------- */
  function toSource(drawable, w, h) {
    var k = Math.min(1, 1600 / Math.max(w, h)), c = document.createElement('canvas');
    c.width = Math.round(w * k); c.height = Math.round(h * k);
    c.getContext('2d').drawImage(drawable, 0, 0, c.width, c.height); return c;
  }
  function fileToSource(file) {
    return new Promise(function (res, rej) {
      var url = URL.createObjectURL(file), im = new Image();
      im.onload = function () { var c = toSource(im, im.naturalWidth, im.naturalHeight); URL.revokeObjectURL(url); res(c); };
      im.onerror = function () { URL.revokeObjectURL(url); rej(new Error('Không đọc được ảnh')); };
      im.src = url;
    });
  }

  /* ---------------- trình chỉnh ô (dùng cho cả Đọc ván và Dạy máy) ---------------- */
  function Editor(canvas, list, opts) {
    this.cv = canvas; this.g = canvas.getContext('2d'); this.list = list; this.opts = opts || {};
    this.src = null; this.boxes = []; this.k = 1; this.drag = null;
    var self = this;
    canvas.addEventListener('pointerdown', function (e) { self.down(e); });
    canvas.addEventListener('pointermove', function (e) { self.move(e); });
    ['pointerup', 'pointercancel'].forEach(function (t) { canvas.addEventListener(t, function () { if (self.drag && self.drag.moved) self.reclassify(self.drag.b); self.drag = null; }); });
  }
  Editor.prototype.load = function (src) {
    this.src = src; this.boxes = [];
    var found = BauVision.detect(src), self = this;
    found.forEach(function (b) { self.add(b.x, b.y, b.s, true); });
    this.fit(); this.classifyAll(); this.render();
  };
  Editor.prototype.add = function (x, y, s, silent) {
    var b = { x: x, y: y, s: s, label: -1, pred: null, user: false, manual: !silent };
    this.boxes.push(b); if (!silent) { this.reclassify(b); } return b;
  };
  Editor.prototype.fit = function () {
    if (!this.src) return;
    var maxW = this.cv.parentElement.clientWidth || 600, maxH = this.opts.maxH || Math.max(320, innerHeight * 0.62);
    this.k = Math.min(maxW / this.src.width, maxH / this.src.height);
    var dpr = Math.min(devicePixelRatio || 1, 2);
    this.cv.style.width = Math.round(this.src.width * this.k) + 'px'; this.cv.style.height = Math.round(this.src.height * this.k) + 'px';
    this.cv.width = Math.round(this.src.width * this.k * dpr); this.cv.height = Math.round(this.src.height * this.k * dpr); this.dpr = dpr;
  };
  Editor.prototype.classifyAll = function () { var self = this; this.boxes.forEach(function (b) { self.reclassify(b, true); }); this.render(); };
  Editor.prototype.reclassify = function (b, quiet) {
    if (!BauVision.samples.length || !this.src) { b.pred = null; if (!b.user) b.label = -1; }
    else { b.pred = BauVision.classify(this.src, b.x, b.y, b.s); if (!b.user) b.label = b.pred ? b.pred.label : -1; }
    if (!quiet) this.render();
  };
  Editor.prototype.pos = function (e) { var r = this.cv.getBoundingClientRect(); return { x: (e.clientX - r.left) / this.k, y: (e.clientY - r.top) / this.k }; };
  Editor.prototype.hit = function (p) {
    for (var i = this.boxes.length - 1; i >= 0; i--) {
      var b = this.boxes[i], h = b.s / 2, cx = b.x + h, cy = b.y - h, rr = Math.max(14 / this.k, b.s * 0.14);
      if (Math.hypot(p.x - cx, p.y - cy) < rr) return { b: b, del: true };
      if (Math.abs(p.x - b.x) < h && Math.abs(p.y - b.y) < h) return { b: b };
    }
    return null;
  };
  Editor.prototype.down = function (e) {
    if (!this.src) return; e.preventDefault();
    var p = this.pos(e), h = this.hit(p);
    if (h && h.del) { this.boxes.splice(this.boxes.indexOf(h.b), 1); this.render(); return; }
    if (h) { this.drag = { b: h.b, ox: p.x - h.b.x, oy: p.y - h.b.y, moved: false }; this.cv.setPointerCapture(e.pointerId); return; }
    var s = this.boxes.length ? this.boxes.map(function (b) { return b.s; }).sort(function (a, b) { return a - b; })[this.boxes.length >> 1] : Math.min(this.src.width, this.src.height) * 0.18;
    this.add(p.x, p.y, s);
  };
  Editor.prototype.move = function (e) {
    if (!this.drag) return; var p = this.pos(e);
    this.drag.b.x = p.x - this.drag.ox; this.drag.b.y = p.y - this.drag.oy; this.drag.moved = true; this.drag.b.manual = true; this.render(true);
  };
  Editor.prototype.setSize = function (s) { var self = this; this.boxes.forEach(function (b) { b.s = s; b.manual = true; self.reclassify(b, true); }); this.render(); };
  Editor.prototype.render = function (fast) {
    var g = this.g, k = this.k * this.dpr;
    if (!this.src) return;
    g.setTransform(1, 0, 0, 1, 0, 0); g.drawImage(this.src, 0, 0, this.cv.width, this.cv.height);
    g.setTransform(k, 0, 0, k, 0, 0);
    var lw = 3 / this.k, self = this;
    this.boxes.forEach(function (b, i) {
      var h = b.s / 2, col = COLORS[i % COLORS.length];
      g.lineWidth = lw; g.strokeStyle = col; g.strokeRect(b.x - h, b.y - h, b.s, b.s);
      var fs = Math.max(13 / self.k, b.s * 0.13);
      g.font = '600 ' + fs + 'px "Be Vietnam Pro", sans-serif';
      var txt = (i + 1) + (b.label >= 0 ? ' · ' + NM[AN[b.label]] + (b.pred && !b.user ? ' ' + Math.round(b.pred.conf * 100) + '%' : '') : ' · ?');
      var tw = g.measureText(txt).width;
      g.fillStyle = 'rgba(20,13,10,.85)'; g.fillRect(b.x - h, b.y + h + lw, tw + fs * 0.8, fs * 1.5);
      g.fillStyle = col; g.fillText(txt, b.x - h + fs * 0.4, b.y + h + lw + fs * 1.1);
      var rr = Math.max(14 / self.k, b.s * 0.14) * 0.7;
      g.beginPath(); g.arc(b.x + h, b.y - h, rr, 0, 7); g.fillStyle = '#1b1310'; g.fill(); g.strokeStyle = col; g.stroke();
      g.strokeStyle = '#f4ead6'; g.lineWidth = lw * 0.8; g.beginPath();
      g.moveTo(b.x + h - rr * 0.45, b.y - h - rr * 0.45); g.lineTo(b.x + h + rr * 0.45, b.y - h + rr * 0.45);
      g.moveTo(b.x + h + rr * 0.45, b.y - h - rr * 0.45); g.lineTo(b.x + h - rr * 0.45, b.y - h + rr * 0.45); g.stroke();
    });
    if (!fast) this.renderList();
  };
  Editor.prototype.renderList = function () {
    var self = this, ul = this.list; ul.innerHTML = '';
    if (!this.boxes.length) { ul.innerHTML = '<li class="none">Chưa có ô nào. Chạm vào từng viên xúc xắc trên ảnh để khoanh.</li>'; }
    this.boxes.forEach(function (b, i) {
      var li = document.createElement('li'); li.style.setProperty('--c', COLORS[i % COLORS.length]);
      var th = BauVision.crop(self.src, b.x, b.y, b.s, 0, 1, 1), t = document.createElement('canvas'); t.width = t.height = 64; t.getContext('2d').drawImage(th, 0, 0, 64, 64);
      var head = document.createElement('div'); head.className = 'dh';
      head.appendChild(t);
      var info = document.createElement('div');
      var conf = b.pred ? Math.round(b.pred.conf * 100) : null;
      info.innerHTML = '<b>Viên ' + (i + 1) + ': ' + (b.label >= 0 ? NM[AN[b.label]] : 'chưa rõ') + '</b><span>' +
        (b.ai && b.pred && b.pred.label === b.label ? 'AI Claude đọc, chắc ' + Math.round(b.pred.conf * 100) + '%' : b.user ? 'Bạn đã chọn' : conf !== null ? 'Máy chắc ' + conf + '%' + (conf < 60 ? ', nên kiểm lại' : '') : 'Máy chưa được dạy, chọn con bên dưới') + '</span>';
      head.appendChild(info); li.appendChild(head);
      var row = document.createElement('div'); row.className = 'lbl';
      AN.forEach(function (a, j) {
        var bt = document.createElement('button'); bt.type = 'button'; bt.textContent = NM[a];
        bt.setAttribute('aria-pressed', b.label === j ? 'true' : 'false');
        bt.addEventListener('click', function () { b.label = j; b.user = true; b.ai = false; self.render(); if (self.opts.onChange) self.opts.onChange(); });
        row.appendChild(bt);
      });
      li.appendChild(row); ul.appendChild(li);
    });
    if (this.opts.onChange) this.opts.onChange();
  };
  /* dạy máy bằng các ô người dùng đã xác nhận/sửa */
  Editor.prototype.teachConfirmed = function (onlyUser) {
    var self = this, n = 0, ps = [], m = Math.min(this.src.width, this.src.height);
    this.boxes.forEach(function (b) {
      if (b.label < 0) return;
      if (onlyUser && !(b.ai ? b.pred.conf >= 0.85 : b.user && (!b.pred || b.pred.label !== b.label || b.pred.conf < 0.8))) return;
      var r = BauVision.teach(self.src, b.x, b.y, b.s, b.label);
      var g = r.group; g.embs = r.embs.map(function (e) { return e.emb; }); g.frac = b.s / m;
      ps.push(saveGroup(g)); n++;
    });
    // ảnh có ô bị sửa/dời hoặc ảnh dạy: học thêm nền để tìm viên tốt hơn
    var moved = this.boxes.some(function (b) { return b.user || b.manual; });
    if (this.boxes.length && (!onlyUser || moved || n)) {
      var bg = BauVision.teachBackground(this.src, this.boxes.filter(function (b) { return b.label >= 0; }));
      if (bg) { bg.group.embs = bg.embs.map(function (e) { return e.emb; }); ps.push(saveGroup(bg.group)); }
    }
    return Promise.all(ps).then(function () { return n; });
  };

  /* ---------------- tab ---------------- */
  document.querySelectorAll('[role=tab]').forEach(function (t) {
    t.addEventListener('click', function () {
      document.querySelectorAll('[role=tab]').forEach(function (x) { x.setAttribute('aria-selected', x === t ? 'true' : 'false'); });
      document.querySelectorAll('.panel').forEach(function (p) { p.hidden = p.id !== 'p-' + t.dataset.p; });
      if (t.dataset.p === 'stats') renderStats();
      if (t.dataset.p === 'teach') { renderGallery(); if (teachEd.src) { teachEd.fit(); teachEd.render(); } }
      if (t.dataset.p === 'read' && readEd.src) { readEd.fit(); readEd.render(); }
    });
  });

  /* ---------------- ĐỌC VÁN ---------------- */
  var readEd = new Editor($('cv'), $('dice'), { onChange: updateSave });
  var bets = { bau: 0, cua: 0, tom: 0, ca: 0, ga: 0, nai: 0 }, chip = 50;
  function showSource(src) {
    stopCam(); $('vid').hidden = true; $('vbar').hidden = true; $('cv').hidden = false; $('empty').hidden = true;
    return ensureModel().then(function () {
      $('loading').querySelector('span').textContent = 'Đang tìm và đọc xúc xắc…'; $('loading').hidden = false;
      return new Promise(function (r) { setTimeout(r, 40); });
    }).then(function () {
      readEd.load(src); $('loading').hidden = true; $('loading').querySelector('span').textContent = 'Đang nạp bộ nhận diện…'; $('sizer').hidden = !readEd.boxes.length; if (readEd.boxes.length) $('boxSize').value = Math.round(readEd.boxes[0].s);
      $('boxSize').max = Math.round(Math.min(src.width, src.height) * 0.6);
 var n = readEd.boxes.length, cnt = BauVision.count(), few = Math.min.apply(null, cnt);
      var warn = few < 10 ? ' Máy mới học ' + Math.round(cnt.reduce(function (a, b) { return a + b; }, 0)) + ' mẫu (con ít nhất ' + Math.round(few) + '), kết quả chưa đáng tin: hãy kiểm từng viên, hoặc dạy thêm ở tab Dạy máy.' : '';
      $('readNote').textContent = n === 3 ? 'Máy đã tự khoanh 3 viên. Kiểm lại tên từng con rồi bấm Lưu ván.' : n ? 'Máy chỉ khoanh được ' + n + ' viên. Chạm vào viên còn thiếu để thêm ô.' : 'Máy không tự tìm thấy viên nào. Chạm vào từng viên để khoanh.';
      $('readNote').textContent += warn;
    });
  }
  function updateSave() {
    $('aiBtn').disabled = !readEd.src;
    var ok = readEd.boxes.length === 3 && readEd.boxes.every(function (b) { return b.label >= 0; });
    $('save').disabled = !ok;
    if (readEd.boxes.length && readEd.boxes.length !== 3) $('readNote').textContent = 'Cần đúng 3 ô (đang có ' + readEd.boxes.length + ').';
  }
  $('fileImg').addEventListener('change', function (e) { var f = e.target.files[0]; e.target.value = ''; if (f) fileToSource(f).then(showSource).catch(function (er) { toast(er.message); }); });
  $('fileVid').addEventListener('change', function (e) {
    var f = e.target.files[0]; e.target.value = ''; if (!f) return;
    stopCam(); var v = $('vid'); v.srcObject = null; v.src = URL.createObjectURL(f); v.hidden = false; $('cv').hidden = true; $('empty').hidden = true; $('vbar').hidden = false; $('seek').hidden = false;
    v.onloadedmetadata = function () { v.currentTime = Math.max(0, v.duration - 0.1); };
    ensureModel();
  });
  $('seek').addEventListener('input', function () { var v = $('vid'); if (v.duration) v.currentTime = v.duration * $('seek').value / 1000; });
  var camStream = null;
  $('camBtn').addEventListener('click', function () {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { toast('Trình duyệt không cho mở camera, hãy dùng nút Chụp / chọn ảnh'); return; }
    navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1920 } }, audio: false }).then(function (s) {
      camStream = s; var v = $('vid'); v.src = ''; v.srcObject = s; v.hidden = false; v.play(); $('cv').hidden = true; $('empty').hidden = true; $('vbar').hidden = false; $('seek').hidden = true; ensureModel();
    }).catch(function () { toast('Không mở được camera'); });
  });
  function stopCam() { if (camStream) { camStream.getTracks().forEach(function (t) { t.stop(); }); camStream = null; } }
  $('grab').addEventListener('click', function () { var v = $('vid'); if (!v.videoWidth) return; showSource(toSource(v, v.videoWidth, v.videoHeight)); });
  $('reset').addEventListener('click', function () { readEd.src = null; readEd.boxes = []; readEd.renderList(); $('aiBtn').disabled = true; stopCam(); $('cv').hidden = true; $('vid').hidden = true; $('vbar').hidden = true; $('empty').hidden = false; $('sizer').hidden = true; $('readNote').textContent = ''; });
  $('boxSize').addEventListener('input', function () { readEd.setSize(+$('boxSize').value); });

  function buildBoard(el, onPick) {
    el.innerHTML = '';
    AN.forEach(function (a, i) {
      var b = document.createElement('button'); b.className = 'tile'; b.type = 'button'; b.dataset.k = a;
      b.innerHTML = '<img alt="" src="' + BauFaces.face(a, 120).toDataURL() + '"><span class="nm">' + NM[a] + '</span><span class="st"></span>';
      b.addEventListener('click', function () { onPick(a, i); }); el.appendChild(b);
    });
  }
  function renderBets() {
    $('pts').textContent = fmt(pts);
    document.querySelectorAll('#board .tile').forEach(function (t) { var v = bets[t.dataset.k]; t.querySelector('.st').innerHTML = v ? 'Cược <b>' + fmt(v) + '</b>' : ''; });
  }
  document.querySelectorAll('.chip').forEach(function (c) { c.addEventListener('click', function () { document.querySelectorAll('.chip').forEach(function (x) { x.classList.toggle('on', x === c); }); chip = +c.dataset.v; }); });
  $('clearBets').addEventListener('click', function () { AN.forEach(function (a) { bets[a] = 0; }); renderBets(); });

  $('save').addEventListener('click', function () {
    var faces = readEd.boxes.map(function (b) { return b.label; });
    var thumb = (function () { var c = document.createElement('canvas'), k = 160 / Math.max(readEd.src.width, readEd.src.height); c.width = readEd.src.width * k; c.height = readEd.src.height * k; c.getContext('2d').drawImage(readEd.src, 0, 0, c.width, c.height); return c.toDataURL('image/jpeg', 0.7); })();
    var corrected = readEd.boxes.filter(function (b) { return b.user && !b.ai && b.pred && b.pred.label !== b.label; }).length;
    var byAi = readEd.boxes.some(function (b) { return b.pred && b.pred.ai; });
    var auto = readEd.boxes.every(function (b) { return b.pred && !b.user; });
    var r = { id: Date.now(), ts: Date.now(), faces: faces, conf: readEd.boxes.map(function (b) { return b.pred ? +b.pred.conf.toFixed(3) : null; }), corrected: corrected, auto: auto, ai: byAi, thumb: thumb, bets: Object.assign({}, bets) };
    var d = BauStats.payout(bets, faces); r.delta = d;
    $('save').disabled = true;
    readEd.teachConfirmed(true).then(function (n) {
      return tx('rounds', 'readwrite', function (s) { return s.put(r); }).then(function () {
        rounds.push(r); $('roundBadge').textContent = rounds.length;
        if (d) { pts += d; if (pts < 10) pts = 1000; store.setItem('bc.pts', pts); }
        AN.forEach(function (a) { bets[a] = 0; }); renderBets();
        toast('Đã lưu ván ' + rounds.length + ': ' + faces.map(function (f) { return NM[AN[f]]; }).join(' · ') + (d ? (d > 0 ? '  +' : '  −') + fmt(Math.abs(d)) + ' điểm' : '') + (n ? ' · máy học thêm ' + n + ' mẫu' : ''));
        $('reset').click();
      });
    }).catch(function (e) { toast('Lỗi lưu: ' + e.message); $('save').disabled = false; });
  });

  /* ---------------- NHỜ AI LỚN ĐỌC ---------------- */
  var AI_URL = (location.hostname === '127.0.0.1' || location.hostname === 'localhost') && location.port === '8123' ? 'http://127.0.0.1:8103' : 'https://baucua-ai.tanninh.id.vn';
  function aiCode(force) {
    var c = store.getItem('bc.aicode');
    if (!c || force) { c = (prompt('Nhập mã truy cập AI (hỏi Hoon):', c || '') || '').trim(); if (c) store.setItem('bc.aicode', c); }
    return c;
  }
  function aiRead() {
    if (!readEd.src) return;
    var code = aiCode(false); if (!code) return;
    var src = readEd.src, k = Math.min(1, 1280 / Math.max(src.width, src.height)), c = document.createElement('canvas');
    c.width = Math.round(src.width * k); c.height = Math.round(src.height * k); c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
    $('aiBtn').disabled = true; $('aiBtn').textContent = 'AI đang đọc…';
    $('loading').querySelector('span').textContent = 'AI Claude đang đọc ảnh…'; $('loading').hidden = false;
    fetch(AI_URL + '/api/read', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Code': code }, body: JSON.stringify({ image: c.toDataURL('image/jpeg', 0.85) }) })
      .then(function (r) { return r.json().then(function (j) { return { st: r.status, j: j }; }); })
      .then(function (r) {
        if (r.st === 401) { store.setItem('bc.aicode', ''); throw new Error('Sai mã truy cập, bấm lại để nhập mã khác'); }
        if (r.st !== 200) throw new Error(r.j.error || ('Lỗi ' + r.st));
        var d = r.j.dice || [], W = src.width, H = src.height;
        if (!d.length) throw new Error('AI không thấy viên xúc xắc nào trong ảnh');
        var med = readEd.boxes.length ? readEd.boxes.map(function (b) { return b.s; }).sort(function (a, b) { return a - b; })[readEd.boxes.length >> 1] : 0;
        readEd.boxes = [];
        d.forEach(function (x) {
          var s = med || Math.max(24, (x.size || 0.12) * W);
          var b = readEd.add(x.x * W, x.y * H, s, true);
          b.label = x.face; b.ai = true; b.user = true; b.pred = { label: x.face, conf: x.conf, ai: true };
        });
        readEd.render(); $('sizer').hidden = false;
        $('readNote').textContent = 'AI đọc: ' + d.map(function (x) { return NM[AN[x.face]] + ' (' + Math.round(x.conf * 100) + '%)'; }).join(' · ') + '. ' + (r.j.note || '') + ' Ô vuông chỉ là vị trí ước lượng, kéo cho trúng viên nếu muốn máy học thêm.' + (r.j.left != null ? ' Hôm nay còn ' + r.j.left + ' lượt.' : '');
        updateSave();
      })
      .catch(function (e) { toast(e.message === 'Failed to fetch' ? 'Không kết nối được máy chủ AI (máy chủ có thể đang tắt)' : e.message); })
      .then(function () { $('aiBtn').disabled = !readEd.src; $('aiBtn').textContent = 'Nhờ AI lớn đọc'; $('loading').hidden = true; $('loading').querySelector('span').textContent = 'Đang nạp bộ nhận diện…'; });
  }
  $('aiBtn').addEventListener('click', aiRead);

  /* ---------------- DẠY MÁY ---------------- */
  var queue = [], teachEd = null;
  (function () {
    var wrap = $('queue');
    wrap.innerHTML = '<div class="qview"><canvas id="tcv"></canvas></div><div class="qside"><p class="qinfo" id="qinfo"></p><ol class="dice" id="tdice"></ol><div class="acts"><button class="btn gold big" id="tnext">Lưu mẫu, ảnh tiếp</button><button class="btn" id="tskip">Bỏ ảnh này</button></div></div>';
    wrap.hidden = true;
    teachEd = new Editor($('tcv'), $('tdice'), { maxH: Math.max(300, innerHeight * 0.55) });
  })();
  $('teachFiles').addEventListener('change', function (e) {
    var fs = Array.prototype.slice.call(e.target.files); e.target.value = '';
    queue = queue.concat(fs); if (!teachEd.src) nextTeach();
  });
  function nextTeach() {
    var f = queue.shift();
    if (!f) { teachEd.src = null; $('queue').hidden = true; return; }
    ensureModel().then(function () { return fileToSource(f); }).then(function (src) {
      $('queue').hidden = false; $('loading').querySelector('span').textContent = 'Đang tìm xúc xắc…'; $('loading').hidden = false;
      return new Promise(function (r) { setTimeout(r, 40); }).then(function () { teachEd.load(src); $('loading').hidden = true; $('loading').querySelector('span').textContent = 'Đang nạp bộ nhận diện…'; });
    }).then(function () {
      $('qinfo').textContent = 'Còn ' + queue.length + ' ảnh chờ. Chạm thêm ô cho viên bị sót, bỏ ô sai (×), rồi chọn đúng tên con cho từng ô. Có thể khoanh cả mặt bên nếu nhìn rõ.';
    }).catch(function (er) { toast(er.message); nextTeach(); });
  }
  $('tnext').addEventListener('click', function () {
    var unl = teachEd.boxes.filter(function (b) { return b.label < 0; }).length;
    if (unl) { toast('Còn ' + unl + ' ô chưa chọn tên con'); return; }
    teachEd.boxes.forEach(function (b) { b.user = true; });
    teachEd.teachConfirmed(false).then(function (n) { toast('Đã học ' + n + ' mẫu'); renderGallery(); nextTeach(); });
  });
  $('tskip').addEventListener('click', nextTeach);

  function renderProgress(c) {
    var el = $('progress'); if (!el) return;
    el.innerHTML = AN.map(function (a, i) {
      var v = c[i], pct = Math.min(100, v / 30 * 100);
      return '<div class="pg"><img alt="" src="' + BauFaces.face(a, 64).toDataURL() + '"><div><b>' + NM[a] + '</b><span>' + v + '/30 mẫu</span><i><em style="width:' + pct + '%"></em></i></div></div>';
    }).join('');
  }
  function renderGallery() {
    var el = $('gallery'); el.innerHTML = '';
    faceGroups().reverse().slice(0, 120).forEach(function (g) {
      var f = document.createElement('figure');
      f.innerHTML = '<img alt="" src="' + g.thumb + '"><figcaption>' + NM[AN[g.label]] + '</figcaption><button type="button" aria-label="Xoá mẫu">×</button>';
      f.querySelector('button').addEventListener('click', function () {
        groups = groups.filter(function (x) { return x.id !== g.id; }); syncSamples();
        tx('groups', 'readwrite', function (s) { return s.delete(g.id); }); f.remove();
      });
      el.appendChild(f);
    });
  }
  $('evalBtn').addEventListener('click', function () {
    if (faceGroups().length < 12) { $('evalNote').textContent = 'Cần ít nhất 12 mẫu (mỗi con 2) để kiểm tra.'; return; }
    ensureModel().then(function () {
      // để-riêng-từng-mẫu: phân loại vector gốc của mỗi mẫu bằng các mẫu còn lại
      var res = evaluate(); 
      $('evalNote').innerHTML = 'Đoán đúng <b>' + res.hit + '/' + res.n + '</b> mẫu (' + Math.round(res.hit / res.n * 100) + '%) khi giấu từng mẫu đi rồi bắt máy đoán.' + (res.worst ? ' Hay nhầm nhất: ' + res.worst + '.' : '') + (res.hit / res.n < 0.9 ? ' Nên chụp thêm mẫu cho các con hay nhầm.' : '');
    });
  });
  function evaluate() {
    var groups = faceGroups();
    var d = groups[0].embs[0].length, M = groups.reduce(function (s, g) { return s + g.embs.length; }, 0);
    var all = new Float32Array(M * d), gid = [], lab = [], q = new Float32Array(groups.length * d), k = 0;
    groups.forEach(function (g, gi) { q.set(g.embs[0], gi * d); g.embs.forEach(function (e) { all.set(e, k * d); gid.push(gi); lab.push(g.label); k++; }); });
    var sims = tf.tidy(function () { return tf.matMul(tf.tensor2d(q, [groups.length, d]), tf.tensor2d(all, [M, d]), false, true); });
    var arr = sims.arraySync(); sims.dispose();
    var hit = 0, conf = {};
    arr.forEach(function (row, gi) {
      var best = row.map(function (v, i) { return [gid[i] === gi ? -9 : v, lab[i]]; }).sort(function (a, b) { return b[0] - a[0]; }).slice(0, 9);
      var sc = [0, 0, 0, 0, 0, 0]; best.forEach(function (p, r) { sc[p[1]] += Math.exp((p[0] - best[0][0]) * 20) / (1 + r * 0.15); });
      var pr = sc.indexOf(Math.max.apply(null, sc)), tr = groups[gi].label;
      if (pr === tr) hit++; else { var key = NM[AN[tr]] + ' thành ' + NM[AN[pr]]; conf[key] = (conf[key] || 0) + 1; }
    });
    var worst = Object.keys(conf).sort(function (a, b) { return conf[b] - conf[a]; })[0];
    return { hit: hit, n: groups.length, worst: worst ? worst + ' (' + conf[worst] + ' lần)' : '' };
  }
  $('exportBtn').addEventListener('click', function () {
    var data = { v: 1, groups: groups.map(function (g) { return { id: g.id, label: g.label, thumb: g.thumb, ts: g.ts, frac: g.frac, embs: g.embs.map(function (e) { return Array.prototype.map.call(e, function (x) { return +x.toFixed(4); }); }) }; }), rounds: rounds };
    download('baucua-mau-' + new Date().toISOString().slice(0, 10) + '.json', JSON.stringify(data), 'application/json');
  });
  $('importFile').addEventListener('change', function (e) {
    var f = e.target.files[0]; e.target.value = ''; if (!f) return;
    f.text().then(function (t) {
      var d = JSON.parse(t), have = {}; groups.forEach(function (g) { have[g.id] = 1; });
      var add = (d.groups || []).filter(function (g) { return !have[g.id]; }).map(function (g) { g.embs = g.embs.map(function (e) { return new Float32Array(e); }); return g; });
      var rh = {}; rounds.forEach(function (r) { rh[r.id] = 1; }); var addR = (d.rounds || []).filter(function (r) { return !rh[r.id]; });
      return Promise.all(add.map(saveGroup).concat(addR.map(function (r) { rounds.push(r); return tx('rounds', 'readwrite', function (s) { return s.put(r); }); }))).then(function () {
        $('roundBadge').textContent = rounds.length; renderGallery(); toast('Đã nhập ' + add.length + ' mẫu, ' + addR.length + ' ván');
      });
    }).catch(function (er) { toast('File không đúng: ' + er.message); });
  });
  $('wipeBtn').addEventListener('click', function () {
    if (!confirm('Xoá hết ' + faceGroups().length + ' mẫu đã dạy? Nên Sao lưu mẫu trước.')) return;
    groups = []; syncSamples(); renderGallery(); tx('groups', 'readwrite', function (s) { return s.clear(); });
  });

  /* ---------------- THỐNG KÊ ---------------- */
  function renderStats() {
    var a = BauStats.analyse(rounds);
    var v = $('verdict'); v.className = 'verdict ' + a.level;
    v.innerHTML = '<h2>' + ({ few: 'Chưa đủ dữ liệu', fair: 'Chưa thấy lệch', maybe: 'Hơi đáng ngờ', biased: 'Có dấu hiệu lệch' })[a.level] + '</h2><p>' + a.verdict + '</p>' +
      (a.hot.length ? '<p>Ra nhiều bất thường: <b>' + a.hot.map(function (i) { return NM[AN[i]]; }).join(', ') + '</b>.</p>' : '') +
      (a.cold.length ? '<p>Ra ít bất thường: <b>' + a.cold.map(function (i) { return NM[AN[i]]; }).join(', ') + '</b>.</p>' : '');
    var max = Math.max(0.3, Math.max.apply(null, a.share) * 1.15);
    $('bars').innerHTML = AN.map(function (k, i) {
      var s = a.share[i], z = a.z[i];
      return '<div class="bar' + (a.hot.indexOf(i) >= 0 ? ' hot' : a.cold.indexOf(i) >= 0 ? ' cold' : '') + '"><img alt="" src="' + BauFaces.face(k, 64).toDataURL() + '"><b>' + NM[k] + '</b>' +
        '<div class="track"><i style="width:' + (s / max * 100) + '%"></i><span class="exp" style="left:' + (1 / 6 / max * 100) + '%" title="Kỳ vọng 16,7%"></span></div>' +
        '<span class="num">' + a.counts[i] + ' lần · ' + (s * 100).toFixed(1).replace('.', ',') + '%</span></div>';
    }).join('') + '<p class="legend">Vạch dọc là mức kỳ vọng nếu xúc xắc đều (16,7%).</p>';
    var autoN = rounds.filter(function (r) { return r.auto; }).length, corr = rounds.reduce(function (s, r) { return s + (r.corrected || 0); }, 0), withPred = rounds.filter(function (r) { return r.conf && r.conf[0] !== null; }).length;
    $('facts').innerHTML = [
      ['Số ván', a.n + ' ván (' + a.total + ' lượt xúc xắc)'],
      ['Bộ ba giống nhau', a.triples + ' lần, kỳ vọng ' + a.tripleExpected.toFixed(1).replace('.', ',') + (a.n >= 30 && a.tripleP < 0.01 ? ' · nhiều bất thường' : '')],
      ['Chi bình phương', a.chi2.toFixed(2).replace('.', ',') + ' · p = ' + (a.n ? BauStats.pctText(a.p) : '—')],
      ['Máy đọc ảnh', withPred ? (withPred * 3 - corr) + '/' + (withPred * 3) + ' viên bạn không phải sửa' : 'chưa có ván đọc bằng máy']
    ].map(function (r) { return '<div><span>' + r[0] + '</span><b>' + r[1] + '</b></div>'; }).join('');
    var ol = $('rounds'); ol.innerHTML = '';
    rounds.slice().reverse().slice(0, 200).forEach(function (r, idx) {
      var li = document.createElement('li');
      li.innerHTML = (r.thumb ? '<img alt="" src="' + r.thumb + '">' : '<span class="nothumb">tay</span>') + '<div><b>Ván ' + (rounds.length - idx) + ': ' + r.faces.map(function (f) { return NM[AN[f]]; }).join(' · ') + '</b><span>' + new Date(r.ts).toLocaleString('vi-VN') + (r.corrected ? ' · sửa ' + r.corrected + ' viên' : '') + (r.delta ? ' · ' + (r.delta > 0 ? '+' : '−') + fmt(Math.abs(r.delta)) + ' điểm' : '') + '</span></div><button type="button" aria-label="Xoá ván">×</button>';
      li.querySelector('button').addEventListener('click', function () { rounds = rounds.filter(function (x) { return x.id !== r.id; }); tx('rounds', 'readwrite', function (s) { return s.delete(r.id); }); $('roundBadge').textContent = rounds.length; renderStats(); });
      ol.appendChild(li);
    });
    if (!rounds.length) ol.innerHTML = '<li class="none">Chưa có ván nào. Đọc ván từ ảnh hoặc nhập tay.</li>';
  }
  $('csvBtn').addEventListener('click', function () {
    var rows = [['van', 'thoi_gian', 'vien1', 'vien2', 'vien3', 'do_chac1', 'do_chac2', 'do_chac3', 'so_vien_sua']];
    rounds.forEach(function (r, i) { rows.push([i + 1, new Date(r.ts).toISOString(), NM[AN[r.faces[0]]], NM[AN[r.faces[1]]], NM[AN[r.faces[2]]]].concat((r.conf || [null, null, null]).map(function (c) { return c === null ? '' : c; })).concat([r.corrected || 0])); });
    download('baucua-van.csv', '\ufeff' + rows.map(function (r) { return r.join(','); }).join('\n'), 'text/csv');
  });
  var mpick = [];
  $('manualBtn').addEventListener('click', function () { $('manual').hidden = !$('manual').hidden; mpick = []; $('mpick').textContent = ''; });
  buildBoard($('manualBoard'), function (a, i) {
    mpick.push(i); $('mpick').textContent = mpick.map(function (f) { return NM[AN[f]]; }).join(' · ');
    if (mpick.length === 3) {
      var r = { id: Date.now(), ts: Date.now(), faces: mpick.slice(), conf: [null, null, null], corrected: 0, auto: false, thumb: null, manual: true };
      tx('rounds', 'readwrite', function (s) { return s.put(r); }); rounds.push(r); $('roundBadge').textContent = rounds.length;
      toast('Đã lưu ván ' + rounds.length); mpick = []; setTimeout(function () { $('mpick').textContent = ''; renderStats(); }, 300);
    }
  });
  $('wipeRounds').addEventListener('click', function () {
    if (!confirm('Xoá hết ' + rounds.length + ' ván?')) return;
    rounds = []; tx('rounds', 'readwrite', function (s) { return s.clear(); }); $('roundBadge').textContent = 0; renderStats();
  });

  /* ---------------- tiện ích ---------------- */
  function download(name, text, type) { var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: type })); a.download = name; document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500); }
  var tt = 0;
  function toast(s) { var t = $('toast'); t.textContent = s; t.classList.add('on'); clearTimeout(tt); tt = setTimeout(function () { t.classList.remove('on'); }, 2800); }
  window.addEventListener('resize', function () { [readEd, teachEd].forEach(function (e) { if (e.src) { e.fit(); e.render(true); } }); });

  /* ---------------- khởi động ---------------- */
  function boot() {
    buildBoard($('board'), function (a) {
      var tot = AN.reduce(function (s, k) { return s + bets[k]; }, 0);
      if (tot + chip > pts) { toast('Không đủ điểm'); return; }
      bets[a] += chip; renderBets();
    });
    renderBets(); readEd.renderList();
  }
  BauFaces.loadImages(AN, boot);
  Promise.all([all('groups'), all('rounds')]).then(function (r) {
    groups = r[0]; rounds = r[1].sort(function (a, b) { return a.ts - b.ts; });
    syncSamples(); $('roundBadge').textContent = rounds.length;
  }).catch(function () { toast('Trình duyệt chặn lưu dữ liệu, mẫu sẽ mất khi tải lại trang'); });
  setTimeout(ensureModel, 600);

  window.app = { readEd: readEd, teachEd: teachEd, showSource: showSource, fileToSource: fileToSource, get groups() { return groups; }, get rounds() { return rounds; }, evaluate: evaluate, ensureModel: ensureModel, toSource: toSource };
})();

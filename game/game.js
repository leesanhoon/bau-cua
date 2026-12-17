/* Bầu Cua Lab — trang chính: 3D hai khung, lắc/úp/mở bát, đặt cược điểm ảo, gọi worker dự đoán. */
(function () {
  var S = BauSim, C = S.C, DT = S.DT, AN = S.ANIMALS, NM = S.NAMES;
  var DIE_COL = ['#e0b354', '#ef7a4f', '#7cc471'];
  var OBS_T = 0.15, ROLLOUTS = 40;
  var OBS_OPTS = [0, 0.15, 0.3];
  var $ = function (id) { return document.getElementById(id); };
  var Q = new URLSearchParams(location.search);
  var clock = window.GAME_CLOCK || { now: function () { return performance.now() / 1000; } };

  /* ---------- trạng thái ---------- */
  var store = (function () { try { return localStorage; } catch (e) { return { getItem: function () { return null; }, setItem: function () {} }; } })();
  var G = {
    scene: 'bet', pts: +(store.getItem('bc.pts') || 1000), chip: 50,
    bets: { bau: 0, cua: 0, tom: 0, ca: 0, ga: 0, nai: 0 },
    acc: JSON.parse(store.getItem('bc.acc') || '{"hit":0,"all":0,"rounds":0}'),
    holdT: 0, slamT: 0, sinceSlam: 0, slamming: 0, held: false,
    pred: null, locked: null, result: null, lidLift: 0, lidTarget: 0, round: 0
  };
  if (!(G.pts >= 10)) G.pts = 1000;

  /* ---------- vật lý ---------- */
  var W = S.makeWorld(), plan = null, shakeT = 0, amp = 0, calm = 0, nudges = 0, slamFrom = null;
  var impacts = [];
  function onCollide(e) {
    var v = Math.abs(e.contact.getImpactVelocityAlongNormal());
    if (v > 0.6) impacts.push(v);
  }
  W.dice.forEach(function (b) { b.addEventListener('collide', onCollide); });

  /* ---------- 3D ---------- */
  var canvas = $('gl');
  var R = new THREE.WebGLRenderer({ canvas: canvas, antialias: true, alpha: true });
  var cheap = Q.get('render') === 'cheap';
  R.setPixelRatio(Math.min(window.devicePixelRatio || 1, cheap ? 1 : 2));
  R.shadowMap.enabled = !cheap; R.shadowMap.type = THREE.PCFShadowMap;
  R.setScissorTest(true);
  R.outputColorSpace = THREE.SRGBColorSpace;
  var scene = new THREE.Scene();
  var camA = new THREE.PerspectiveCamera(36, 1, 0.1, 100), camB = new THREE.PerspectiveCamera(34, 1, 0.1, 100);
  camA.layers.enable(1); camB.layers.enable(2); camA.layers.disable(2);
  camB.layers.disable(1);

  scene.add(new THREE.HemisphereLight(0xfff0dc, 0x3a2016, 1.1));
  var sun = new THREE.DirectionalLight(0xffe6c4, 2.4); sun.position.set(4, 12, 6); sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024); var sc = sun.shadow.camera; sc.left = sc.bottom = -6; sc.right = sc.top = 6; sc.near = 2; sc.far = 30; sun.shadow.bias = -0.0008;
  scene.add(sun);
  var fill = new THREE.PointLight(0xffc690, 30, 30, 1.6); fill.position.set(-5, 5, 3); scene.add(fill);

  function canvasTex(w, h, fn) { var c = document.createElement('canvas'); c.width = w; c.height = h; fn(c.getContext('2d'), w, h); var t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; }
  function onLayer(o, l) { o.traverse(function (x) { x.layers.set(l); }); return o; }

  // khăn bàn đỏ (khung A) và nền tối có vòng đo (khung B)
  var clothTex = canvasTex(512, 512, function (g, w, h) {
    g.fillStyle = '#6e1b12'; g.fillRect(0, 0, w, h);
    for (var i = 0; i < 9000; i++) { g.fillStyle = 'rgba(' + (Math.random() < .5 ? '255,200,160' : '20,0,0') + ',' + (Math.random() * .06) + ')'; g.fillRect(Math.random() * w, Math.random() * h, 2, 2); }
    g.strokeStyle = 'rgba(224,179,84,.35)'; g.lineWidth = 3;
    for (var k = 0; k < 4; k++) { g.beginPath(); g.arc(w / 2, h / 2, 150 + k * 26, 0, 7); g.stroke(); }
  });
  clothTex.wrapS = clothTex.wrapT = THREE.ClampToEdgeWrapping;
  var tableA = new THREE.Mesh(new THREE.CircleGeometry(16, 64), new THREE.MeshStandardMaterial({ map: clothTex, roughness: 0.95 }));
  tableA.rotation.x = -Math.PI / 2; tableA.position.y = -0.22; tableA.receiveShadow = true; scene.add(onLayer(tableA, 1));
  var xrTex = canvasTex(512, 512, function (g, w, h) {
    g.fillStyle = '#140d0a'; g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(224,179,84,.22)'; g.lineWidth = 1.5;
    for (var k = 1; k < 9; k++) { g.beginPath(); g.arc(w / 2, h / 2, k * 30, 0, 7); g.stroke(); }
    for (var a = 0; a < 12; a++) { g.beginPath(); g.moveTo(w / 2, h / 2); g.lineTo(w / 2 + Math.cos(a / 12 * 6.283) * 260, h / 2 + Math.sin(a / 12 * 6.283) * 260); g.stroke(); }
  });
  var tableB = new THREE.Mesh(new THREE.CircleGeometry(16, 64), new THREE.MeshBasicMaterial({ map: xrTex }));
  tableB.rotation.x = -Math.PI / 2; tableB.position.y = -0.22; scene.add(onLayer(tableB, 2));

  // bộ bát đĩa: group theo thân kinematic
  var rig = new THREE.Group(); scene.add(rig);
  var porcelain = canvasTex(1024, 256, function (g, w, h) {
    g.fillStyle = '#f3efe6'; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#2b4f8f'; g.lineWidth = 6;
    g.beginPath(); g.moveTo(0, 30); g.lineTo(w, 30); g.moveTo(0, h - 26); g.lineTo(w, h - 26); g.stroke();
    g.lineWidth = 4;
    for (var x = 0; x < w; x += 128) {
      g.beginPath(); g.arc(x + 64, 128, 34, 0, 7); g.stroke();
      g.beginPath(); g.moveTo(x + 64, 94); g.bezierCurveTo(x + 110, 80, x + 120, 150, x + 64, 162); g.bezierCurveTo(x + 8, 150, x + 18, 80, x + 64, 94); g.stroke();
      g.beginPath(); g.moveTo(x, 200); g.quadraticCurveTo(x + 32, 176, x + 64, 200); g.quadraticCurveTo(x + 96, 224, x + 128, 200); g.stroke();
    }
  });
  porcelain.wrapS = THREE.RepeatWrapping;
  var plate = new THREE.Mesh(new THREE.LatheGeometry([new THREE.Vector2(0, -0.2), new THREE.Vector2(3.6, -0.2), new THREE.Vector2(3.95, 0.12), new THREE.Vector2(3.85, 0.16), new THREE.Vector2(3.45, 0), new THREE.Vector2(0, 0)], 72),
    new THREE.MeshStandardMaterial({ color: 0xf1ece2, roughness: 0.35 }));
  plate.receiveShadow = true; plate.castShadow = true; rig.add(plate);
  var plateRing = new THREE.Mesh(new THREE.TorusGeometry(3.7, 0.035, 8, 96), new THREE.MeshBasicMaterial({ color: 0x2b4f8f }));
  plateRing.rotation.x = Math.PI / 2; plateRing.position.y = 0.09; rig.add(plateRing);

  var prof = [];
  [[3.42, 0], [3.5, 0.5], [3.42, 1.3], [3.12, 2.05], [2.55, 2.6], [1.7, 2.95], [1.25, 3.0], [1.25, 3.3], [1.05, 3.3], [0, 3.32]].forEach(function (p) { prof.push(new THREE.Vector2(p[0], p[1])); });
  var bowlGeo = new THREE.LatheGeometry(prof, 72);
  var lid = new THREE.Group(); rig.add(lid);
  var bowlA = new THREE.Mesh(bowlGeo, new THREE.MeshStandardMaterial({ map: porcelain, roughness: 0.28, side: THREE.DoubleSide }));
  bowlA.castShadow = true; lid.add(onLayer(bowlA, 1));
  var glass = new THREE.Mesh(bowlGeo, new THREE.MeshBasicMaterial({ color: 0xe0b354, transparent: true, opacity: 0.07, side: THREE.DoubleSide, depthWrite: false }));
  var edges = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.LatheGeometry(prof, 24), 1), new THREE.LineBasicMaterial({ color: 0xe0b354, transparent: true, opacity: 0.45 }));
  lid.add(onLayer(glass, 2)); lid.add(onLayer(edges, 2));

  // xúc xắc
  var ORDER = ['cua', 'ga', 'bau', 'nai', 'tom', 'ca']; // +x -x +y -y +z -z
  var dieMats = null, ghostMats = null;
  function buildDieMats() {
    dieMats = ORDER.map(function (n) { var t = new THREE.CanvasTexture(BauFaces.face(n, 256, true)); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return new THREE.MeshStandardMaterial({ map: t, roughness: 0.45 }); });
    ghostMats = dieMats.map(function (m) { return new THREE.MeshBasicMaterial({ map: m.map, transparent: true, opacity: 0.3, depthWrite: false }); });
  }
  buildDieMats();
  var dieGeo = new THREE.BoxGeometry(1, 1, 1, 1, 1, 1);
  var dieMeshes = W.dice.map(function () { var m = new THREE.Mesh(dieGeo, dieMats); m.castShadow = true; m.receiveShadow = true; scene.add(m); return m; });
  var rings = DIE_COL.map(function (c) {
    var r = new THREE.Mesh(new THREE.RingGeometry(0.78, 0.92, 40), new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.9, depthWrite: false }));
    r.rotation.x = -Math.PI / 2; scene.add(onLayer(r, 2)); return r;
  });
  var ghosts = new THREE.Group(); scene.add(ghosts);

  function clearGhosts() { while (ghosts.children.length) { var o = ghosts.children.pop(); if (o.geometry && o.geometry !== dieGeo) o.geometry.dispose(); } }
  function addGhost(item) {
    if (!item.paths) return;
    item.paths.forEach(function (arr, i) {
      var g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3));
      var l = new THREE.Line(g, new THREE.LineBasicMaterial({ color: DIE_COL[i], transparent: true, opacity: 0.55 }));
      ghosts.add(onLayer(l, 2));
      var r = item.rest[i], m = new THREE.Mesh(dieGeo, ghostMats);
      m.position.set(r.p[0], r.p[1], r.p[2]); m.quaternion.set(r.q[0], r.q[1], r.q[2], r.q[3]);
      ghosts.add(onLayer(m, 2));
    });
  }

  /* ---------- giao diện ---------- */
  var faceURL = {};
  function buildUI() {
    AN.forEach(function (n) { faceURL[n] = BauFaces.face(n, 160).toDataURL(); });
    var board = $('board'); board.innerHTML = '';
    AN.forEach(function (n) {
      var b = document.createElement('button'); b.className = 'tile'; b.dataset.k = n;
      b.innerHTML = '<span class="cnt"></span><img alt="" src="' + faceURL[n] + '"><span class="nm">' + NM[n] + '</span><span class="st"></span>';
      b.setAttribute('aria-label', 'Đặt cược ' + NM[n]);
      b.addEventListener('click', function () { bet(n); });
      board.appendChild(b);
    });
    renderBoard(); renderPred();
  }
  function fmt(n) { return Math.round(n).toLocaleString('vi-VN'); }
  function renderBoard() {
    $('pts').textContent = fmt(G.pts);
    document.querySelectorAll('.tile').forEach(function (t) {
      var k = t.dataset.k, cnt = G.result ? G.result.filter(function (f) { return AN[f] === k; }).length : 0;
      t.querySelector('.st').innerHTML = G.bets[k] ? 'Cược <b>' + fmt(G.bets[k]) + '</b>' : '';
      t.classList.toggle('win', cnt > 0); t.querySelector('.cnt').textContent = '×' + cnt;
      t.disabled = G.scene !== 'bet' && G.scene !== 'done';
    });
    var busy = G.scene === 'shaking' || G.scene === 'slam' || G.scene === 'rolling' || G.scene === 'opening';
    $('shake').disabled = G.scene === 'covered' || G.scene === 'opening' || G.scene === 'rolling' || G.scene === 'slam';
    $('open').disabled = G.scene !== 'covered';
    $('clear').disabled = busy || G.scene === 'covered';
    var a = G.acc;
    $('stat').textContent = a.all ? 'Máy đã đoán đúng ' + a.hit + '/' + a.all + ' viên (' + Math.round(a.hit / a.all * 100) + '%) qua ' + a.rounds + ' ván, mỗi ván chốt sau ' + String(OBS_T).replace('.', ',') + ' giây kể từ lúc úp bát (máy được nhìn càng lâu càng đúng).' : 'Đặt cược trước khi lắc. Máy chỉ được nhìn ' + String(OBS_T).replace('.', ',') + ' giây đầu sau khi bát úp.';
  }
  function bet(k) {
    if (G.scene === 'done') resetRound();
    if (G.scene !== 'bet') return;
    var total = AN.reduce(function (s, n) { return s + G.bets[n]; }, 0);
    if (total + G.chip > G.pts) { toast('Không đủ điểm'); return; }
    G.bets[k] += G.chip; beep(520, 0.05); renderBoard();
  }
  document.querySelectorAll('.chip').forEach(function (c) {
    c.addEventListener('click', function () { document.querySelectorAll('.chip').forEach(function (x) { x.classList.remove('on'); }); c.classList.add('on'); G.chip = +c.dataset.v; });
  });
  document.querySelectorAll('.obs button').forEach(function (c) {
    c.addEventListener('click', function () {
      if (G.scene === 'rolling' || G.scene === 'slam') return;
      document.querySelectorAll('.obs button').forEach(function (x) { x.setAttribute('aria-pressed', 'false'); });
      c.setAttribute('aria-pressed', 'true'); OBS_T = +c.dataset.t; renderBoard();
    });
  });
  $('clear').addEventListener('click', function () { if (G.scene === 'done') resetRound(); AN.forEach(function (n) { G.bets[n] = 0; }); renderBoard(); });

  function renderPred() {
    var ol = $('pred'), p = G.pred;
    var html = '';
    for (var i = 0; i < 3; i++) {
      var h = p ? p.hist[i] : null, n = p ? p.n : 0;
      var top = -1, sec = -1;
      if (h && n) { top = h.indexOf(Math.max.apply(null, h)); var c = h.slice(); c[top] = -1; sec = c.indexOf(Math.max.apply(null, c)); if (!c[sec]) sec = -1; }
      var pct = top >= 0 ? Math.round(h[top] / n * 100) : 0;
      html += '<li><span class="dot" style="background:' + DIE_COL[i] + '"></span>' +
        (top >= 0 ? '<img alt="" src="' + faceURL[AN[top]] + '">' : '<span></span>') +
        '<div><div class="nm"><span>' + (top >= 0 ? NM[AN[top]] : 'Viên ' + (i + 1)) + '</span><span>' + (top >= 0 ? pct + '%' : '…') + '</span></div>' +
        '<div class="bar"><i style="width:' + pct + '%"></i></div>' +
        '<div class="alt">' + (sec >= 0 ? 'Kế tiếp: ' + NM[AN[sec]] + ' ' + Math.round(h[sec] / n * 100) + '%' : (p ? (p.n >= ROLLOUTS ? 'Mọi tương lai đều ra mặt này' : 'Đang tính…') : 'Chờ bát úp')) + '</div></div></li>';
    }
    ol.innerHTML = html;
    var lk = $('lock');
    if (G.locked) {
      lk.classList.add('on');
      lk.innerHTML = 'Máy chốt: <b>' + G.locked.map(function (f) { return NM[AN[f]]; }).join(' · ') + '</b>' +
        (G.result ? '<br>Kết quả: ' + G.result.map(function (f) { return NM[AN[f]]; }).join(' · ') + ' (đúng ' + G.locked.filter(function (f, i) { return f === G.result[i]; }).length + '/3)' : '<br>' + (p ? p.n : 0) + '/' + ROLLOUTS + ' tương lai đã chạy');
    } else if (p) { lk.classList.add('on'); lk.innerHTML = 'Đang chạy thử tương lai: <b>' + p.n + '/' + ROLLOUTS + '</b>'; }
    else lk.classList.remove('on');
  }

  var toastT = 0;
  function toast(s) { var t = $('toast'); t.textContent = s; t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(function () { t.classList.remove('on'); }, 2200); }

  /* ---------- âm thanh ---------- */
  var AC = null, muted = false, lastClick = 0;
  function audio() { if (!AC) { try { AC = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) {} } if (AC && AC.state === 'suspended') AC.resume(); }
  function beep(f, d) {
    if (!AC || muted) return;
    var o = AC.createOscillator(), g = AC.createGain(); o.frequency.value = f; g.gain.value = 0.06;
    g.gain.exponentialRampToValueAtTime(0.0001, AC.currentTime + d); o.connect(g).connect(AC.destination); o.start(); o.stop(AC.currentTime + d);
  }
  var noiseBuf = null;
  function click(v) {
    if (!AC || muted) return;
    var now = AC.currentTime; if (now - lastClick < 0.025) return; lastClick = now;
    if (!noiseBuf) { noiseBuf = AC.createBuffer(1, 2048, AC.sampleRate); var d = noiseBuf.getChannelData(0); for (var i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / 260); }
    var s = AC.createBufferSource(), f = AC.createBiquadFilter(), g = AC.createGain();
    s.buffer = noiseBuf; s.playbackRate.value = 0.8 + Math.random() * 0.5; f.type = 'bandpass'; f.frequency.value = 2600 + Math.random() * 1400; f.Q.value = 2.5;
    g.gain.value = Math.min(0.5, v * 0.05); s.connect(f).connect(g).connect(AC.destination); s.start();
  }

  /* ---------- sóng va chạm ---------- */
  var wave = $('wave'), wg = wave.getContext('2d'), wbuf = new Float32Array(160), wpos = 0, wacc = 0;
  function pushWave(v) { wbuf[wpos] = Math.max(wbuf[wpos], v); }
  function drawWave(dt) {
    wacc += dt; while (wacc > 1 / 40) { wacc -= 1 / 40; wpos = (wpos + 1) % wbuf.length; wbuf[wpos] = 0; }
    var dpr = Math.min(window.devicePixelRatio || 1, 2), w = wave.clientWidth, h = wave.clientHeight;
    if (wave.width !== Math.round(w * dpr)) { wave.width = Math.round(w * dpr); wave.height = Math.round(h * dpr); }
    wg.setTransform(dpr, 0, 0, dpr, 0, 0); wg.clearRect(0, 0, w, h);
    wg.fillStyle = 'rgba(20,13,10,.82)'; wg.fillRect(0, 0, w, h);
    var n = wbuf.length, bw = w / n;
    wg.fillStyle = '#e0b354';
    for (var i = 0; i < n; i++) {
      var v = wbuf[(wpos + 1 + i) % n], a = Math.min(1, v / 9) * (h * 0.42) + 1;
      wg.fillRect(i * bw, h / 2 - a, Math.max(1, bw - 1), a * 2);
    }
  }

  /* ---------- dự đoán (2 worker) ---------- */
  var workers = [], jobId = 0;
  try { for (var wi = 0; wi < 2; wi++) { var wk = new Worker('predictor.js?v=__V__'); wk.onmessage = onPred; workers.push(wk); } } catch (e) {}
  function startPrediction() {
    jobId++; G.pred = { id: jobId, n: 0, hist: [0, 1, 2].map(function () { return [0, 0, 0, 0, 0, 0]; }) };
    clearGhosts();
    var snap = S.snapshot(W);
    if (!workers.length) { localPredict(snap); return; }
    workers.forEach(function (w, i) { w.postMessage({ type: 'snap', id: jobId * 10 + i, snap: snap, max: ROLLOUTS / workers.length, paths: i === 0 ? 2 : 1 }); });
    renderPred();
  }
  function onPred(e) {
    var m = e.data, p = G.pred; if (!p || Math.floor(m.id / 10) !== p.id) return;
    m.items.forEach(function (it) { p.n++; it.faces.forEach(function (f, i) { p.hist[i][f]++; }); addGhost(it); });
    if (p.n >= ROLLOUTS && !G.locked) lockPred();
    renderPred();
  }
  var LW = null;
  function localPredict(snap) { // dự phòng không có Worker
    LW = LW || S.makeWorld(); var rng = S.rng(jobId);
    for (var i = 0; i < ROLLOUTS; i++) { var r = S.rollout(LW, snap, 1, rng, 4, i < 3); onPred({ data: { id: jobId * 10, items: [{ faces: r.faces, paths: r.paths, rest: i < 3 ? r.rest : null }] } }); }
  }
  function lockPred() {
    var p = G.pred; G.locked = p.hist.map(function (h) { return h.indexOf(Math.max.apply(null, h)); });
    beep(880, 0.12);
  }

  /* ---------- vòng ván ---------- */
  function resetRound() {
    G.scene = 'bet'; G.result = null; G.locked = null; G.pred = null; clearGhosts();
    AN.forEach(function (n) { G.bets[n] = 0; }); G.lidTarget = 0; renderBoard(); renderPred();
  }
  function startShake() {
    audio();
    if (G.scene === 'done') { var keep = Object.assign({}, G.bets); resetRound(); if (Q.get('rebet') !== '0') { var tot = AN.reduce(function (s, n) { return s + keep[n]; }, 0); if (tot <= G.pts) G.bets = keep; } }
    if (G.scene !== 'bet' && G.scene !== 'shaking') return;
    if (G.scene === 'bet') {
      var total = AN.reduce(function (s, n) { return s + G.bets[n]; }, 0);
      if (total > G.pts) { toast('Không đủ điểm'); return; }
      G.round++; plan = S.shakePlan(S.rng((Date.now() ^ (G.round * 2654435761)) >>> 0)); shakeT = 0; amp = 0; G.holdT = 0;
      G.scene = 'shaking'; G.pred = null; G.locked = null; clearGhosts();
      W.dice.forEach(function (b) { b.wakeUp(); });
      $('hintA').classList.add('off');
    }
    G.held = true; $('shake').classList.add('held'); renderBoard(); renderPred();
  }
  function endShake() {
    G.held = false; $('shake').classList.remove('held');
  }
  function beginSlam() {
    G.scene = 'slam'; G.slamming = 0; slamFrom = { x: W.bowl.position.x, y: W.bowl.position.y, z: W.bowl.position.z }; renderBoard();
  }
  function openBowl() {
    if (G.scene !== 'covered') return;
    audio(); G.scene = 'opening'; G.lidTarget = 1; beep(330, 0.1); renderBoard();
  }
  function settle() {
    G.result = W.dice.map(function (b) { return S.faceUp(b).face; });
    var win = 0, lose = 0;
    AN.forEach(function (n, i) {
      var b = G.bets[n]; if (!b) return;
      var c = G.result.filter(function (f) { return f === i; }).length;
      if (c) win += b * c; else lose += b;
    });
    G.pts += win - lose; if (G.pts < 10) { G.pts = 1000; toast('Hết điểm, nạp lại 1.000 điểm ảo'); }
    store.setItem('bc.pts', G.pts);
    if (G.locked) {
      var hit = G.locked.filter(function (f, i) { return f === G.result[i]; }).length;
      G.acc.hit += hit; G.acc.all += 3; G.acc.rounds++; store.setItem('bc.acc', JSON.stringify(G.acc));
    }
    var msg = G.result.map(function (f) { return NM[AN[f]]; }).join(' · ');
    if (win || lose) toast(msg + (win - lose >= 0 ? '  +' + fmt(win - lose) : '  −' + fmt(lose - win)) + ' điểm');
    else toast(msg);
    beep(win > lose ? 990 : 300, 0.2);
    G.scene = 'done'; renderBoard(); renderPred();
  }

  function physicsStep() {
    if (G.scene === 'shaking') {
      amp = Math.min(1, amp + DT * 4); shakeT += DT; G.holdT += DT;
      S.driveBowl(W, S.shakePose(plan, shakeT, amp));
      if (!G.held && G.holdT > 0.45) beginSlam();
    } else if (G.scene === 'slam') {
      G.slamming++; var k = G.slamming / Math.round(0.18 / DT), e = k * k;
      S.driveBowl(W, { x: slamFrom.x * (1 - e), y: slamFrom.y * (1 - e), z: slamFrom.z * (1 - e), rx: 0, rz: 0 });
      if (k >= 1) { S.stopBowl(W); G.scene = 'rolling'; G.sinceSlam = 0; calm = 0; nudges = 0; beep(140, 0.15); pushWave(10); if (!OBS_T) startPrediction(); }
    }
    S.stepWorld(W);
    if (G.scene === 'rolling') {
      G.sinceSlam += DT;
      if (!G.pred && G.sinceSlam >= OBS_T - 1e-9) startPrediction();
      if (Math.round(G.sinceSlam / DT) % 6 === 0) {
        if (S.settled(W) && G.sinceSlam > 0.85) { calm++; if (calm > 2) { if (nudges < 6 && S.nudgeCocked(W)) { nudges++; calm = 0; } else { G.scene = 'covered'; renderBoard(); } } }
        else calm = 0;
      }
      if (G.sinceSlam > 12 && G.scene === 'rolling') { G.scene = 'covered'; renderBoard(); }
    }
    while (impacts.length) { var v = impacts.pop(); pushWave(v); click(v); }
  }

  /* ---------- input ---------- */
  var sb = $('shake');
  sb.addEventListener('pointerdown', function (e) { e.preventDefault(); sb.setPointerCapture && sb.setPointerCapture(e.pointerId); startShake(); });
  ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(function (t) { sb.addEventListener(t, endShake); });
  sb.addEventListener('keydown', function (e) { if (e.code === 'Enter' && !e.repeat) { startShake(); setTimeout(endShake, 900); } });
  $('open').addEventListener('click', openBowl);
  window.addEventListener('keydown', function (e) {
    if (e.code === 'Space') { e.preventDefault(); if (!e.repeat) startShake(); }
    if (e.code === 'KeyO') openBowl();
    if (e.code === 'KeyM') muted = !muted;
  });
  window.addEventListener('keyup', function (e) { if (e.code === 'Space') endShake(); });

  /* ---------- render ---------- */
  function placeCams() {
    camA.position.set(0, 8.6, 11.2); camA.lookAt(0, 0.9, 0);
    camB.position.set(0, 12.5, 5.2); camB.lookAt(0, 0.2, 0.2);
  }
  placeCams();
  function vp(el, cam) {
    var r = el.getBoundingClientRect(); if (r.bottom < 0 || r.top > innerHeight || r.width < 2) return;
    var y = innerHeight - r.bottom;
    R.setViewport(r.left, y, r.width, r.height); R.setScissor(r.left, y, r.width, r.height);
    cam.aspect = r.width / r.height;
    // lùi camera cho vừa bát theo tỉ lệ khung (điện thoại dọc thì khung hẹp)
    var half = Math.tan(cam.fov * Math.PI / 360), fit = Math.min(half, half * cam.aspect);
    var need = (cam === camA ? 4.6 : 4.3) / fit, dir = cam === camA ? [0, 0.58, 0.76] : [0, 0.92, 0.38];
    var tgt = cam === camA ? [0, 0.9, 0] : [0, 0.2, r.width < 520 ? 2.2 : 0.2];
    var l = Math.hypot(dir[0], dir[1], dir[2]);
    cam.position.set(tgt[0] + dir[0] / l * need, tgt[1] + dir[1] / l * need, tgt[2] + dir[2] / l * need); cam.lookAt(tgt[0], tgt[1], tgt[2]);
    cam.updateProjectionMatrix(); R.render(scene, cam);
  }
  var tmpQ = new THREE.Quaternion();
  function sync(dt) {
    rig.position.copy(W.bowl.position); rig.quaternion.copy(W.bowl.quaternion);
    G.lidLift += (G.lidTarget - G.lidLift) * Math.min(1, dt * 5);
    lid.position.set(-G.lidLift * 2.6, G.lidLift * 4.2, -G.lidLift * 1.4); lid.rotation.z = G.lidLift * 0.7;
    if (G.scene === 'opening' && G.lidLift > 0.85) settle();
    W.dice.forEach(function (b, i) {
      dieMeshes[i].position.copy(b.position); dieMeshes[i].quaternion.copy(b.quaternion);
      rings[i].position.set(b.position.x, Math.max(0.02, b.position.y - 0.48), b.position.z);
    });
    ghosts.visible = G.scene === 'rolling' || G.scene === 'covered';
  }
  var last = clock.now(), accum = 0, frames = 0;
  function frame() {
    var now = clock.now(), dt = Math.min(0.1, Math.max(0, now - last)); last = now;
    if (!manual) { accum += dt; while (accum >= DT) { physicsStep(); accum -= DT; } }
    sync(dt); drawWave(dt); draw(); frames++;
    if (G.scene === 'rolling' && frames % 10 === 0) renderPred();
    requestAnimationFrame(frame);
  }
  function draw() {
    if (canvas.width !== Math.round(innerWidth * R.getPixelRatio()) || canvas.height !== Math.round(innerHeight * R.getPixelRatio())) R.setSize(innerWidth, innerHeight, false);
    R.setScissor(0, 0, innerWidth, innerHeight); R.setClearColor(0x000000, 0); R.clear();
    vp($('viewA'), camA); vp($('viewB'), camB);
  }
  var manual = Q.get('manual') === '1';

  BauFaces.loadImages(AN, function () { buildUI(); buildDieMats(); dieMeshes.forEach(function (m) { m.material = dieMats; }); });
  buildUI();
  requestAnimationFrame(frame);

  /* ---------- hook cho test ---------- */
  window.game = {
    get scene() { return G.scene; }, state: G, world: W,
    press: function (code) { if (code === 'Space') startShake(); if (code === 'KeyO') openBowl(); },
    hold: function (sec) { startShake(); var n = Math.round(sec / DT); for (var i = 0; i < n; i++) physicsStep(); endShake(); for (i = 0; i < 200 && G.scene === 'shaking'; i++) physicsStep(); },
    step: function (n) { for (var i = 0; i < (n || 1); i++) physicsStep(); sync(1 / 60); },
    bet: bet, open: openBowl, render: draw,
    faces: function () { return W.dice.map(function (b) { return AN[S.faceUp(b).face]; }); }
  };
})();

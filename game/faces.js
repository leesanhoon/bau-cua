/* Mặt xúc xắc: vẽ bằng canvas (dự phòng), thay bằng ảnh img/<con>.webp nếu có. */
(function () {
  var COL = { bau: '#2f7d3a', cua: '#c23a22', tom: '#d9662a', ca: '#2b5fa8', ga: '#b8321f', nai: '#9a6a2c' };
  var BG = '#fbf3df';
  function ctxOf(s) { var c = document.createElement('canvas'); c.width = c.height = s; return [c, c.getContext('2d')]; }
  function line(g, w) { g.lineWidth = w; g.lineJoin = 'round'; g.lineCap = 'round'; g.strokeStyle = '#2a1a12'; }
  var draw = {
    bau: function (g) {
      line(g, 9); g.fillStyle = COL.bau;
      g.beginPath(); g.arc(128, 165, 62, 0, 7); g.fill(); g.stroke();
      g.beginPath(); g.arc(128, 92, 38, 0, 7); g.fill(); g.stroke();
      g.fillStyle = '#7a4a1e'; g.fillRect(120, 40, 16, 22); g.strokeRect(120, 40, 16, 22);
      g.fillStyle = '#5fae4c'; g.beginPath(); g.ellipse(160, 48, 26, 12, -0.4, 0, 7); g.fill(); g.stroke();
      g.strokeStyle = 'rgba(255,255,255,.55)'; g.lineWidth = 7; g.beginPath(); g.arc(108, 150, 30, 3.6, 4.6); g.stroke();
    },
    cua: function (g) {
      line(g, 8); g.fillStyle = COL.cua;
      for (var s = -1; s <= 1; s += 2) {
        for (var k = 0; k < 3; k++) { g.beginPath(); g.moveTo(128 + s * 50, 150 + k * 16); g.lineTo(128 + s * 92, 168 + k * 22); g.lineTo(128 + s * 104, 200 + k * 14); g.stroke(); }
        g.beginPath(); g.moveTo(128 + s * 40, 118); g.lineTo(128 + s * 70, 80); g.stroke();
        g.beginPath(); g.ellipse(128 + s * 78, 66, 26, 20, s * 0.5, 0, 7); g.fill(); g.stroke();
        g.beginPath(); g.moveTo(128 + s * 82, 48); g.lineTo(128 + s * 76, 70); g.stroke();
      }
      g.beginPath(); g.ellipse(128, 140, 70, 46, 0, 0, 7); g.fill(); g.stroke();
      g.fillStyle = '#fff'; for (s = -1; s <= 1; s += 2) { g.beginPath(); g.arc(128 + s * 22, 104, 10, 0, 7); g.fill(); g.stroke(); }
      g.fillStyle = '#2a1a12'; for (s = -1; s <= 1; s += 2) { g.beginPath(); g.arc(128 + s * 22, 104, 4, 0, 7); g.fill(); }
    },
    tom: function (g) {
      line(g, 8); g.fillStyle = COL.tom;
      var pts = [[70, 92, 30], [104, 112, 28], [134, 134, 26], [156, 160, 23], [168, 188, 19], [168, 212, 15]];
      for (var i = pts.length - 1; i >= 0; i--) { g.beginPath(); g.arc(pts[i][0], pts[i][1], pts[i][2], 0, 7); g.fill(); g.stroke(); }
      g.beginPath(); g.moveTo(168, 222); g.lineTo(140, 238); g.lineTo(196, 238); g.closePath(); g.fill(); g.stroke();
      g.beginPath(); g.moveTo(48, 80); g.quadraticCurveTo(80, 20, 210, 30); g.stroke();
      g.beginPath(); g.moveTo(52, 92); g.quadraticCurveTo(110, 60, 220, 70); g.stroke();
      g.fillStyle = '#2a1a12'; g.beginPath(); g.arc(62, 84, 6, 0, 7); g.fill();
      for (i = 1; i < 4; i++) { g.beginPath(); g.moveTo(pts[i][0] - 14, pts[i][1] + 16); g.lineTo(pts[i][0] - 30, pts[i][1] + 40); g.stroke(); }
    },
    ca: function (g) {
      line(g, 8); g.fillStyle = COL.ca;
      g.beginPath(); g.moveTo(186, 128); g.lineTo(232, 90); g.lineTo(226, 128); g.lineTo(232, 168); g.closePath(); g.fill(); g.stroke();
      g.beginPath(); g.ellipse(118, 128, 78, 46, 0, 0, 7); g.fill(); g.stroke();
      g.beginPath(); g.moveTo(100, 84); g.quadraticCurveTo(128, 50, 156, 90); g.fill(); g.stroke();
      g.strokeStyle = 'rgba(255,255,255,.6)'; g.lineWidth = 5;
      for (var x = 104; x <= 164; x += 20) { g.beginPath(); g.arc(x, 128, 18, -1.1, 1.1); g.stroke(); }
      line(g, 8); g.fillStyle = '#fff'; g.beginPath(); g.arc(70, 118, 12, 0, 7); g.fill(); g.stroke();
      g.fillStyle = '#2a1a12'; g.beginPath(); g.arc(68, 118, 5, 0, 7); g.fill();
    },
    ga: function (g) {
      line(g, 8);
      g.fillStyle = '#2f5d3a'; g.beginPath(); g.moveTo(150, 130); g.quadraticCurveTo(230, 60, 214, 150); g.quadraticCurveTo(200, 190, 160, 180); g.fill(); g.stroke();
      g.fillStyle = COL.ga; g.beginPath(); g.ellipse(124, 150, 60, 46, 0.2, 0, 7); g.fill(); g.stroke();
      g.fillStyle = '#e3a12c'; g.beginPath(); g.ellipse(92, 96, 26, 34, 0, 0, 7); g.fill(); g.stroke();
      g.fillStyle = '#d0281c'; g.beginPath(); g.arc(84, 58, 12, 0, 7); g.arc(98, 56, 11, 0, 7); g.fill(); g.stroke();
      g.fillStyle = '#f0b62a'; g.beginPath(); g.moveTo(66, 90); g.lineTo(46, 98); g.lineTo(66, 104); g.closePath(); g.fill(); g.stroke();
      g.fillStyle = '#2a1a12'; g.beginPath(); g.arc(84, 88, 5, 0, 7); g.fill();
      g.beginPath(); g.moveTo(112, 192); g.lineTo(108, 228); g.moveTo(140, 192); g.lineTo(144, 228); g.stroke();
    },
    nai: function (g) {
      line(g, 8); g.fillStyle = COL.nai;
      g.beginPath(); g.ellipse(140, 150, 66, 36, 0, 0, 7); g.fill(); g.stroke();
      g.beginPath(); g.moveTo(94, 140); g.lineTo(76, 86); g.lineTo(104, 84); g.lineTo(118, 132); g.fill(); g.stroke();
      g.beginPath(); g.ellipse(80, 78, 26, 18, -0.3, 0, 7); g.fill(); g.stroke();
      g.beginPath(); g.moveTo(80, 62); g.lineTo(70, 24); g.moveTo(74, 40); g.lineTo(54, 30); g.moveTo(92, 62); g.lineTo(110, 26); g.moveTo(104, 40); g.lineTo(124, 32); g.stroke();
      for (var x = 96; x <= 192; x += 32) { g.beginPath(); g.moveTo(x, 180); g.lineTo(x - 2, 226); g.stroke(); }
      g.fillStyle = '#fbf3df'; [[124, 140], [152, 132], [176, 150], [140, 162]].forEach(function (p) { g.beginPath(); g.arc(p[0], p[1], 6, 0, 7); g.fill(); });
      g.fillStyle = '#2a1a12'; g.beginPath(); g.arc(72, 76, 4, 0, 7); g.fill();
    }
  };
  var imgs = {};
  function face(name, size, forDie) {
    size = size || 256;
    var r = ctxOf(256), c = r[0], g = r[1];
    g.fillStyle = BG; g.fillRect(0, 0, 256, 256);
    if (forDie) { g.strokeStyle = '#c9a565'; g.lineWidth = 10; g.strokeRect(12, 12, 232, 232); }
    var im = imgs[name];
    if (im && im.complete && im.naturalWidth) { g.drawImage(im, 26, 26, 204, 204); }
    else { g.save(); g.translate(128, 128); g.scale(0.86, 0.86); g.translate(-128, -128); draw[name](g); g.restore(); }
    if (size === 256) return c;
    var o = ctxOf(size); o[1].drawImage(c, 0, 0, size, size); return o[0];
  }
  function loadImages(list, done) {
    var left = list.length; if (!left) return done();
    list.forEach(function (n) { var im = new Image(); im.onload = im.onerror = function () { if (--left === 0) done(); }; im.src = 'img/' + n + '.webp?v=__V__'; imgs[n] = im; });
  }
  window.BauFaces = { face: face, color: COL, loadImages: loadImages };
})();

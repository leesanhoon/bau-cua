/* Worker dự đoán: nhận ảnh chụp trạng thái (có nhiễu) → chạy nhiều lần mô phỏng tương lai → gửi phân bố mặt ngửa. */
importScripts('vendor/cannon.js?v=__V__');
self.CANNON = CANNON;
importScripts('sim.js?v=__V__');
var W = BauSim.makeWorld(), job = null, rng = BauSim.rng(7);
self.onmessage = function (e) {
  var m = e.data;
  if (m.type === 'snap') { job = { id: m.id, snap: m.snap, n: 0, max: m.max || 40, paths: m.paths || 3 }; rng = BauSim.rng(m.id * 131 + 1); pump(); }
  if (m.type === 'stop') job = null;
};
var busy = false;
function pump() {
  if (busy) return; busy = true;
  setTimeout(function run() {
    if (!job || job.n >= job.max) { busy = false; return; }
    var j = job, out = [];
    for (var k = 0; k < 2 && j.n < j.max; k++, j.n++) {
      var r = BauSim.rollout(W, j.snap, 1, rng, 4, j.n < j.paths);
      out.push({ faces: r.faces, paths: r.paths, rest: j.n < j.paths ? r.rest : null });
    }
    if (job === j) self.postMessage({ type: 'res', id: j.id, items: out, n: j.n });
    setTimeout(run, 0);
  }, 0);
}

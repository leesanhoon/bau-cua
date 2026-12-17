/* Bầu Cua Lab — physics core (cannon-es). Shared by the page, the predictor worker and node tests.
   Units: 1 = cạnh xúc xắc. Không phụ thuộc DOM. */
(function (root) {
  var C = root.CANNON;
  var ANIMALS = ['bau', 'cua', 'tom', 'ca', 'ga', 'nai'];
  var NAMES = { bau: 'Bầu', cua: 'Cua', tom: 'Tôm', ca: 'Cá', ga: 'Gà', nai: 'Nai' };
  // local face normals of the die, index = face id (opposite pairs: bầu-nai, cua-gà, tôm-cá)
  var AXES = [[0, 1, 0], [1, 0, 0], [0, 0, 1], [0, 0, -1], [-1, 0, 0], [0, -1, 0]];
  var DT = 1 / 120;
  var P = {
    g: 42, floorR: 2.75, wallH: 2.3, dieHalf: 0.5, segs: 16,
    dieMass: 1, restitution: 0.32, friction: 0.28
  };

  function mulberry32(a) {
    return function () {
      a |= 0; a = a + 0x6D2B79F5 | 0;
      var t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }
  function gauss(rng) {
    var u = 1 - rng(), v = rng();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  }

  function makeWorld() {
    var world = new C.World({ gravity: new C.Vec3(0, -P.g, 0) });
    world.allowSleep = true;
    world.solver.iterations = 12;
    var mBowl = new C.Material('bowl'), mDie = new C.Material('die');
    world.addContactMaterial(new C.ContactMaterial(mBowl, mDie, { friction: P.friction, restitution: P.restitution }));
    world.addContactMaterial(new C.ContactMaterial(mDie, mDie, { friction: 0.2, restitution: 0.25 }));

    // bát + đĩa = một khối kinematic (tay cầm cả bộ lắc)
    var bowl = new C.Body({ mass: 0, type: C.Body.KINEMATIC, material: mBowl });
    bowl.addShape(new C.Box(new C.Vec3(P.floorR + 0.6, 0.5, P.floorR + 0.6)), new C.Vec3(0, -0.5, 0));
    bowl.addShape(new C.Box(new C.Vec3(P.floorR + 0.6, 0.5, P.floorR + 0.6)), new C.Vec3(0, P.wallH + 0.5, 0));
    var n = P.segs, w = 2 * Math.PI * (P.floorR + 0.5) / n * 0.62;
    for (var i = 0; i < n; i++) {
      var a = i / n * Math.PI * 2;
      var q = new C.Quaternion(); q.setFromAxisAngle(new C.Vec3(0, 1, 0), -a);
      bowl.addShape(new C.Box(new C.Vec3(0.5, P.wallH / 2 + 0.5, w)),
        new C.Vec3(Math.cos(a) * (P.floorR + 0.5), P.wallH / 2, Math.sin(a) * (P.floorR + 0.5)), q);
    }
    bowl.collisionResponse = true; bowl.allowSleep = false;
    world.addBody(bowl);

    var dice = [];
    for (var d = 0; d < 3; d++) {
      var b = new C.Body({ mass: P.dieMass, material: mDie, shape: new C.Box(new C.Vec3(P.dieHalf, P.dieHalf, P.dieHalf)) });
      b.sleepSpeedLimit = 0.25; b.sleepTimeLimit = 0.35;
      b.linearDamping = 0.05; b.angularDamping = 0.08;
      b.position.set(-1.2 + d * 1.2, 0.5, (d - 1) * 0.3);
      world.addBody(b); dice.push(b);
    }
    return { world: world, bowl: bowl, dice: dice, t: 0 };
  }

  function faceUp(body) {
    var best = -2, idx = 0, v = new C.Vec3();
    for (var i = 0; i < 6; i++) {
      body.quaternion.vmult(new C.Vec3(AXES[i][0], AXES[i][1], AXES[i][2]), v);
      if (v.y > best) { best = v.y; idx = i; }
    }
    return { face: idx, flat: best };
  }

  function snapshot(S) {
    return S.dice.map(function (b) {
      return {
        p: [b.position.x, b.position.y, b.position.z],
        q: [b.quaternion.x, b.quaternion.y, b.quaternion.z, b.quaternion.w],
        v: [b.velocity.x, b.velocity.y, b.velocity.z],
        w: [b.angularVelocity.x, b.angularVelocity.y, b.angularVelocity.z]
      };
    });
  }

  function speed(b) { return b.velocity.length() + b.angularVelocity.length() * 0.5; }

  function settled(S) {
    for (var i = 0; i < S.dice.length; i++) {
      var b = S.dice[i];
      if (b.sleepState !== C.Body.SLEEPING && speed(b) > 0.12) return false;
    }
    return true;
  }

  // Xúc xắc dựa nghiêng vào thành bát: đẩy nhẹ vào tâm (giống luật "nghiêng thì lắc lại") — tất định.
  function nudgeCocked(S) {
    var any = false;
    S.dice.forEach(function (b) {
      var f = faceUp(b);
      if (f.flat < 0.985 && speed(b) < 0.4) {
        b.wakeUp();
        var dx = -b.position.x, dz = -b.position.z, l = Math.hypot(dx, dz) || 1;
        b.velocity.set(dx / l * 2.2, 3.2, dz / l * 2.2);
        b.angularVelocity.set(dz / l * 4, 0, -dx / l * 4);
        any = true;
      }
    });
    return any;
  }

  function stepWorld(S) { S.world.step(DT); S.t += DT; }

  function applySnap(S, snap, noise, rng) {
    for (var i = 0; i < S.dice.length; i++) {
      var b = S.dice[i], s = snap[i], k = noise || 0;
      var n = function (sc) { return k ? gauss(rng) * k * sc : 0; };
      b.position.set(s.p[0] + n(0.03), s.p[1] + n(0.015), s.p[2] + n(0.03));
      b.quaternion.set(s.q[0] + n(0.02), s.q[1] + n(0.02), s.q[2] + n(0.02), s.q[3] + n(0.02));
      b.quaternion.normalize();
      var vs = 1 + n(0.12), ws = 1 + n(0.18);
      b.velocity.set(s.v[0] * vs + n(0.15), s.v[1] * vs + n(0.15), s.v[2] * vs + n(0.15));
      b.angularVelocity.set(s.w[0] * ws + n(0.6), s.w[1] * ws + n(0.6), s.w[2] * ws + n(0.6));
      b.wakeUp(); b.sleepState = C.Body.AWAKE;
    }
  }

  /* Một lần mô phỏng tương lai từ trạng thái quan sát (có nhiễu cảm biến).
     Trả về mặt ngửa cuối của từng viên + quỹ đạo rút gọn. */
  function rollout(S, snap, noise, rng, maxT, keepPath) {
    S.bowl.position.set(0, 0, 0); S.bowl.quaternion.set(0, 0, 0, 1);
    S.bowl.velocity.set(0, 0, 0); S.bowl.angularVelocity.set(0, 0, 0);
    applySnap(S, snap, noise, rng);
    var paths = keepPath ? S.dice.map(function () { return []; }) : null;
    var steps = 0, max = Math.round((maxT || 3.5) / DT), calm = 0, nudges = 0;
    while (steps < max) {
      stepWorld(S); steps++;
      if (keepPath && steps % 4 === 0) S.dice.forEach(function (b, i) { paths[i].push(b.position.x, b.position.y, b.position.z); });
      if (steps % 6 === 0) {
        if (settled(S)) {
          calm++;
          if (calm > 2) { if (nudges < 6 && nudgeCocked(S)) { nudges++; calm = 0; } else break; }
        } else calm = 0;
      }
    }
    return {
      faces: S.dice.map(function (b) { return faceUp(b).face; }),
      rest: S.dice.map(function (b) { return { p: [b.position.x, b.position.y, b.position.z], q: [b.quaternion.x, b.quaternion.y, b.quaternion.z, b.quaternion.w] }; }),
      paths: paths, steps: steps
    };
  }

  /* Đường lắc của tay: tổng các sóng sin pha ngẫu nhiên (seed). */
  function shakePlan(rng) {
    var w = [];
    for (var i = 0; i < 3; i++) w.push({ f: 2.2 + rng() * 2.6, px: rng() * 6.3, pz: rng() * 6.3, py: rng() * 6.3, ax: 0.55 + rng() * 0.5, az: 0.55 + rng() * 0.5, ay: 0.35 + rng() * 0.35 });
    return { waves: w, tilt: 0.16 + rng() * 0.1, tp: rng() * 6.3 };
  }
  function shakePose(plan, t, amp) {
    var x = 0, y = 0, z = 0;
    plan.waves.forEach(function (o) {
      x += Math.sin(t * o.f * 6.283 + o.px) * o.ax;
      z += Math.sin(t * o.f * 6.283 * 1.07 + o.pz) * o.az;
      y += Math.sin(t * o.f * 6.283 * 1.6 + o.py) * o.ay;
    });
    var rx = Math.sin(t * 9.1 + plan.tp) * plan.tilt, rz = Math.cos(t * 7.7 + plan.tp) * plan.tilt;
    return { x: x * amp, y: 1.3 * amp + y * amp, z: z * amp, rx: rx * amp, rz: rz * amp };
  }

  /* Đặt vận tốc kinematic để khối bát tới đúng pose sau một bước. */
  function driveBowl(S, pose) {
    var b = S.bowl;
    b.velocity.set((pose.x - b.position.x) / DT, (pose.y - b.position.y) / DT, (pose.z - b.position.z) / DT);
    var target = new C.Quaternion(); target.setFromEuler(pose.rx, 0, pose.rz, 'XYZ');
    var inv = b.quaternion.inverse(), dq = target.mult(inv);
    if (dq.w < 0) { dq.x = -dq.x; dq.y = -dq.y; dq.z = -dq.z; dq.w = -dq.w; }
    var s = Math.sqrt(Math.max(0, 1 - dq.w * dq.w)), ang = 2 * Math.acos(Math.min(1, dq.w));
    if (s < 1e-6) b.angularVelocity.set(0, 0, 0);
    else b.angularVelocity.set(dq.x / s * ang / DT, dq.y / s * ang / DT, dq.z / s * ang / DT);
  }
  function stopBowl(S) {
    S.bowl.velocity.set(0, 0, 0); S.bowl.angularVelocity.set(0, 0, 0);
    S.bowl.position.set(0, 0, 0); S.bowl.quaternion.set(0, 0, 0, 1);
  }

  /* Một ván trọn vẹn không giao diện (cho test & benchmark). */
  function playRound(S, seed, holdT) {
    var rng = mulberry32(seed), plan = shakePlan(rng), t = 0, amp = 0;
    var n = Math.round(holdT / DT);
    for (var i = 0; i < n; i++) { amp = Math.min(1, amp + DT * 4); driveBowl(S, shakePose(plan, t, amp)); stepWorld(S); t += DT; }
    // đập bát xuống
    var from = { x: S.bowl.position.x, y: S.bowl.position.y, z: S.bowl.position.z }, slam = Math.round(0.18 / DT);
    for (var j = 1; j <= slam; j++) {
      var k = j / slam, e = k * k;
      driveBowl(S, { x: from.x * (1 - e), y: from.y * (1 - e), z: from.z * (1 - e), rx: 0, rz: 0 }); stepWorld(S);
    }
    stopBowl(S);
    return { slamT: S.t };
  }

  root.BauSim = {
    C: C, ANIMALS: ANIMALS, NAMES: NAMES, AXES: AXES, DT: DT, P: P,
    rng: mulberry32, gauss: gauss, makeWorld: makeWorld, faceUp: faceUp, snapshot: snapshot,
    settled: settled, nudgeCocked: nudgeCocked, stepWorld: stepWorld, rollout: rollout,
    shakePlan: shakePlan, shakePose: shakePose, driveBowl: driveBowl, stopBowl: stopBowl, playRound: playRound, speed: speed
  };
})(typeof self !== 'undefined' ? self : globalThis);

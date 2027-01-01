/* flightmodel.js — point-mass flight model with fly-by-wire style control laws.
 *
 * Loaded as a plain <script> in the browser (window.FlightModel) and
 * require()d by the Node test script. Axes match a three.js object:
 * forward -Z, up +Y, right +X; the attitude quaternion q maps body -> world.
 *
 * Realism comes from the forces: lift from angle of attack on a proper
 * lift-curve with a stall break, parasite + induced + Mach drag, thrust that
 * lapses with altitude and Mach, ISA air density, and control power that
 * scales with dynamic pressure. The jet flies like an F/A-18-class fighter:
 * rate-command pitch and roll with attitude hold when the stick is released,
 * an angle-of-attack limiter, a structural G limiter, and weathervane
 * stability that turns the nose into the airflow.
 */
(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.FlightModel = api;
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const G = 9.80665, RHO0 = 1.225, T0 = 288.15, A0 = 340.29, RHO_EXP = 4.2561;

    const AIRCRAFT = {
        // F/A-18 Hornet class, about 16.5 t loaded (empty 10.5 t + fuel + pilot)
        hornet: {
            mass: 16500, S: 38, incidence: 0.035,             // wing area m^2, 2 deg wing incidence
            clAlpha: 4.3, clMax: 1.5, clFlap: 0.5,         // per rad; clean; full flaps
            alphaBreak: 0.26, alphaPeak: 0.42,              // 15 deg, 24 deg
            cd0: 0.021, k: 0.09, cdFlap: 0.03, cdGear: 0.022, cdBrake: 0.09,
            thrustMil: 98000, thrustAB: 158000, abStart: 0.78,  // N total: 2 x F404 dry / with afterburner
            pitchRate: 0.6, rollRate: 3.9, yawRate: 0.22, rollQ: 14000,
            aoaMax: 0.44, gMax: 7.5, gMin: -3.0,            // 25 deg; +7.5 / -3 g
            gearHeight: 2.6, bellyHeight: 1.71, rotateSpeed: 60, tailPitch: 0.21, // reference point when on wheels / on her belly
            brakeDecel: 3.5, gearTime: 5, flapTime: 2.5, brakeTime: 1.2, steerRate: 1.0
        },

        // Su-34 Fullback class, about 38 t loaded (2 x AL-31F, 62 m^2 wing)
        flanker: {
            mass: 38000, S: 62, incidence: 0.02, clAlpha: 4.2, clMax: 1.6, clFlap: 0.55,
            alphaBreak: 0.28, alphaPeak: 0.45, cd0: 0.027, k: 0.10,
            cdFlap: 0.04, cdGear: 0.025, cdBrake: 0.10,
            thrustMil: 153000, thrustAB: 258000, abStart: 0.78,  // 2 x AL-31F-M1 dry / afterburner
            pitchRate: 0.5, rollRate: 2.6, yawRate: 0.2, rollQ: 14000,
            aoaMax: 0.44, gMax: 7.0, gMin: -3.0,
            gearHeight: 2.6, bellyHeight: 2.28, rotateSpeed: 75, tailPitch: 0.24,
            brakeDecel: 3.2, gearTime: 5, flapTime: 4, brakeTime: 2, steerRate: 0.8
        },

        // ATR 72-600 class twin turboprop, about 22 t (61 m^2 wing, 2 x 2,050 kW)
        turboprop: {
            mass: 22000, S: 61, incidence: 0.04, clAlpha: 5.4, clMax: 1.45, clFlap: 1.25,
            alphaBreak: 0.22, alphaPeak: 0.30, cd0: 0.024, k: 0.034,
            cdFlap: 0.07, cdGear: 0.028, cdBrake: 0.06,
            thrustMil: 70000, propPower: 3300000, abStart: 1.01, reverse: true, mach0: 0.62, machRise: 14,
            pitchRate: 0.16, rollRate: 0.5, yawRate: 0.1, rollQ: 6000,
            aoaMax: 0.26, gMax: 2.5, gMin: -1.0,
            gearHeight: 2.9, bellyHeight: 2.15, rotateSpeed: 58, tailPitch: 0.18,
            brakeDecel: 2.2, gearTime: 7, flapTime: 7, brakeTime: 3, steerRate: 0.7
        },

        // A320 class narrow-body airliner, about 62 t (122.6 m^2 wing, 2 x 120 kN)
        airliner: {
            mass: 62000, S: 122.6, incidence: 0.035, clAlpha: 5.5, clMax: 1.45, clFlap: 1.3,
            alphaBreak: 0.22, alphaPeak: 0.30, cd0: 0.022, k: 0.042,
            cdFlap: 0.065, cdGear: 0.02, cdBrake: 0.07,
            thrustMil: 240000, abStart: 1.01, reverse: true, mach0: 0.79, machRise: 12, // drag divergence near MMO
            pitchRate: 0.12, rollRate: 0.35, yawRate: 0.06, rollQ: 8000,
            aoaMax: 0.26, gMax: 2.5, gMin: -1.0,
            gearHeight: 4.0, bellyHeight: 3.36, rotateSpeed: 74, tailPitch: 0.20,
            brakeDecel: 2.5, gearTime: 7, flapTime: 7, brakeTime: 3, steerRate: 0.5
        }
    };

    const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
    const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
    const len = (a) => Math.sqrt(dot(a, a));
    const mix = (o, a, b, s) => { o.x = a.x + b.x * s; o.y = a.y + b.y * s; o.z = a.z + b.z * s; return o; };
    // rotate v by unit quaternion q
    function rot(q, v) {
        const tx = 2 * (q.y * v.z - q.z * v.y), ty = 2 * (q.z * v.x - q.x * v.z), tz = 2 * (q.x * v.y - q.y * v.x);
        return {
            x: v.x + q.w * tx + q.y * tz - q.z * ty,
            y: v.y + q.w * ty + q.z * tx - q.x * tz,
            z: v.z + q.w * tz + q.x * ty - q.y * tx
        };
    }
    // body -> world: q = yaw * pitch * roll (three.js 'YXZ')
    function fromEuler(pitch, yaw, roll) {
        const c1 = Math.cos(pitch / 2), s1 = Math.sin(pitch / 2), c2 = Math.cos(yaw / 2), s2 = Math.sin(yaw / 2);
        const c3 = Math.cos(roll / 2), s3 = Math.sin(roll / 2);
        return {
            x: s1 * c2 * c3 + c1 * s2 * s3, y: c1 * s2 * c3 - s1 * c2 * s3,
            z: c1 * c2 * s3 - s1 * s2 * c3, w: c1 * c2 * c3 + s1 * s2 * s3
        };
    }

    function liftCoef(a, ae) {
        const sgn = ae < 0 ? -1 : 1, x = Math.abs(ae), lin = a.clAlpha * a.alphaBreak;
        if (x <= a.alphaBreak) return a.clAlpha * ae;
        if (x <= a.alphaPeak) return sgn * (lin + (a.clMax - lin) * Math.sin((x - a.alphaBreak) / (a.alphaPeak - a.alphaBreak) * Math.PI / 2));
        return sgn * a.clMax * Math.max(0.35, 1 - (x - a.alphaPeak) * 1.6); // post-stall
    }
    // compressibility drag. Fighters are area-ruled and climb gently through Mach 1;
    // airliners hit their drag-divergence Mach number and pay steeply beyond it.
    function machDrag(a, m) {
        if (a.mach0) return a.machRise * Math.pow(Math.max(0, m - a.mach0), 2);
        return m <= 0.86 ? 0 : 0.014 * Math.pow(Math.min(1, (m - 0.86) / 0.3), 1.5) + 0.0035 * Math.max(0, m - 1.16);
    }
    // International Standard Atmosphere density ratio at altitude h (m)
    function sigma(h) {
        return Math.pow(Math.max(216.65, T0 - 0.0065 * h) / T0, RHO_EXP);
    }

    function create(name, opts) {
        const a = AIRCRAFT[name];
        const o = opts || {};
        return {
            a, t: 0, crashed: false, crashReason: '', onGround: true, gearTouched: false,
            pos: { x: o.x || 0, y: a.gearHeight, z: o.z || 0 }, vel: { x: 0, y: 0, z: 0 },
            q: fromEuler(0, o.heading || 0, 0), rate: { p: 0, q: 0, r: 0 },
            throttle: 0, flapIdx: 0, flaps: 0, gearUp: false, gear: 0, brakeOn: false, brake: 0, reverseOn: false,
            out: {}
        };
    }

    // engine output in newtons at the current throttle
    function thrustOf(s, a, thr, lapse, mach, V) {
        if (a.reverse && s.reverseOn && s.onGround && thr > 0.03) {
            return -0.45 * lapse * thr * a.thrustMil; // thrust reversers on the runway
        }
        if (a.propPower) { // propeller: plenty of pull standing still, then power-limited
            return lapse * thr * Math.min(a.thrustMil, a.propPower / Math.max(15, V));
        }
        return lapse * (thr <= a.abStart ? a.thrustMil * thr / a.abStart
            : a.thrustMil + (a.thrustAB - a.thrustMil) * (thr - a.abStart) / (1 - a.abStart));
    }

    // c: { pitch +1 = pull (nose up), roll +1 = right, yaw +1 = left }
    function step(s, c, dt) {
        const a = s.a;
        const ease = (v, target, seconds) => v + clamp(target - v, -dt / seconds, dt / seconds);
        s.flaps = ease(s.flaps, s.flapIdx / 4, a.flapTime);
        s.gear = ease(s.gear, s.gearUp ? 1 : 0, a.gearTime);
        s.brake = ease(s.brake, s.brakeOn ? 1 : 0, a.brakeTime);
        if (s.crashed) { s.vel.x = s.vel.y = s.vel.z = 0; readout(s); return s.out; }
        const n = Math.max(1, Math.ceil(dt / 0.0167)), h = dt / n;
        for (let i = 0; i < n && !s.crashed; i++) sub(s, c, a, h);
        s.t += dt;
        readout(s);
        return s.out;
    }

    function sub(s, c, a, h) {
        const right = rot(s.q, { x: 1, y: 0, z: 0 }), up = rot(s.q, { x: 0, y: 1, z: 0 }), fwd = rot(s.q, { x: 0, y: 0, z: -1 });
        const v = s.vel, V = Math.max(0.5, len(v));
        const sig = sigma(s.pos.y), rho = RHO0 * sig, qbar = 0.5 * rho * V * V;
        const mach = V / (A0 * Math.sqrt(Math.max(216.65, T0 - 0.0065 * s.pos.y) / T0));
        const qS = qbar * a.S, W = a.mass * G;

        // airflow seen by the body: angle of attack and sideslip
        const uf = dot(v, fwd), alpha = Math.atan2(-dot(v, up), Math.max(1, uf)), beta = Math.atan2(dot(v, right), Math.max(1, uf));
        const CL = liftCoef(a, alpha + a.incidence) + a.clFlap * s.flaps;
        const CD = a.cd0 + a.k * CL * CL + a.cdFlap * s.flaps + a.cdGear * s.gear + a.cdBrake * s.brake + machDrag(a, mach);
        const L = qS * CL, D = qS * CD, load = L / W;

        // thrust: dry up to abStart, afterburner beyond. Lapses with altitude,
        // dips a little with subsonic Mach, then recovers with ram compression.
        const lapse = Math.pow(sig, 0.72) * (mach <= 0.5 ? 1 - 0.2 * mach : 0.9 + 0.25 * (mach - 0.5));
        const thr = s.throttle;
        const T = thrustOf(s, a, thr, lapse, mach, V);

        // ---- control laws: rate command, attitude hold, AoA and G limiters ----
        const auth = Math.min(1, qbar / (qbar + 5000) / 0.75);          // control power ~ dynamic pressure
        const path = L / (a.mass * V);                                   // how fast lift turns the flight path
        const perRad = 3 * W / (a.clAlpha * Math.max(1, qS));           // pitch rate that buys one rad of AoA
        const bank = Math.atan2(-right.y, up.y);                         // + = right wing down
        const coord = path * Math.sin(bank);                             // turn coordination: turn with the flight path
        let qc = c.pitch * a.pitchRate * auth + coord * Math.sin(bank);
        if (s.onGround && V * Math.sqrt(sig) < a.rotateSpeed) qc = Math.min(qc, 0); // too slow to rotate
        qc = Math.min(qc, path + (a.aoaMax - alpha) * 4);                // AoA limiter (pull)
        qc = Math.min(qc, path + (a.gMax - load) * perRad);              // structural G limiter
        qc = Math.max(qc, -path + (-a.aoaMax * 0.7 - alpha) * 4);        // negative side
        qc = Math.max(qc, -path + (a.gMin - load) * perRad);
        let pc = -c.roll * a.rollRate * Math.min(1, Math.sqrt(qbar / a.rollQ)); // roll right = -Z
        // yaw about body up: + is nose left. Rudder left yaws left; the weathervane
        // term turns the nose into the sideslip; and the nose is yawed around with
        // the turn (a right turn is a negative rotation about up).
        let rc = c.yaw * a.yawRate * auth - beta * 1.8 * Math.min(1, qbar / 3000)
            - coord * Math.cos(bank);
        const k = Math.min(1, h * 8);
        s.rate.p += (pc - s.rate.p) * k;
        s.rate.q += (qc - s.rate.q) * k;
        s.rate.r += (rc - s.rate.r) * k;

        // attitude: integrate body rates
        let dq = { x: s.rate.q * h / 2, y: s.rate.r * h / 2, z: s.rate.p * h / 2, w: 1 };
        const nrm = Math.sqrt(dot(dq, dq) + 1);
        const q1 = { x: dq.x / nrm, y: dq.y / nrm, z: dq.z / nrm, w: dq.w / nrm }, q0 = s.q;
        s.q = {
            x: q0.w * q1.x + q0.x * q1.w + q0.y * q1.z - q0.z * q1.y,
            y: q0.w * q1.y - q0.x * q1.z + q0.y * q1.w + q0.z * q1.x,
            z: q0.w * q1.z + q0.x * q1.y - q0.y * q1.x + q0.z * q1.w,
            w: q0.w * q1.w - q0.x * q1.x - q0.y * q1.y - q0.z * q1.z
        };

        // ---- forces: thrust, lift, drag, side force, weight ----
        const R = rot(s.q, { x: 1, y: 0, z: 0 }), U = rot(s.q, { x: 0, y: 1, z: 0 }), F = rot(s.q, { x: 0, y: 0, z: -1 });
        const vn = { x: v.x / V, y: v.y / V, z: v.z / V };
        const along = dot(U, vn), lx = U.x - vn.x * along, ly = U.y - vn.y * along, lz = U.z - vn.z * along;
        const ll = Math.sqrt(lx * lx + ly * ly + lz * lz) || 1;         // lift dir: body up, square to the airflow
        const side = -qS * 0.6 * beta, m = a.mass;
        v.x += (F.x * T + lx / ll * L - vn.x * D + R.x * side) / m * h;
        v.y += (F.y * T + ly / ll * L - vn.y * D + R.y * side) / m * h - G * h;
        v.z += (F.z * T + lz / ll * L - vn.z * D + R.z * side) / m * h;
        s.pos.x += v.x * h; s.pos.y += v.y * h; s.pos.z += v.z * h;

        // ---- ground: wheels, nose-wheel steering, brakes, touchdown ----
        const contact = s.gear > 0.5 ? a.bellyHeight : a.gearHeight;
        if (s.pos.y <= contact + 1e-6 && v.y <= 0.02) {
            const f2 = rot(s.q, { x: 0, y: 0, z: -1 }), r2 = rot(s.q, { x: 1, y: 0, z: 0 }), u2 = rot(s.q, { x: 0, y: 1, z: 0 });
            const pitch = Math.asin(clamp(f2.y, -1, 1)), bank = Math.atan2(-r2.y, u2.y);
            if (!s.onGround && !s.gearTouched) s.gearTouched = true;     // first contact this flight
            if (!s.onGround) {
                const sink = -v.y;
                if (s.gear > 0.05 || sink > 6.5 || Math.abs(bank) > 0.2 || pitch < -0.05 || pitch > a.tailPitch + 0.03) {
                    s.crashed = true;
                    s.crashReason = s.gear > 0.05 ? 'gear was up' : sink > 6.5 ? Math.round(sink) + ' m/s sink rate'
                        : Math.abs(bank) > 0.2 ? 'wing hit the runway' : pitch < -0.05 ? 'nose-first impact' : 'tail strike';
                    s.pos.y = contact; v.x = v.y = v.z = 0;
                    return;
                }
                s.onGround = true; s.touchdownSink = sink;
            }
            s.pos.y = contact;
            v.y = Math.max(0, v.y);
            const hs = Math.hypot(v.x, v.z);
            if (hs > 0.01) {                                             // rolling friction and wheel brakes
                const dec = Math.min(hs, (0.25 + a.brakeDecel * s.brake + (s.gear > 0.5 ? 4 : 0)) * h);
                v.x -= v.x / hs * dec; v.z -= v.z / hs * dec;
            }
            // parked on her gear: level along the runway, nose free to rise, never to dig in
            const yaw = Math.atan2(-f2.x, -f2.z) + (c.yaw * (a.steerRate || 1) / (1 + hs / 10)) * Math.min(1, hs / 3) * h;
            s.q = fromEuler(clamp(pitch, 0, a.tailPitch), yaw, bank * Math.max(0, 1 - 8 * h));
            s.rate.p *= Math.max(0, 1 - 8 * h); s.rate.q *= Math.max(0, 1 - 8 * h); s.rate.r *= Math.max(0, 1 - 8 * h);
        } else {
            s.onGround = false;
        }
        if (s.pos.y < 0) { s.pos.y = 0; v.y = Math.max(0, v.y); }
    }

    function readout(s) {
        const a = s.a, v = s.vel, V = len(v);
        const f = rot(s.q, { x: 0, y: 0, z: -1 }), r = rot(s.q, { x: 1, y: 0, z: 0 }), u = rot(s.q, { x: 0, y: 1, z: 0 });
        const sig = sigma(s.pos.y);
        const uf = Math.max(1, dot(v, f));
        s.out = {
            speed: V, ias: V * Math.sqrt(sig), mach: V / (A0 * Math.sqrt(Math.max(216.65, T0 - 0.0065 * s.pos.y) / T0)),
            alt: Math.max(0, s.pos.y - a.gearHeight), vs: v.y,
            alpha: Math.atan2(-dot(v, u), uf), beta: Math.atan2(dot(v, r), uf),
            pitch: Math.asin(clamp(f.y, -1, 1)), roll: Math.atan2(-r.y, u.y), heading: Math.atan2(-f.x, -f.z),
            load: 0.5 * RHO0 * sig * V * V * a.S * (liftCoef(a, Math.atan2(-dot(v, u), uf) + a.incidence) + a.clFlap * s.flaps) / (a.mass * G),
            ab: s.throttle > a.abStart, agl: s.pos.y - a.gearHeight
        };
        return s.out;
    }

    return { AIRCRAFT, create, step, liftCoef, machDrag, sigma, G };
});

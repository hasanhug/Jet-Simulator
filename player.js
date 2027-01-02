/* player.js — Ryan, the rigged character you walk around the airport as.
 *
 * rigged_character_ryan.glb brings a full skeleton (body, hands with individual
 * fingers, face) but no locomotion, so the animation is authored here and
 * applied to the bones every frame:
 *   - standing: breathing, the weight over one leg with slow shifts, and small
 *     gestures from time to time (checking a watch, clasped hands, a look round)
 *   - walking and running: a gait driven by the actual speed. Each ankle follows
 *     a path (planted while the body passes over it, then swinging forward) and
 *     the hip and knee angles are solved for it, so feet plant instead of slide.
 *   - jumping (Space): a dip, the push-off, a flight with the feet tucked, and a
 *     landing that gives at the knees. A standing jump and a running jump.
 * Poses cross-fade with speed, so starting, stopping and sprinting never jump.
 * Sign conventions below were measured by skinning the mesh with each joint bent.
 */
(function () {
    'use strict';
    const JS = (window.JS = window.JS || {});
    const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
    const lerp = (a, b, t) => a + (b - a) * t;
    const smooth = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
    const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
    const clean = (n) => THREE.PropertyBinding.sanitizeNodeName(n);
    const R = Math.PI / 180, TAU = Math.PI * 2;

    // skeleton measurements in metres: hips 0.97 up, the hip joints 4 cm below
    // them, thigh and shin 0.42 each, the ankle 9 cm above the ground and 12 cm
    // behind the ball of the foot
    const HIP_Y = 0.93, HIP_X = 0.095, LEG = 0.8404 * 0.995, ANKLE_Y = 0.09;
    const G = 9.81;
    const BONES = ['hips', 'spine', 'chest', 'upper_chest', 'neck', 'head', 'shoulderL', 'shoulderR',
        'upper_armL', 'upper_armR', 'forearmL', 'forearmR', 'handL', 'handR',
        'thighL', 'thighR', 'shinL', 'shinR', 'footL', 'footR', 'toesL', 'toesR'];
    const newPose = () => { const o = { pos: [0, 0, 0] }; for (const b of BONES) o[b] = [0, 0, 0]; return o; };
    const mixPose = (a, b, t) => {
        for (const k of BONES) for (let i = 0; i < 3; i++) a[k][i] += (b[k][i] - a[k][i]) * t;
        for (let i = 0; i < 3; i++) a.pos[i] += (b.pos[i] - a.pos[i]) * t;
    };

    // stride and cadence against speed, from typical walking and running figures,
    // blended through the change from walking to running. The stride is kept within
    // what legs of this length can cover with the feet on the ground.
    function gait(v) {
        const t = smooth((v - 1.9) / 1.1);
        const step = lerp(0.56 + 0.08 * v, 0.62 + 0.20 * v, t) * smooth(v / 0.5);
        return { t, stride: 2 * step, cycle: 2 * step / Math.max(v, 0.05), stance: lerp(0.63 - 0.02 * v, 0.37 - 0.024 * v, t) };
    }

    // One ankle through its own cycle (0 = heel strike). It stays on the ground
    // until p = stance: flat while the body passes over it, then pivoting on the
    // ball of the foot; then it swings forward to the next strike.
    // pitch is the foot's angle to the ground, positive = toes down.
    function legTrack(p, g) {
        const t = g.t, st = g.stance, toeMax = lerp(60, 66, t) * R;
        const gain = 0.12 * (1 - Math.cos(toeMax)) + ANKLE_Y * Math.sin(toeMax);  // how far the ankle rolls forward over the toes
        const travel = Math.max(0, st * g.stride - gain), ahead = travel * lerp(0.36, 0.375, t);
        const lift = st * lerp(0.70, 0.55, t), land = lerp(-12, -18, t) * R, k = land / (-12 * R);
        p = ((p % 1) + 1) % 1;
        const pivot = (th, zH) => ({ y: ANKLE_Y * Math.cos(th) + 0.12 * Math.sin(th), z: zH + 0.12 - 0.12 * Math.cos(th) + ANKLE_Y * Math.sin(th) });
        if (p < st) {
            const zH = ahead - g.stride * lift;
            if (p >= lift) {                                              // heel off, foot pivoting on the ball: quickly at first
                const th = toeMax * Math.pow((p - lift) / (st - lift), 0.85);
                return Object.assign(pivot(th, zH), { pitch: th, toe: -th * 0.55 });
            }
            const u = smooth(p / (st * lerp(0.12, 0.4, t)));                 // the sole lowers onto the ground after the strike
            return { y: ANKLE_Y - 0.012 * k * (1 - u), z: ahead - g.stride * p, pitch: land * (1 - u), toe: 0 };
        }
        const u = (p - st) / (1 - st), start = pivot(toeMax, ahead - g.stride * lift);
        const mid = smooth(u / lerp(0.35, 0.5, t)), late = smooth((u - lerp(0.35, 0.5, t)) / (1 - lerp(0.35, 0.5, t)));
        const level = lerp(-6, -2, t) * R;
        return {
            y: lerp(start.y, ANKLE_Y - 0.012 * k, u) + Math.sin(Math.PI * Math.pow(u, lerp(1.0, 0.62, t))) * lerp(0.035, 0.26, t),
            z: lerp(start.z, ahead, smooth(Math.pow(u, 0.85))),
            pitch: lerp(toeMax, level, mid) + (land - level) * late, toe: 12 * R
        };
    }

    const _e = new THREE.Euler(), _q = new THREE.Quaternion(), _v = new THREE.Vector3();

    class Player {
        constructor() {
            this.group = new THREE.Group();
            this.pos = new THREE.Vector3();
            this.heading = 0;          // 0 faces -Z, the same convention as the aircraft
            this.speed = 0;
            this.turnRate = 0;
            this.phase = 0;            // gait cycle, 0..1 (0 = left heel strike)
            this.time = 0;
            this.pelvisY = 0;
            this.WALK = 1.5;
            this.RUN = 4.6;
            // the jump
            this.vy = 0;               // upwards speed, m/s
            this.onGround = true;
            this.queued = 0;           // a press of Space is remembered briefly
            this.crouch = -1;          // seconds of dip left before the push-off; -1 when not jumping
            this.crouch0 = 0.1;
            this.peak = 0.5;           // how high this jump goes
            this.jumpRun = 0;          // 0 a standing jump .. 1 at full running speed
            this.dip = 0; this.dipT = 0;   // a landing, or the settle of coming to a stop
            this.auto = null;          // { heading, speed }: scripted walking, e.g. up to an aircraft door
            this.lookTarget = null;    // world-space point to glance at
            this.opacity = 1;
            this.opacityTarget = 1;
            this.bones = null;
            this.mats = [];
            this.state = {
                curl: 0.15, blink: 0, nextBlink: 1.4, yaw: 0, pitch: 0, wantYaw: 0, wantPitch: 0, nextLook: 2.2, lean: 0,
                space: false, acc: 0,
                shift: 0, shiftTarget: 1, shiftTimer: 7,          // weight over the right leg (-1) .. the left (+1)
                gesture: null, gestureTimer: 5
            };
            this.a = newPose();
            this.b = newPose();
            this.c = newPose();
            this.ready = this.load();
        }

        load() {
            return new Promise((resolve) => {
                if (!window.EMBEDDED_CHARACTER || !window.GLTFLoader) { console.error('Character model missing'); resolve(false); return; }
                new window.GLTFLoader().load(window.EMBEDDED_CHARACTER, (gltf) => {
                    const model = gltf.scene, bones = (this.bones = {});
                    model.rotation.y = Math.PI;                               // the model faces +Z; the game's forward is -Z
                    JS.mergeSkinned(model);                                    // fewer pieces to draw
                    model.traverse((o) => {
                        if (o.isBone) bones[clean(o.name)] = o;
                        if (o.isMesh) {
                            o.castShadow = o.geometry.attributes.position.count > 2500;   // not from eyes, teeth and nails
                            o.receiveShadow = true;
                            o.geometry.computeBoundingSphere();              // limbs swing well outside the rest pose
                            o.geometry.boundingSphere.radius = o.geometry.boundingSphere.radius * 1.6 + 0.6;
                            for (const m of Array.isArray(o.material) ? o.material : [o.material]) { m.envMapIntensity = 0.6; this.mats.push(m); }
                        }
                    });
                    this.restHips = bones.hips.position.clone();
                    this.group.add(model);
                    this.model = model;
                    resolve(true);
                }, undefined, (e) => { console.error('Could not load the character', e); resolve(false); });
            });
        }

        place(x, z, heading) {
            this.pos.set(x, 0, z);
            this.heading = heading || 0;
            this.speed = 0;
            this.turnRate = 0;
            this.vy = 0;
            this.onGround = true;
            this.crouch = -1;
        }

        setVisible(on) { this.opacityTarget = on ? 1 : 0; }

        // advance the fade when the rest of the character is not being updated (aboard an aircraft)
        tick(dt) { this.fade(dt); }

        fade(dt) {
            if (this.opacity === this.opacityTarget) return;
            this.opacity += (this.opacityTarget - this.opacity) * Math.min(1, dt * 10);
            if (Math.abs(this.opacity - this.opacityTarget) < 0.004) this.opacity = this.opacityTarget;
            const part = this.opacity < 0.999;
            for (const m of this.mats) { m.transparent = part; m.opacity = this.opacity; m.depthWrite = this.opacity > 0.6; }
            this.group.visible = this.opacity > 0.01;
        }

        // Hips, knee and ankle for one leg so the ankle lands on its target. Only
        // the side view is solved: knees point forward, as real knees do.
        // Ankle heights are measured from the character's root, which stands at
        // the soles when on the ground and rises with a jump.
        solveLeg(pose, side, ankle, pitch, pelvis, toe, yaw) {
            _e.set(pelvis[3], pelvis[4], pelvis[5]);
            _v.set(side * HIP_X, -0.04, 0).applyQuaternion(_q.setFromEuler(_e));   // hip joint, as moved by the pelvis
            // the joint rests 4 cm below the pelvis: only its change from that counts
            const dz = ankle[2] - (pelvis[2] + _v.z), dy = ankle[1] - (HIP_Y + pelvis[1] + (_v.y + 0.04));
            const D = Math.min(Math.hypot(dz, dy), LEG);
            const knee = D > 1e-4 ? Math.PI - Math.acos(clamp((2 * 0.4202 * 0.4202 - D * D) / (2 * 0.4202 * 0.4202), -1, 1)) : 0;   // never an undefined angle: that would make the limb vanish
            const thigh = Math.atan2(dz, -dy) + Math.asin(clamp(0.4202 * Math.sin(knee) / Math.max(D, 1e-4), -1, 1));
            const s = side > 0 ? 'L' : 'R';
            pose['thigh' + s] = [-thigh, 0, 0];                                   // knee forward is a negative bend here
            pose['shin' + s] = [knee, 0, 0];
            pose['foot' + s] = [pitch - (pelvis[3] - thigh + knee), yaw, 0];      // foot level with the ground whatever the leg does
            pose['toes' + s] = [toe, 0, 0];
        }

        // how high the feet stand at this spot: flat ground, or the top of something low enough to get onto
        groundHeight(colliders) {
            let g = 0;
            for (const c of colliders) {
                if (c.top === undefined || c.top > 1.9 || c.open || c.top > this.pos.y + 0.05) continue;
                const inside = c.r !== undefined ? Math.hypot(this.pos.x - c.x, this.pos.z - c.z) < c.r - 0.12
                    : this.pos.x > c.minX + 0.1 && this.pos.x < c.maxX - 0.1 && this.pos.z > c.minZ + 0.1 && this.pos.z < c.maxZ - 0.1;
                if (inside) g = Math.max(g, c.top);
            }
            return g;
        }

        // standing. The weight sits over one leg (st.shift: +1 left, -1 right): that
        // leg is straight with its hip higher, the other is relaxed, a little ahead.
        // Breathing, a sigh now and then, small gestures.
        idlePose(pose) {
            const T = this.time, st = this.state, sh = st.shift;
            const since = (T + 3) % 19;
            const sigh = Math.exp(-Math.pow(since - 1.3, 2) / 0.6) * 0.9;
            const br = clamp(Math.sin(TAU * T / 3.9) * 0.7 + Math.sin(TAU * T / 1.95) * 0.3 + sigh, -1.2, 1.7);
            const sway = Math.sin(TAU * T / 0.9) * 0.4 + Math.sin(TAU * T / 1.7 + 1) * 0.6;   // the body is never quite still
            const free = (1 - sh) * 0.5;                                       // how free the left leg is
            const pelvis = [0.045 * sh + 0.004 * sway, -0.006 + 0.0015 * br, 0.003 * sway, -0.004, 2.5 * R * sh, 3.2 * R * sh];
            this.solveLeg(pose, 1, [0.125 + 0.01 * sh, ANKLE_Y, 0.012 + 0.05 * free], 0, pelvis, 0, (6 + 5 * free) * R);
            this.solveLeg(pose, -1, [0.125 - 0.01 * sh, ANKLE_Y, 0.012 + 0.05 * (1 - free)], 0, pelvis, 0, -(6 + 5 * (1 - free)) * R);
            pose.pos[0] = pelvis[0]; pose.pos[1] = pelvis[1]; pose.pos[2] = pelvis[2];
            pose.hips = [pelvis[3], pelvis[4], pelvis[5]];
            pose.spine = [1.2 * R, -0.6 * R * sh, -0.6 * R * sh];             // the shoulders tilt a little against the hips
            pose.chest = [-0.6 * R * br, -2.2 * R * sh, -0.5 * R * sh];
            pose.upper_chest = [-0.8 * R * br, -0.6 * R * sh, -0.3 * R * sh];
            pose.neck = [1.5 * R, 1.6 * R * sh, 0.3 * R * sh];
            pose.head = [-0.5 * R, 1.2 * R * sh, -0.8 * R * sh];              // every bone is set afresh each frame
            const hang = 1.5 * R + 0.5 * R * br;
            pose.upper_armL = [hang - 1.5 * R * free, 0, -31.5 * R - 2.5 * R * sh];   // arms hang at ease from their outward rest pose
            pose.upper_armR = [hang - 1.5 * R * (1 - free), 0, 31.5 * R + 2.5 * R * sh];
            pose.forearmL = [-7 * R - br * R - 3 * R * free, 0, -2 * R];
            pose.forearmR = [-7 * R - br * R - 3 * R * (1 - free), 0, 2 * R];
            pose.handL = [-3 * R, 0, -2 * R];
            pose.handR = [-3 * R, 0, 2 * R];
            pose.shoulderL = [0, 0, 0.5 * R * br]; pose.shoulderR = [0, 0, -0.5 * R * br];

            // gestures: a pose held for a few seconds, eased in and out
            const ge = st.gesture ? st.gesture.w : 0;
            if (ge > 0) {
                const name = st.gesture.name, mix = (bone, i, value) => { pose[bone][i] = lerp(pose[bone][i], value, ge); };
                if (name === 'watch') {                                           // raise the left wrist and look at it
                    mix('upper_armL', 0, -0.64); mix('upper_armL', 2, -0.5);
                    mix('forearmL', 0, -1.72); mix('forearmL', 1, 0.55);
                    mix('neck', 0, 0.2); mix('head', 0, 0.2); mix('neck', 1, 0.14); mix('head', 1, 0.2);
                } else if (name === 'clasp') {                                    // hands together in front
                    for (const s of [-1, 1]) {
                        mix('upper_arm' + (s > 0 ? 'L' : 'R'), 0, -0.3); mix('upper_arm' + (s > 0 ? 'L' : 'R'), 2, -0.6 * s);
                        mix('forearm' + (s > 0 ? 'L' : 'R'), 0, -1.15); mix('forearm' + (s > 0 ? 'L' : 'R'), 1, 0.45 * s);
                    }
                    mix('head', 0, 0.08);
                } else if (name === 'chest') {                                   // a breath that opens the chest
                    mix('upper_armL', 0, 0.24); mix('upper_armR', 0, 0.24); mix('upper_armL', 2, -0.46); mix('upper_armR', 2, 0.46);
                    mix('chest', 0, -0.05); mix('upper_chest', 0, -0.05); mix('head', 0, -0.06);
                } else if (name === 'look') {                                    // a glance round, the shoulders following a little
                    mix('chest', 1, st.gesture.sign * 0.14); mix('upper_chest', 1, st.gesture.sign * 0.14);
                }
            }
        }

        // walking and running at phase p (0 = left heel strike), speed v
        gaitPose(pose, p, v, g) {
            const t = g.t, s = Math.sin, c = Math.cos, amp = smooth(v / 0.6), counter = c(TAU * p);
            const L = legTrack(p, g), Rr = legTrack(p + 0.5, g);
            // The pelvis bobs: walking, lowest at double support and a little lower
            // again than standing over the stance foot (a straight leg sets the limit);
            // running, lowest in mid-stance and highest in the air. A planted foot can
            // never be more than a leg's length from the hip, which is what keeps
            // the feet on the ground.
            let y = lerp(-0.012 - 0.04 * (0.5 + 0.5 * c(2 * TAU * p)), -0.015 - 0.065 * c(2 * TAU * (p - 0.14)), t) * amp - 0.004 * (1 - amp);
            let planted = false;
            for (const [tr, ph] of [[L, p], [Rr, p + 0.5]]) {
                if (((ph % 1) + 1) % 1 < g.stance) {
                    planted = true;
                    y = Math.min(y, tr.y + Math.sqrt(Math.max(0, LEG * LEG - tr.z * tr.z)) - HIP_Y);
                }
            }
            if (planted) y = Math.min(y, -0.006);
            this.pelvisY += (y - this.pelvisY) * Math.min(1, (this.dt || 0.016) * 30);
            const yaw = lerp(5, 8, t) * R * amp, roll = lerp(3.5, 4.5, t) * R * amp, sway = lerp(0.02, 0.012, t) * amp;
            const lean = lerp(4, 11, t) * R * amp;
            const pelvis = [sway * s(TAU * (p - 0.05)), this.pelvisY, 0, -lean * 0.12, -yaw * counter, -roll * s(TAU * p)];
            // walking, the feet fall nearer the body's centre line; running, under the hips
            const lat = lerp(0.075, 0.098, t);
            this.solveLeg(pose, 1, [lat, L.y, L.z], L.pitch, pelvis, L.toe, 4 * R);
            this.solveLeg(pose, -1, [lat, Rr.y, Rr.z], Rr.pitch, pelvis, Rr.toe, -4 * R);
            pose.pos[0] = pelvis[0]; pose.pos[1] = pelvis[1]; pose.pos[2] = pelvis[2];
            pose.hips = [pelvis[3], pelvis[4], pelvis[5]];
            const twist = lerp(7, 10, t) * R * amp;                              // shoulders turn against the hips
            pose.spine = [lean * 0.3, twist * 0.3 * counter, roll * 0.3 * s(TAU * p)];
            pose.chest = [lean * 0.35, twist * 0.4 * counter, roll * 0.3 * s(TAU * p)];
            pose.upper_chest = [lean * 0.35, twist * 0.3 * counter, -roll * 0.2 * s(TAU * p)];   // the shoulder line rolls the other way
            const steady = (twist - yaw * amp) * counter;                        // head and eyes stay pointed ahead
            pose.neck = [-lean * 0.25, -steady * 0.4, 0];
            pose.head = [-lean * 0.35 + lerp(0, 1.5, t) * R * amp * s(2 * TAU * p), -steady * 0.6, 0];
            // arms: each swings against its own leg, carried a little forward when running
            const swing = lerp(22, 47, t) * R * amp, carry = lerp(0, 10, t) * R * amp, adduct = lerp(31.5, 34, t) * R;
            const bend = lerp(12, 18, t) * R * amp, tuck = lerp(2, 12, t) * R;
            const fwdL = swing * counter - carry, fwdR = -swing * counter - carry; // + swings the arm back
            pose.upper_armL = [fwdL, 0, -adduct];
            pose.upper_armR = [fwdR, 0, adduct];
            pose.forearmL = [-(6 * R + lerp(14, 74, t) * R * amp - bend * counter), 0, -tuck];
            pose.forearmR = [-(6 * R + lerp(14, 74, t) * R * amp + bend * counter), 0, tuck];
            pose.handL = [-4 * R, 0, -2 * R];
            pose.handR = [-4 * R, 0, 2 * R];
            // the shoulders follow their arms a little: forward with the forward swing
            pose.shoulderL = [0, clamp(fwdL / swing, -1, 1) * 5 * R * amp, 0];
            pose.shoulderR = [0, -clamp(fwdR / swing, -1, 1) * 5 * R * amp, 0];
        }

        // in the air: a standing jump keeps the legs long, with only a slight bend; a
        // running jump reaches forward with the leading (left) leg and kicks the
        // trailing heel up behind. u is the height through the jump (0 at take-off
        // and landing, 1 at the top).
        airPose(pose, u, rising) {
            const jr = this.jumpRun, tuck = Math.pow(u, 0.7), k = rising ? 0 : 1 - u;   // k grows on the way down
            const pelvis = [0, 0.004, 0, 0, 0, 0];
            this.solveLeg(pose, 1, [HIP_X + 0.02, ANKLE_Y + tuck * lerp(0.05, 0.16, jr) + 0.02 * k, 0.03 + 0.42 * jr * (0.45 + 0.55 * k)], (rising ? 22 : -12) * R, pelvis, 8 * R, 6 * R);
            this.solveLeg(pose, -1, [HIP_X + 0.02, ANKLE_Y + tuck * lerp(0.05, 0.5, jr), -0.03 - 0.2 * jr * (0.4 + 0.6 * k)], (rising ? 22 : 30 * jr + 8) * R, pelvis, 8 * R, -6 * R);
            pose.pos[0] = 0; pose.pos[1] = 0.004; pose.pos[2] = 0;
            pose.hips = [0, 0, 0];
            const lean = (6 + 7 * jr) * R;
            pose.spine = [lean * 0.3, 0, 0]; pose.chest = [lean * 0.35, 0, 0]; pose.upper_chest = [lean * 0.35, 0, 0];
            pose.neck = [-lean * 0.2, 0, 0]; pose.head = [(4 + 6 * k) * R - lean * 0.2, 0, 0];
            // a standing jump swings both arms up and forward, then lowers them to reach for
            // the ground; a running jump carries the arm stride through it
            const standX = rising ? lerp(-1.8, -1.3, u) : lerp(-1.3, -0.7, k), standBend = 0.45 + 0.35 * k;
            pose.upper_armL = [lerp(standX, 0.55, jr), 0, -31.5 * R - 2 * R * jr];
            pose.upper_armR = [lerp(standX, -1.0 + 0.3 * k, jr), 0, 31.5 * R + 2 * R * jr];
            pose.forearmL = [-lerp(standBend, 1.2, jr), 0, -2 * R];
            pose.forearmR = [-lerp(standBend, 1.6, jr), 0, 2 * R];
            pose.handL = [-4 * R, 0, -2 * R];
            pose.handR = [-4 * R, 0, 2 * R];
        }

        // fingers, eyelids, brows, jaw and eyes: a relaxed hand that closes into a
        // loose fist when running, a blink every few seconds, the gaze following
        // the head with the small quick movements real eyes make
        faceAndHands(dt, g, w) {
            const b = this.bones, st = this.state, out = [];
            // a hand at ease is half-curled; running closes it into a loose fist
            st.curl += (lerp(0.15, 0.85, g.t * w) - st.curl) * Math.min(1, dt * 5);
            for (const side of ['L', 'R']) {
                const sgn = side === 'L' ? -1 : 1, c = st.curl;
                [['index', 0.85], ['middle', 1.05], ['ring', 1.0], ['pinky', 0.9]].forEach(([f, k]) => {
                    out.push([f + '_1' + side, (16 + 55 * c) * k], [f + '_2' + side, (20 + 62 * c) * k], [f + '_3' + side, (11 + 45 * c) * k]);
                });
                out.push(['thumb_1' + side, 7 + 25 * c], ['thumb_2' + side, 9 + 30 * c], ['thumb_3' + side, 7 + 22 * c]);
                for (const [name, deg] of out) { const o = b[name]; if (o) o.rotation.set(0, 0, sgn * deg * R); }
                out.length = 0;
            }
            st.nextBlink -= dt;
            if (st.nextBlink <= 0) { st.blink = 1; st.nextBlink = 2 + Math.random() * 4.5; }
            const shut = st.blink > 0 ? Math.sin((1 - st.blink) * Math.PI) : 0;
            st.blink = Math.max(0, st.blink - dt / 0.24);
            // saccades: the eyes flick to a new point every second or so, and settle quickly
            st.nextSacc = (st.nextSacc === undefined ? 0.3 : st.nextSacc) - dt;
            if (st.nextSacc <= 0) { st.saccYaw = (Math.random() * 2 - 1) * 0.05; st.saccPitch = (Math.random() * 2 - 1) * 0.03; st.nextSacc = 0.35 + Math.random() * 1.1; }
            st.eyeYaw = (st.eyeYaw || 0) + (st.saccYaw - (st.eyeYaw || 0)) * Math.min(1, dt * 22);
            st.eyePitch = (st.eyePitch || 0) + ((st.saccPitch || 0) - (st.eyePitch || 0)) * Math.min(1, dt * 22);
            for (const side of ['L', 'R']) {
                if (b['eyelid_upper' + side]) b['eyelid_upper' + side].rotation.set(shut * 38 * R + clamp(st.pitch * 0.35, -0.08, 0.14), 0, 0);
                if (b['eyelid_lower' + side]) b['eyelid_lower' + side].rotation.set(-shut * 12 * R, 0, 0);
                if (b['brow' + side]) b['brow' + side].rotation.set(0, 0, -1.5 * R + 2.5 * R * g.t * w + shut * 2 * R);
                if (b['eye' + side]) b['eye' + side].rotation.set(-st.pitch * 0.3 - st.eyePitch, st.yaw * 0.25 + st.eyeYaw, 0);
            }
            if (b.jaw) b.jaw.rotation.set((0.5 + 2.5 * g.t * w) * R, 0, 0);
        }

        // move: { forward, strafe } in -1..1 relative to the camera; run: hold Shift.
        // jump: Space held. auto: { heading, speed } scripted walking.
        // colliders: boxes and circles; ones lower than the feet can be stood on or jumped over.
        update(dt, move, run, camYaw, colliders, auto, jump) {
            dt = Math.min(dt, 0.05);
            this.dt = dt;
            this.time += dt;
            this.fade(dt);
            const st = this.state;
            auto = auto || this.auto;
            const len = Math.hypot(move.forward, move.strafe);
            let target = 0, wish = this.heading;
            if (auto) { wish = auto.heading; target = auto.speed; }
            else if (len > 0.05) {
                wish = camYaw - Math.atan2(move.strafe, move.forward);
                target = (run ? this.RUN : this.WALK) * Math.min(1, len);
            }
            // in the air speed can only be changed a little
            const airK = this.onGround ? 1 : 0.35;
            const accel = (target > this.speed ? (run ? 6 : 4.5) : 6.5) * airK;
            const speedBefore = this.speed;
            this.speed += clamp(target - this.speed, -accel * dt, accel * dt);
            if (speedBefore > 1 && this.speed < 0.4 && this.dipT <= 0) { this.dip = 0.035; this.dipT = 0.34; }   // the settle of coming to a stop
            const before = this.heading;
            if (this.speed > 0.01) {
                const rate = (run && !auto ? 9 : 7) * airK * dt;
                this.heading += clamp(wrap(wish - this.heading) * Math.min(1, dt * 12), -rate, rate);
                this.pos.x += -Math.sin(this.heading) * this.speed * dt;
                this.pos.z += -Math.cos(this.heading) * this.speed * dt;
            }
            const turned = wrap(this.heading - before) / Math.max(dt, 1e-4);
            this.turnRate += (turned - this.turnRate) * Math.min(1, dt * 8);
            st.acc += ((this.speed - speedBefore) / Math.max(dt, 1e-4) - st.acc) * Math.min(1, dt * 5);

            // ---- up and down: a jump with Space. The ground is flat, and the top of
            // anything low enough counts as ground, so it can be stood on or cleared.
            const ground = this.groundHeight(colliders);
            if (jump && !st.space) this.queued = 0.18;        // a press is remembered briefly, so one just before landing still counts
            st.space = jump;
            this.queued = Math.max(0, this.queued - dt);
            if (this.onGround) {
                if (this.pos.y > ground + 0.02) { this.onGround = false; this.vy = 0; }       // walked off an edge
                else this.pos.y = ground;
            }
            if (this.onGround && this.queued > 0 && this.crouch < 0) {
                this.jumpRun = clamp((this.speed - 0.6) / (this.RUN - 0.6), 0, 1);
                this.crouch0 = lerp(0.1, 0.05, this.jumpRun);                             // a dip before the push-off, shorter at a run
                this.crouch = this.crouch0;
                this.peak = lerp(0.5, 0.72, this.jumpRun);
                this.queued = 0;
            }
            if (this.onGround && this.crouch >= 0) {
                this.crouch -= dt;
                if (this.crouch < 0) {                                                    // push off
                    this.onGround = false;
                    this.vy = Math.sqrt(2 * G * this.peak);
                }
            }
            if (!this.onGround) {
                this.vy -= G * dt;
                this.pos.y += this.vy * dt;
                if (this.pos.y <= ground && this.vy <= 0) {                               // touchdown
                    this.pos.y = ground;
                    this.onGround = true;
                    this.vy = 0;
                    this.dip = 0.24 * (0.4 + 0.6 * clamp(this.peak / 0.72, 0.35, 1));
                    this.dipT = 0.42;
                }
            }
            this.dipT = Math.max(0, this.dipT - dt);

            // slide along circles (aircraft) and boxes (buildings); anything the feet
            // are already above does not block
            const Rr = 0.32;
            for (let pass = 0; pass < 2; pass++) {
                for (const c of colliders) {
                    if (c.open || (c.top !== undefined && c.top <= this.pos.y + 0.06)) continue;
                    if (c.r !== undefined) {
                        const dx = this.pos.x - c.x, dz = this.pos.z - c.z, d = Math.hypot(dx, dz), min = c.r + Rr;
                        if (d < min && d > 1e-4) { this.pos.x = c.x + dx / d * min; this.pos.z = c.z + dz / d * min; }
                    } else {
                        const px = clamp(this.pos.x, c.minX, c.maxX), pz = clamp(this.pos.z, c.minZ, c.maxZ);
                        const dx = this.pos.x - px, dz = this.pos.z - pz, d = Math.hypot(dx, dz);
                        if (d < Rr) {
                            if (d > 1e-4) { this.pos.x = px + dx / d * Rr; this.pos.z = pz + dz / d * Rr; }
                            else { // inside the box: step out through the nearest face
                                const l = this.pos.x - c.minX, r = c.maxX - this.pos.x, n = this.pos.z - c.minZ, f = c.maxZ - this.pos.z, m = Math.min(l, r, n, f);
                                if (m === l) this.pos.x = c.minX - Rr; else if (m === r) this.pos.x = c.maxX + Rr;
                                else if (m === n) this.pos.z = c.minZ - Rr; else this.pos.z = c.maxZ + Rr;
                            }
                        }
                    }
                }
            }
            this.group.position.copy(this.pos);
            this.group.rotation.y = this.heading;
            if (!this.bones) return;

            // ---- the pose ----
            // gait: a turn on the spot shuffles the feet too
            const vEff = Math.max(this.speed, Math.abs(this.turnRate) * 0.3), g = gait(vEff);
            if (vEff > 0.08) this.phase = (this.phase + dt / g.cycle) % 1;
            const w = smooth(vEff / 0.4), A = this.a, B = this.b, C = this.c;

            // standing: the weight changes legs now and then, and a gesture turns up from time to time
            st.shiftTimer -= dt;
            if (st.shiftTimer <= 0) { st.shiftTarget = -st.shiftTarget; st.shiftTimer = 6 + Math.random() * 9; }
            st.shift += (st.shiftTarget - st.shift) * Math.min(1, dt * 0.8);
            st.gestureTimer -= dt;
            if (st.gesture) {
                const ge = st.gesture;
                ge.age += dt;
                ge.w = smooth(ge.age / 0.5) * smooth((ge.dur - ge.age) / 0.5) * (1 - smooth(w / 0.4));
                if (ge.age >= ge.dur) st.gesture = null;
            } else if (st.gestureTimer <= 0 && w < 0.2) {
                const r = Math.random();
                const name = r < 0.2 ? 'watch' : r < 0.4 ? 'clasp' : r < 0.55 ? 'chest' : r < 0.85 ? 'look' : 'shift';
                if (name === 'shift') { st.shiftTarget = -st.shiftTarget; st.shiftTimer = 8 + Math.random() * 8; st.gestureTimer = 5 + Math.random() * 6; }
                else st.gesture = { name, age: 0, dur: name === 'watch' ? 3.4 : name === 'clasp' ? 5 : name === 'chest' ? 3 : 2.6, w: 0, sign: Math.random() < 0.5 ? -1 : 1 };
                if (!st.gesture) st.gestureTimer = 6;
            } else if (st.gestureTimer <= 0) st.gestureTimer = 3;

            this.idlePose(A);
            this.gaitPose(B, this.phase, vEff, g);
            mixPose(A, B, w);

            // lean with acceleration and braking, and into a turn while moving
            const accLean = clamp(st.acc * 0.014, -0.07, 0.09);
            st.lean += (-this.turnRate * this.speed * 0.011 - st.lean) * Math.min(1, dt * 6);
            for (const b of ['spine', 'chest', 'upper_chest']) A[b][0] += accLean * 0.35;
            A.spine[2] += st.lean * 0.5; A.chest[2] += st.lean * 0.5;

            // a jump: the dip before the push-off, the flight, and a landing that gives
            const jr = this.jumpRun;
            if (!this.onGround) {
                this.airPose(C, clamp(this.pos.y / Math.max(0.01, this.peak), 0, 1), this.vy >= 0);
                mixPose(A, C, 1);
            } else if (this.crouch >= 0) {
                const a = smooth(1 - this.crouch / this.crouch0) * (1 - 0.7 * jr), fwd = 0.3 * a;
                A.pos[1] -= 0.17 * a;
                A.hips[0] -= 0.14 * a;
                A.spine[0] += fwd * 0.35; A.chest[0] += fwd * 0.4; A.upper_chest[0] += fwd * 0.3;   // sit back into it
                A.neck[0] -= fwd * 0.45; A.head[0] -= fwd * 0.35;                            // and keep looking ahead
                for (const s of ['L', 'R']) {
                    A['upper_arm' + s][0] = lerp(A['upper_arm' + s][0], 0.62, a * (1 - jr));    // arms swing back ready to throw
                    A['forearm' + s][0] = lerp(A['forearm' + s][0], -0.3, a * (1 - jr));
                }
            }
            if (this.dipT > 0) {
                const lt = this.dipT, drop = (lt > 0.3 ? smooth((0.42 - lt) / 0.12) : smooth(lt / 0.3)) * (this.dip / 0.24);
                A.pos[1] -= 0.24 * drop;
                const fwd = 0.34 * drop * (1 - 0.5 * jr);
                A.spine[0] += fwd * 0.35; A.chest[0] += fwd * 0.4; A.upper_chest[0] += fwd * 0.3;   // the body comes forward over the knees
                A.neck[0] -= fwd * 0.4; A.head[0] -= fwd * 0.35;
                for (const s of ['L', 'R']) {
                    A['upper_arm' + s][0] = lerp(A['upper_arm' + s][0], -0.95, drop * (1 - jr));   // arms forward and down to balance
                    A['forearm' + s][0] = lerp(A['forearm' + s][0], -0.55, drop * (1 - 0.5 * jr));
                }
            }

            // where to look: a given point (an aircraft waiting by its door), a gesture
            // that calls for it, otherwise about, with more of it while standing
            let wantYaw = st.wantYaw, wantPitch = st.wantPitch;
            if (this.lookTarget) {
                const dx = this.lookTarget.x - this.pos.x, dz = this.lookTarget.z - this.pos.z;
                wantYaw = clamp(wrap(Math.atan2(-dx, -dz) - this.heading), -1.25, 1.25);
                wantPitch = clamp(Math.atan2(this.lookTarget.y - 1.62, Math.hypot(dx, dz)), -0.5, 0.45);
            } else if (st.gesture && st.gesture.name === 'watch') {
                wantYaw = 0.3 * st.gesture.w; wantPitch = -0.36 * st.gesture.w;
            } else if (st.gesture && st.gesture.name === 'look') {
                wantYaw = 0.95 * st.gesture.sign * st.gesture.w; wantPitch = 0;
            } else {
                st.nextLook -= dt;
                // standing he looks around; once moving he looks where he is going, with a glance now and then
                if (st.nextLook <= 0) { st.wantYaw = (Math.random() * 2 - 1) * lerp(0.55, 0.14, w); st.wantPitch = (Math.random() * 2 - 1) * lerp(0.16, 0.05, w); st.nextLook = 2.5 + Math.random() * 4; }
            }
            st.yaw += (wantYaw - st.yaw) * Math.min(1, dt * 5);
            st.pitch += (wantPitch - st.pitch) * Math.min(1, dt * 5);
            // the head leads into a turn, before the body has come round
            const lead = clamp(this.turnRate * 0.045, -0.3, 0.3);
            A.neck[1] += st.yaw * 0.35 + lead * 0.35; A.head[1] += st.yaw * 0.65 + lead * 0.65;   // a turn to the left is positive, like the aircraft
            A.neck[0] -= st.pitch * 0.3; A.head[0] -= st.pitch * 0.7;                           // looking up tips the head back

            const b = this.bones;
            b.hips.position.set(this.restHips.x + A.pos[0], this.restHips.y + A.pos[1], this.restHips.z + A.pos[2]);
            for (const k of BONES) {
                const o = b[k], e = A[k];
                if (o) o.rotation.set(e[0] || 0, e[1] || 0, e[2] || 0);       // (x || 0 also turns an undefined angle into none)
            }
            this.faceAndHands(dt, g, w);
        }
    }

    JS.Player = Player;
})();

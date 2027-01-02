/* aircraft.js — the four flyable aircraft: loading, rigs and animation.
 *
 * Every plane is a skinned GLB whose joints are driven by its own animation
 * clips. For each joint the rig reads its hinge axis and full travel from the
 * clip that demonstrates it, then sets the angle from the pilot's input.
 * Clips that move several parts together (gear with its doors, Fowler flaps,
 * spoilers, doors) are played by scrubbing their time.
 */
(function () {
    'use strict';
    const JS = (window.JS = window.JS || {});
    const clean = (n) => THREE.PropertyBinding.sanitizeNodeName(n);
    const clamp = THREE.MathUtils.clamp;
    const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion();

    // Hangar order. src: global holding the model as a data URI. yaw turns the
    // model's nose to -Z; length is its real nose-to-tail length in metres.
    const DEFS = [
        { id: 'hornet', name: 'F/A-18 Hornet', model: 'hornet', src: 'EMBEDDED_JET', yaw: Math.PI / 2, length: 17.1, aft: 'x', side: -1, door: 'gear.N' },
        { id: 'flanker', name: 'Su-34 Fullback', model: 'flanker', src: 'EMBEDDED_SU34', yaw: Math.PI, length: 23.9, aft: 'z', side: -1, door: 'NoseGear' },
        { id: 'turboprop', name: 'ATR 72 Turboprop', model: 'turboprop', src: 'EMBEDDED_TURBOPROP', yaw: Math.PI, length: 27.0, aft: 'z', side: 1, door: 'Door_FrontRight' },
        { id: 'airliner', name: 'A320 Airliner', model: 'airliner', src: 'EMBEDDED_AIRLINER', yaw: Math.PI, length: 37.6, aft: 'z', side: -1, door: 'Door_FrontLeft' }
    ];

    // [joint, clip, coefficients]: angle = clip travel x (roll x rollIn + ...).
    // Directions were measured on the skinned geometry of each model. In the
    // clips used here a positive angle is: trailing edge UP for ailerons, the
    // pull direction for elevators, canards and tailplanes, LEFT for rudders
    // and nose-wheel steering, DOWN for flaps, and OPEN for nozzle petals.
    const pad = (i) => String(i).padStart(2, '0');
    const RIGS = {
        hornet: {
            states: { gear: 'gear_retract', canopy: 'canopy_open_close' },
            hinges: [
                ['aileron.L', 'flight_controls', { roll: -1 }], ['aileron.R', 'flight_controls', { roll: -1 }],
                ['tailplane.L', 'flight_controls', { pitch: 1 }], ['tailplane.R', 'flight_controls', { pitch: 1 }],
                ['rudder.L', 'flight_controls', { yaw: 1 }], ['rudder.R', 'flight_controls', { yaw: 1 }],
                ['flap.L', 'flight_controls', { flap: 1 }], ['flap.R', 'flight_controls', { flap: 1 }],
                ['lef.L', 'flight_controls', { flap: 1 }], ['lef.R', 'flight_controls', { flap: 1 }],
                ['airbrake.L', 'air_brakes', { brake: 1 }], ['airbrake.R', 'air_brakes', { brake: 1 }],
                ['pedal.L', 'flight_controls', { yaw: 1 }], ['pedal.R', 'flight_controls', { yaw: 1 }],
                ['steer', 'wheels_and_steering', { steer: 1 }]
            ],
            nozzleClip: 'engine',
            nozzles: [[16, (i) => 'petal.' + pad(i)]],
            spin: [['fan', 'engine', 'throttle'], ['wheel.N', 'wheels_and_steering', 0.3],
                ['wheel.L', 'wheels_and_steering', 0.42], ['wheel.R', 'wheels_and_steering', 0.42]],
            stick: true, oleo: ['strut.N', 'strut.L', 'strut.R'], afterburner: true
        },
        flanker: {
            states: { gear: 'GearRetract', ladder: 'CrewLadder' },
            hinges: [
                ['Aileron_L', 'FlightControls', { roll: -1 }], ['Aileron_R', 'FlightControls', { roll: 1 }],   // both rise on +, so they take opposite signs
                ['Canard_L', 'FlightControls', { pitch: 1 }], ['Canard_R', 'FlightControls', { pitch: 1 }],
                ['Tailplane_L', 'FlightControls', { pitch: 1 }], ['Tailplane_R', 'FlightControls', { pitch: 1 }],
                ['Rudder_L', 'FlightControls', { yaw: 1 }], ['Rudder_R', 'FlightControls', { yaw: 1 }],
                ['Flaperon_L', 'HighLift', { flap: 1, roll: 0.5 }], ['Flaperon_R', 'HighLift', { flap: 1, roll: -0.5 }],
                ['LeadingEdgeFlap_L', 'HighLift', { flap: -1 }], ['LeadingEdgeFlap_R', 'HighLift', { flap: -1 }],
                ['AirBrake', 'AirBrake', { brake: 1 }],
                ['NoseSteer', 'FlightControls', { steer: 1 }]
            ],
            nozzleClip: 'Nozzles',
            nozzles: [[14, (i) => 'Nozzle_L_' + (i + 1)], [14, (i) => 'Nozzle_R_' + (i + 1)]],
            spin: [['WheelFront_L', 'Wheels', 0.5], ['WheelRear_L', 'Wheels', 0.5],
                ['WheelFront_R', 'Wheels', 0.5], ['WheelRear_R', 'Wheels', 0.5], ['NoseWheels', 'Wheels', 0.42]],
            afterburner: true
        },
        turboprop: {
            states: { gear: 'GearRetract', flaps: 'Flaps', spoilers: 'Spoilers', doors: 'DoorsOpen', feather: 'PropFeather' },
            hinges: [
                ['Aileron_L', 'FlightControls', { roll: -1 }], ['Aileron_R', 'FlightControls', { roll: 1 }],
                ['Elevator_L', 'FlightControls', { pitch: 1 }], ['Elevator_R', 'FlightControls', { pitch: 1 }],
                ['Rudder', 'FlightControls', { yaw: 1 }], ['NoseSteer', 'FlightControls', { steer: 1 }]
            ],
            spin: [['Prop_L', 'PropsAndWheels', 'throttle'], ['Prop_R', 'PropsAndWheels', 'throttle'],
                ['MainWheels_L', 'PropsAndWheels', 0.55], ['MainWheels_R', 'PropsAndWheels', 0.55],
                ['NoseWheels', 'PropsAndWheels', 0.4]],
            prop: true
        },
        airliner: {
            states: { gear: 'GearRetract', flaps: 'FlapsAndSlats', spoilers: 'Spoilers', doors: 'DoorsOpen' },
            hinges: [
                ['Aileron_L', 'FlightControls', { roll: -1 }], ['Aileron_R', 'FlightControls', { roll: 1 }],
                ['Elevator_L', 'FlightControls', { pitch: 1 }], ['Elevator_R', 'FlightControls', { pitch: 1 }],
                ['Rudder', 'FlightControls', { yaw: 1 }], ['NoseSteer', 'FlightControls', { steer: 1 }]
            ],
            spin: [['Fan_L', 'EnginesAndWheels', 'throttle'], ['Fan_R', 'EnginesAndWheels', 'throttle'],
                ['MainWheels_L', 'EnginesAndWheels', 0.6], ['MainWheels_R', 'EnginesAndWheels', 0.6],
                ['NoseWheels', 'EnginesAndWheels', 0.44]]
        }
    };

    // one rotation track: hinge axis, full travel, when it first peaks, where it ends
    function analyse(track) {
        const t = track.times, v = track.values, n = t.length;
        const q0 = new THREE.Quaternion(v[0], v[1], v[2], v[3]);
        const rel = new THREE.Quaternion(), qk = new THREE.Quaternion();
        const angleAt = (i) => {
            rel.copy(q0).invert().multiply(qk.set(v[i * 4], v[i * 4 + 1], v[i * 4 + 2], v[i * 4 + 3]));
            if (rel.w < 0) rel.set(-rel.x, -rel.y, -rel.z, -rel.w);
            return 2 * Math.acos(Math.min(1, rel.w));
        };
        const axis = new THREE.Vector3(1, 0, 0);
        let max = 0, firstPeak = t[n - 1], end = 0;
        for (let i = 1; i < n; i++) {
            const a = angleAt(i);
            if (a > max + 1e-4) {
                max = a;
                axis.set(rel.x, rel.y, rel.z).normalize();
            }
            end = a;
        }
        for (let i = 1; i < n; i++) {
            if (angleAt(i) >= max - 0.0087) { firstPeak = t[i]; break; }
        }
        return { axis, max, firstPeak, end };
    }

    function buildRig(model, gltf) {
        const rig = { hinge: {}, byName: {}, mixer: new THREE.AnimationMixer(model), actions: {}, hold: {}, clips: {} };
        model.traverse((o) => { rig.byName[clean(o.name)] = o; });
        for (const anim of gltf.animations) {
            rig.clips[anim.name] = anim;
            let hold = 0, staysOut = false;
            for (const track of anim.tracks) {
                const m = track.name.match(/^(.+)\.quaternion$/);
                if (!m) continue;
                const node = rig.byName[clean(m[1])];
                if (!node || track.values.length < 8) continue;
                const a = analyse(track);
                hold = Math.max(hold, a.firstPeak);
                if (a.end > 0.01) staysOut = true;
                const h = rig.hinge[clean(m[1])] || (rig.hinge[clean(m[1])] = { node, base: node.quaternion.clone(), clips: {} });
                h.clips[anim.name] = a;
            }
            rig.hold[anim.name] = staysOut ? anim.duration : hold; // stay where the clip ends, or stop at the peak
        }
        return rig;
    }

    function setHinge(rig, joint, clip, cmd) {
        const h = rig.hinge[clean(joint)], c = h && h.clips[clip];
        if (!c || c.max < 1e-4) return;
        h.node.quaternion.copy(h.base).multiply(_q.setFromAxisAngle(c.axis, clamp(cmd, -1, 1) * c.max));
    }

    function spinHinge(rig, joint, clip, angle) {
        const h = rig.hinge[clean(joint)], c = h && h.clips[clip];
        if (!c) return;
        h.node.quaternion.copy(h.base).multiply(_q.setFromAxisAngle(c.axis, angle));
    }

    // one-shot mechanisms: 0 = stowed, 1 = fully out
    function scrub(rig, clip, t) {
        let a = rig.actions[clip];
        if (!a) {
            a = rig.actions[clip] = rig.mixer.clipAction(rig.clips[clip]);
            a.play();
            a.paused = true;
        }
        a.time = clamp(t, 0, 1) * (rig.hold[clip] || 0);
    }

    function glow(color, size) {
        const m = new THREE.Mesh(new THREE.SphereGeometry(size, 10, 8),
            new THREE.MeshBasicMaterial({ color }));
        m.userData.lampColor = new THREE.Color(color);
        return m;
    }

    // Afterburner cone on a nozzle, based at the nozzle so scaling keeps it seated
    function addFlame(model, center, radius, aftAxis) {
        const grp = new THREE.Group();
        grp.position.copy(model.worldToLocal(center.clone()));
        if (aftAxis === 'x') grp.rotation.z = Math.PI / 2;   // cone tip (local +Y) now points to -X
        else grp.rotation.x = -Math.PI / 2;                   // ... or to -Z
        const cone = (r, color, opacity) => {
            const g = new THREE.ConeGeometry(r, 1, 18, 1, true);
            g.translate(0, 0.5, 0);
            const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({
                color, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide
            }));
            grp.add(mesh);
            return mesh;
        };
        // (colours above 1.0 so the glow pass picks them up)
        const outer = cone(radius * 1.1, new THREE.Color(0xff8a3c).multiplyScalar(4), 0.55);
        const inner = cone(radius * 0.6, new THREE.Color(0xa9d7ff).multiplyScalar(6), 0.8);
        grp.visible = false;
        model.add(grp);
        return { grp, outer, inner };
    }

    class Plane {
        constructor(def, gltf) {
            this.def = def;
            this.rigDef = RIGS[def.id];
            const model = gltf.scene;
            model.rotation.y = def.yaw;
            this.merged = JS.mergeSkinned(model);                    // fewer pieces to draw
            const group = new THREE.Group();
            group.add(model);
            group.updateMatrixWorld(true);
            // scale to the real length, centre over the origin, wheels on y = 0
            const pre = new THREE.Box3().setFromObject(group).getSize(new THREE.Vector3());
            group.scale.setScalar(def.length / Math.max(0.001, pre.z));
            group.updateMatrixWorld(true);
            const box = new THREE.Box3().setFromObject(group);
            const c = box.getCenter(new THREE.Vector3()), sc = group.scale.x;
            model.position.x -= c.x / sc;
            model.position.z -= c.z / sc;
            model.position.y -= box.min.y / sc;
            group.updateMatrixWorld(true);

            const glass = [];
            model.traverse((o) => {
                if (!o.isMesh) return;
                o.castShadow = true;
                o.receiveShadow = true;
                // skinned parts swing away from their rest position when they move:
                // keep view culling, but on a bounding sphere with room to spare
                o.geometry.computeBoundingSphere();
                if (o.geometry.boundingSphere) o.geometry.boundingSphere.radius = o.geometry.boundingSphere.radius * 1.5 + 1.2;
                const mats = Array.isArray(o.material) ? o.material : [o.material];
                for (const m of mats) {
                    m.envMapIntensity = 1.0;
                    if (/glass|canopy|window/i.test(o.name)) { m.envMapIntensity = 1.6; glass.push(m); }
                    // Glass that refracts makes the renderer draw the whole scene a second
                    // time, every frame that the canopy is on screen, just to have something
                    // to bend. A canopy is thin, curved glass: see-through glass carrying
                    // the sky's reflection looks the same, and costs nothing extra.
                    if (m.transmission > 0) {
                        m.transmission = 0; m.thickness = 0; m.ior = 1.5;
                        m.transparent = true; m.depthWrite = false;
                        m.opacity = m.opacity < 0.999 ? m.opacity : 0.3;
                        m.needsUpdate = true;
                    }
                }
            });
            for (const m of glass) m.envMapIntensity = 1.6;

            this.group = group;
            // its lights blink by being switched on and off one by one, and its parts
            // move with it: the merging of static pieces must leave the lot alone
            if (JS.World) JS.World.animated.add(group);
            this.model = model;
            this.rig = buildRig(model, gltf);
            this.fm = FlightModel.create(def.model);
            this.span = box.max.x - box.min.x;
            this.radius = Math.max(this.span, def.length) * 0.5;
            this.stateT = {};
            this.spinA = {};
            this.spoiler = 0;
            this.time = 0;

            // boarding point: beside the door or nose gear, a little out from the fuselage
            const doorNode = this.rig.byName[clean(def.door)];
            const d = doorNode ? doorNode.getWorldPosition(new THREE.Vector3()) : new THREE.Vector3(0, 0, def.length * 0.3);
            const local = group.worldToLocal(d);
            const halfBody = Math.min(this.span / 2, def.length * 0.09);
            this.entry = new THREE.Vector3(def.side * (halfBody + 3.5), 0, local.z);
            // walking collision: a chain of circles along the fuselage, so the
            // player cannot walk through the body but can under the wings
            this.bodyCircles = [-0.38, -0.14, 0.14, 0.38].map((f) => ({ z: def.length * f, r: halfBody * 0.9 + 0.5 }));

            // navigation lights at the wingtips, tail and fin
            let tipL = null, tipR = null, tail = null;
            for (const key of Object.keys(this.rig.hinge)) {
                const n = this.rig.hinge[key].node;
                if (/^aileron/i.test(key)) {
                    const w = n.getWorldPosition(new THREE.Vector3());
                    if (!tipL || w.x > tipL.x) tipL = w;
                    if (!tipR || w.x < tipR.x) tipR = w;
                }
                if (/^rudder/i.test(key)) {
                    const w = n.getWorldPosition(new THREE.Vector3());
                    if (!tail || w.z > tail.z) tail = w;
                }
            }
            this.lamps = [];
            const addLamp = (color, worldPos, size, kind) => {
                if (!worldPos) return;
                const m = glow(color, size);
                m.position.copy(group.worldToLocal(worldPos.clone()));
                group.add(m);
                this.lamps.push({ mesh: m, kind, base: new THREE.Color(color) });
            };
            const tipX = this.span / 2 - 0.25;
            if (tipL) addLamp(0xff2222, new THREE.Vector3(-tipX, tipL.y, tipL.z - 0.6), 0.16, 'nav');
            if (tipR) addLamp(0x22ff44, new THREE.Vector3(tipX, tipR.y, tipR.z - 0.6), 0.16, 'nav');
            if (tail) addLamp(0xffffff, new THREE.Vector3(0, tail.y, tail.z + 0.4), 0.14, 'nav');
            if (tail) addLamp(0xff2222, new THREE.Vector3(0, tail.y + 1.2, tail.z + 0.2), 0.2, 'beacon');
            if (tipL) addLamp(0xffffff, new THREE.Vector3(-tipX, tipL.y, tipL.z - 0.6), 0.12, 'strobe');
            if (tipR) addLamp(0xffffff, new THREE.Vector3(tipX, tipR.y, tipR.z - 0.6), 0.12, 'strobe');

            // landing light on the nose gear, used only while this plane is being flown
            this.lamp = new THREE.SpotLight(0xfff3d6, 0, 340, 0.3, 0.45, 2);
            this.lamp.position.copy(this.entry).setX(0).setY(1.6);
            this.lamp.target.position.set(0, -0.6, -60);
            group.add(this.lamp, this.lamp.target);

            // afterburner flames on each nozzle, placed from the nozzle petals
            this.flames = [];
            if (this.rigDef.afterburner) {
                group.updateMatrixWorld(true);
                for (const [count, nameOf] of this.rigDef.nozzles) {
                    const pts = [];
                    for (let i = 0; i < count; i++) {
                        const n = this.rig.byName[clean(nameOf(i))];
                        if (n) pts.push(n.getWorldPosition(new THREE.Vector3()));
                    }
                    if (pts.length < 3) continue;
                    const mid = pts.reduce((a, p) => a.add(p), new THREE.Vector3()).multiplyScalar(1 / pts.length);
                    const radius = Math.max(...pts.map((p) => p.distanceTo(mid)));
                    this.flames.push(addFlame(model, mid, radius, def.aft));
                }
            }
        }

        // put the plane back on its parking spot with everything stowed
        reset(spot) {
            this.spot = spot || this.spot || { x: 0, z: 0, heading: 0 };
            this.fm = FlightModel.create(this.def.model, this.spot);
            this.spoiler = 0;
            for (const k of Object.keys(this.stateT)) this.stateT[k] = 0;
        }

        // animate every joint from the flight state. c: { roll, pitch, yaw } smoothed inputs
        animate(dt, c, airbrakeOn) {
            const rig = this.rig, rd = this.rigDef, fm = this.fm;
            const parked = fm.onGround && fm.out.speed < 0.6 && fm.throttle < 0.02;
            const thr = fm.crashed ? 0 : fm.throttle;
            const ease = (v, target, seconds) => v + clamp(target - v, -dt / seconds, dt / seconds);
            const doorT = this.stateT.door = ease(this.stateT.door || 0, parked ? 1 : 0, 2.5);
            const spoilerT = this.spoiler = ease(this.spoiler,
                airbrakeOn ? 1 : (fm.onGround && (fm.brake > 0.3 || fm.reverseOn)) ? 1 : 0, 1.2);

            for (const [joint, clip, k] of rd.hinges) {
                const v = (k.roll || 0) * c.roll + (k.pitch || 0) * c.pitch + (k.yaw || 0) * c.yaw
                    + (k.flap || 0) * fm.flaps + (k.brake || 0) * spoilerT + (k.thr || 0) * thr
                    + (k.steer || 0) * (fm.onGround ? c.yaw : 0);
                setHinge(rig, joint, clip, v);
            }
            if (rd.nozzles) { // nozzle petals open with the throttle (wider with the afterburner)
                const open = clamp(0.25 * thr + 0.75 * thr * (fm.out.ab ? 1 : 0.55), 0, 1);
                for (const [count, nameOf] of rd.nozzles) {
                    for (let i = 0; i < count; i++) setHinge(rig, nameOf(i), rd.nozzleClip, open);
                }
            }
            if (rd.stick && rig.hinge.stick && rig.hinge.stick.clips.flight_controls) {
                // stick: right for a right roll (about its fore-aft axis), back for a pull
                const h = rig.hinge.stick, m = h.clips.flight_controls.max;
                h.node.quaternion.copy(h.base)
                    .multiply(_q.setFromAxisAngle(new THREE.Vector3(1, 0, 0), c.roll * m))
                    .multiply(_q2.setFromAxisAngle(new THREE.Vector3(0, 0, 1), c.pitch * m));
            }
            for (const [joint, clip, mode] of rd.spin) {
                const rate = mode === 'throttle' ? (2 + (rd.prop ? 38 : 55) * thr) : fm.out.speed / mode;
                this.spinA[joint] = (this.spinA[joint] || 0) + rate * dt;
                spinHinge(rig, joint, clip, this.spinA[joint]);
            }

            // mechanisms that move as a sequence, played by time
            const targets = {
                gear: fm.gear, flaps: fm.flaps, spoilers: spoilerT, doors: doorT, canopy: doorT,
                ladder: doorT, feather: parked ? 1 : 0
            };
            for (const key of Object.keys(rd.states)) {
                if (targets[key] === undefined) continue;
                scrub(rig, rd.states[key], targets[key]);
            }
            rig.mixer.update(0);

            // oleo struts take the weight on the ground and hang free in the air
            if (rd.oleo) {
                const sag = (fm.onGround && fm.gear < 0.5 ? 0.05 : 0) / this.group.scale.x;
                for (const j of rd.oleo) {
                    const n = rig.byName[clean(j)];
                    if (n && n.userData.restY === undefined) n.userData.restY = n.position.y;
                    if (n) n.position.y = n.userData.restY + sag;
                }
            }

            // lights: navigation steady, beacon pulses, strobes double-flash
            this.time += dt;
            for (const l of this.lamps) {
                const m = l.mesh.material, t = this.time;
                if (l.kind === 'nav') m.color.copy(l.base);
                else if (l.kind === 'beacon') m.color.copy(l.base).multiplyScalar((t % 1.1) < 0.12 ? 1 : 0.12);
                else m.color.copy(l.base).multiplyScalar((t % 1.4) < 0.06 || (t % 1.4) > 0.14 && (t % 1.4) < 0.2 ? 1 : 0.05);
            }

            // afterburner: a short dry jet, a long flame with the afterburner lit
            for (const f of this.flames) {
                const lit = thr > 0.06;
                f.grp.visible = lit;
                if (lit) {
                    const len = (fm.out.ab ? 1.15 : 0.8) * (0.4 + 2.2 * Math.pow(thr, 1.4)) / this.group.scale.x;
                    f.outer.scale.set(1, len, 1);
                    f.inner.scale.set(1, len * 0.7, 1);
                }
            }
        }

        // where the model sits for the current physics state
        place() {
            const fm = this.fm, a = fm.a;
            this.group.position.set(fm.pos.x, fm.pos.y - a.gearHeight, fm.pos.z);
            this.group.quaternion.set(fm.q.x, fm.q.y, fm.q.z, fm.q.w);
        }
    }

    // These models arrive as dozens of small animated pieces, and on a modest
    // graphics chip every separate piece costs a draw call (measured here at about
    // 50 microseconds each). Pieces that share a material are combined into one
    // mesh. The skeleton is untouched, so nothing moves differently: each piece's
    // own placement is baked into its vertices first, which is what its skinning
    // acted on anyway. Returns how many pieces were saved.
    JS.mergeSkinned = function (model) {
        const merge = window.mergeGeometries;
        if (!merge) return 0;
        const groups = new Map();
        model.traverse((o) => {
            if (!o.isSkinnedMesh || o.children.length) return;      // a piece with something parented to it stays as it is
            const g = o.geometry;
            const key = o.material.uuid + '|' + Object.keys(g.attributes).sort().join(',') + '|' + Object.keys(g.morphAttributes).length + '|' + (g.index ? 'i' : 'n');
            if (!groups.has(key)) groups.set(key, []);
            groups.get(key).push(o);
        });
        let saved = 0;
        for (const list of groups.values()) {
            if (list.length < 2) continue;
            const parts = [];
            for (const m of list) {
                // (the loader stores the skinning data as skinIndex / skinWeight)
                const g = m.geometry.clone(), j = g.attributes.skinIndex, w = g.attributes.skinWeight;
                if (!j || !w) break;
                if (!(j.array instanceof Uint16Array)) {           // one index and weight type for all the pieces
                    const a = new Uint16Array(j.count * j.itemSize);
                    for (let i = 0; i < a.length; i++) a[i] = j.array[i];
                    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(a, j.itemSize));
                }
                if (!(w.array instanceof Float32Array)) {
                    const a = new Float32Array(w.count * w.itemSize);
                    for (let i = 0; i < a.length; i++) a[i] = w.array[i];
                    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(a, w.itemSize));
                }
                g.applyMatrix4(m.bindMatrix);                       // bake in the piece's own placement
                parts.push(g);
            }
            if (parts.length !== list.length) continue;
            const geometry = merge(parts, false);
            if (!geometry) continue;
            const mesh = new THREE.SkinnedMesh(geometry, list[0].material);
            mesh.bind(list[0].skeleton, new THREE.Matrix4());
            for (const m of list) { m.removeFromParent(); saved++; }
            model.add(mesh);
        }
        return saved;
    };

    JS.Aircraft = {
        DEFS,
        // loads every aircraft and hands the array to onReady in hangar order
        load(onReady, onFail) {
            const out = new Array(DEFS.length);
            let left = DEFS.length;
            DEFS.forEach((def, i) => {
                const uri = window[def.src];
                if (!uri) {
                    console.error('Aircraft model missing:', def.src);
                    if (--left === 0) onReady(out);
                    return;
                }
                new GLTFLoader().load(window[def.src], (gltf) => {   // embedded data URI
                    try {
                        out[i] = new Plane(def, gltf);
                    } catch (e) {
                        console.error('Could not build', def.id, e);
                        if (onFail) onFail(e);
                    }
                    if (--left === 0 && onReady) onReady(out);
                }, undefined, (e) => {
                    console.error('Could not parse', def.id, e);
                    if (--left === 0 && onReady) onReady(out);
                });
            });
        }
    };
})();

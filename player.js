/* player.js — the airport worker you walk around as, with an articulated body
 * and a walk/run cycle, plus the simple collision used around buildings and
 * parked aircraft. No character model was supplied, so the figure is built here.
 */
(function () {
    'use strict';
    const JS = (window.JS = window.JS || {});
    const clamp = THREE.MathUtils.clamp;

    function bodyMat(color, roughness, metalness) {
        return new THREE.MeshStandardMaterial({ color, roughness, metalness: metalness || 0 });
    }
    function box(w, h, d, mat, x, y, z) {
        const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
        m.position.set(x, y, z);
        m.castShadow = true;
        return m;
    }

    class Player {
        constructor() {
            const skin = bodyMat(0xb98a6a, 0.7), shirt = bodyMat(0x2b3a4a, 0.85);
            const vest = bodyMat(0xff7a1a, 0.6), stripe = new THREE.MeshStandardMaterial({ color: 0xd8dde2, roughness: 0.25, metalness: 0.6 });
            const trousers = bodyMat(0x23262b, 0.9), boot = bodyMat(0x141414, 0.6);
            const g = this.group = new THREE.Group();

            // torso, hi-vis vest with reflective bands, head, cap
            const torso = new THREE.Group();
            torso.position.y = 0.95;
            torso.add(box(0.38, 0.56, 0.23, shirt, 0, 0.28, 0));
            torso.add(box(0.41, 0.46, 0.26, vest, 0, 0.26, 0));
            torso.add(box(0.42, 0.05, 0.27, stripe, 0, 0.36, 0));
            torso.add(box(0.42, 0.05, 0.27, stripe, 0, 0.16, 0));
            const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.06, 0.09, 10), skin);
            neck.position.y = 0.6;
            const head = new THREE.Mesh(new THREE.SphereGeometry(0.115, 18, 14), skin);
            head.position.y = 0.73;
            const cap = new THREE.Mesh(new THREE.SphereGeometry(0.121, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2), bodyMat(0x1d2a36, 0.8));
            cap.position.y = 0.75;
            const brim = box(0.15, 0.015, 0.1, bodyMat(0x1d2a36, 0.8), 0, 0.755, -0.15);
            [neck, head, cap].forEach((m) => { m.castShadow = true; });
            torso.add(neck, head, cap, brim);
            g.add(torso);
            this.torso = torso;

            // arms: shoulder pivot -> upper arm -> elbow pivot -> forearm -> hand
            this.arms = [];
            for (const s of [-1, 1]) {
                const shoulder = new THREE.Group();
                shoulder.position.set(s * 0.245, 0.5, 0);
                shoulder.add(box(0.095, 0.3, 0.11, vest, 0, -0.15, 0));
                const elbow = new THREE.Group();
                elbow.position.y = -0.3;
                elbow.add(box(0.08, 0.27, 0.09, shirt, 0, -0.135, 0));
                const hand = new THREE.Mesh(new THREE.SphereGeometry(0.048, 10, 8), skin);
                hand.position.y = -0.29;
                hand.castShadow = true;
                elbow.add(hand);
                shoulder.add(elbow);
                torso.add(shoulder);
                this.arms.push({ shoulder, elbow });
            }

            // legs: hip pivot -> thigh -> knee pivot -> calf -> boot
            this.legs = [];
            for (const s of [-1, 1]) {
                const hip = new THREE.Group();
                hip.position.set(s * 0.105, 0.95, 0);
                hip.add(box(0.15, 0.45, 0.16, trousers, 0, -0.225, 0));
                const knee = new THREE.Group();
                knee.position.y = -0.45;
                knee.add(box(0.13, 0.43, 0.14, trousers, 0, -0.215, 0));
                knee.add(box(0.14, 0.1, 0.28, boot, 0, -0.43, -0.05));
                hip.add(knee);
                g.add(hip);
                this.legs.push({ hip, knee });
            }

            this.pos = new THREE.Vector3();
            this.heading = 0;      // 0 faces -Z, same convention as the aircraft
            this.speed = 0;
            this.phase = 0;
            this.WALK = 1.9;
            this.RUN = 4.6;
        }

        place(x, z, heading) {
            this.pos.set(x, 0, z);
            this.heading = heading || 0;
            this.speed = 0;
        }

        // move: { forward, strafe } in -1..1 relative to the camera, run: boolean.
        // camYaw: direction the camera looks, same convention as heading.
        update(dt, move, run, camYaw, colliders) {
            const len = Math.hypot(move.forward, move.strafe);
            let target = 0, wish = this.heading;
            if (len > 0.05) {
                // camera-relative direction turned into a heading: forward keeps the
                // camera's heading, strafing right (positive) turns 90 deg clockwise
                wish = camYaw - Math.atan2(move.strafe, move.forward);
                target = (run ? this.RUN : this.WALK) * Math.min(1, len);
            }
            this.speed += clamp(target - this.speed, -14 * dt, (target > this.speed ? 10 : 18) * dt);
            if (this.speed > 0.01) {
                // turn smoothly toward the direction of travel
                let d = wish - this.heading;
                d = Math.atan2(Math.sin(d), Math.cos(d));
                this.heading += d * Math.min(1, dt * 12);
                this.pos.x += -Math.sin(this.heading) * this.speed * dt;
                this.pos.z += -Math.cos(this.heading) * this.speed * dt;
            }

            // slide along circles (aircraft) and boxes (buildings)
            const R = 0.32;
            for (let pass = 0; pass < 2; pass++) {
                for (const c of colliders) {
                    if (c.r !== undefined) {
                        const dx = this.pos.x - c.x, dz = this.pos.z - c.z, d = Math.hypot(dx, dz), min = c.r + R;
                        if (d < min && d > 1e-4) {
                            this.pos.x = c.x + dx / d * min;
                            this.pos.z = c.z + dz / d * min;
                        }
                    } else {
                        const px = clamp(this.pos.x, c.minX, c.maxX), pz = clamp(this.pos.z, c.minZ, c.maxZ);
                        const dx = this.pos.x - px, dz = this.pos.z - pz, d = Math.hypot(dx, dz);
                        if (d < R) {
                            if (d > 1e-4) {
                                this.pos.x = px + dx / d * R;
                                this.pos.z = pz + dz / d * R;
                            } else { // inside the box: push out through the nearest face
                                const l = this.pos.x - c.minX, r = c.maxX - this.pos.x, n = this.pos.z - c.minZ, f = c.maxZ - this.pos.z;
                                const m = Math.min(l, r, n, f);
                                if (m === l) this.pos.x = c.minX - R;
                                else if (m === r) this.pos.x = c.maxX + R;
                                else if (m === n) this.pos.z = c.minZ - R;
                                else this.pos.z = c.maxZ + R;
                            }
                        }
                    }
                }
            }

            // pose the body
            this.group.position.copy(this.pos);
            this.group.rotation.y = this.heading;
            const k = clamp(this.speed / this.WALK, 0, 1.6), run01 = clamp((this.speed - this.WALK) / (this.RUN - this.WALK), 0, 1);
            if (this.speed > 0.05) this.phase += dt * (3.2 + this.speed * 2.0);
            const sw = Math.sin(this.phase), amp = 0.42 * k;
            this.legs[0].hip.rotation.x = sw * amp;
            this.legs[1].hip.rotation.x = -sw * amp;
            this.legs[0].knee.rotation.x = Math.max(0, -sw) * amp * 1.5 + 0.05;
            this.legs[1].knee.rotation.x = Math.max(0, sw) * amp * 1.5 + 0.05;
            this.arms[0].shoulder.rotation.x = -sw * amp * 0.8;
            this.arms[1].shoulder.rotation.x = sw * amp * 0.8;
            this.arms[0].elbow.rotation.x = -0.25 - run01 * 0.9;
            this.arms[1].elbow.rotation.x = -0.25 - run01 * 0.9;
            this.torso.position.y = 0.95 + Math.abs(Math.cos(this.phase)) * 0.035 * k;
            this.torso.rotation.x = run01 * 0.16;
        }
    }

    JS.Player = Player;
})();

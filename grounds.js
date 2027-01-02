/* grounds.js — the airport's landside and boundary: the security fence with its
 * gate, the access road, the roundabout with the fountain, and the car park.
 */
(function () {
    'use strict';
    const JS = window.JS;
    const W = JS.World;
    const G = (JS.Grounds = {});
    const R2 = Math.PI / 2;

    G.build = function (scene) {
        const { S, paint, flat, box } = W.tool, M = W.M, F = W.L.fence;

        // ---------- the security fence: posts and chain-link panels ----------
        const linkC = W.canvas(128, 128), lg = linkC.getContext('2d');
        lg.strokeStyle = '#c4c9cd'; lg.lineWidth = 5;
        for (let i = -128; i <= 256; i += 32) {                               // diamond mesh, 2 m per tile
            lg.beginPath(); lg.moveTo(i, 0); lg.lineTo(i + 128, 128); lg.stroke();
            lg.beginPath(); lg.moveTo(i + 128, 0); lg.lineTo(i, 128); lg.stroke();
        }
        const linkTex = new THREE.CanvasTexture(linkC);
        linkTex.wrapS = linkTex.wrapT = THREE.RepeatWrapping;
        linkTex.colorSpace = THREE.SRGBColorSpace;
        const panelMat = new THREE.MeshStandardMaterial({ map: linkTex, alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.55, metalness: 0.6 });
        // (x, z) to (x, z). Gaps are where the public reaches the terminals and
        // where the plaza between the two terminals opens onto the airside.
        const runs = [
            [F.west, F.north, F.west, F.south], [F.west, F.north, F.east, F.north], [F.west, F.south, F.east, F.south],
            [F.east, F.north, F.east, -64], [F.east, 0, F.east, 36], [F.east, 36, F.east, 56], [F.east, 76, F.east, 96],
            [F.east, 96, F.east, 136], [F.east, 200, F.east, F.south],
            [398, 36, F.east, 36], [398, 96, F.east, 96]
        ];
        const posts = [];
        for (const [x0, z0, x1, z1] of runs) {
            const len = Math.hypot(x1 - x0, z1 - z0), ns = Math.abs(x1 - x0) < 0.01;
            const panel = new THREE.Mesh(new THREE.PlaneGeometry(len, 2.6), panelMat);
            panel.material = panelMat.clone();
            panel.material.map = linkTex.clone();
            panel.material.map.repeat.set(len / 2, 1.3);
            panel.material.map.needsUpdate = true;
            panel.rotation.y = ns ? R2 : 0;
            panel.position.set((x0 + x1) / 2, 1.45, (z0 + z1) / 2);
            S(panel);
            const n = Math.max(1, Math.round(len / 8));
            for (let k = 0; k <= n; k++) posts.push([x0 + (x1 - x0) * k / n, z0 + (z1 - z0) * k / n, ns]);
            W.solid(Math.min(x0, x1) - 0.2, Math.max(x0, x1) + 0.2, Math.min(z0, z1) - 0.2, Math.max(z0, z1) + 0.2, 3);
        }
        const postGeo = new THREE.CylinderGeometry(0.05, 0.06, 2.8, 6).translate(0, 1.4, 0);
        const postMat = new THREE.MeshStandardMaterial({ color: 0xb4b9be, metalness: 0.7, roughness: 0.4 });
        const postIm = W.inst(postGeo, postMat, posts.length);
        posts.forEach((p, i) => W.put(postIm, i, p[0], 0, p[1], 1, 1, 1, 0));
        S(postIm);
        W.finish(postIm, posts.length, false);
        // warning signs along the fence every 200 m or so
        for (const [x, z, ry] of [[F.east, -300, R2], [F.east, -2400, R2], [F.west + 0.3, -1000, -R2], [200, F.south - 0.3, 0], [200, F.north + 0.3, Math.PI]]) {
            const s = W.sign([['RESTRICTED AREA', 1], ['airport permit required', 0.5]], 3, 1.5, { night: 0.6, day: 0.5, border: '#c43a2a', color: '#ffffff', bg: '#3a0f0c' });
            s.position.set(x, 1.9, z);
            s.rotation.y = ry;
            S(s);
        }

        // ---------- the gate in the fence between the two terminals ----------
        flat(379, 66, 98, 60, M.concrete(98, 60), 0.05);                      // the plaza between the terminals is paved
        {
            S(box(4.2, 3.2, 3.6, new THREE.MeshStandardMaterial({ color: 0xe4e6e8, roughness: 0.6 }), F.east + 3.2, 0, 44));
            S(box(3.6, 1.1, 0.2, M.glassDark, F.east + 3.2, 1.1, 46 - 0.1));
            W.solid(F.east + 1, F.east + 5.4, 42.2, 45.8, 3.2);
            S(box(0.4, 1.2, 0.4, M.steel, F.east, 0, 57));
            const arm = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 7), new THREE.MeshStandardMaterial({ color: 0xf0f0ec, roughness: 0.6 }));
            arm.position.set(F.east, 1.6, 60.5);
            arm.rotation.x = 0.35;
            arm.castShadow = true;
            S(arm);
            const arm2 = arm.clone();
            arm2.position.z = 71.5;
            arm2.rotation.x = -0.35;
            S(arm2);
            S(box(0.4, 1.2, 0.4, M.steel, F.east, 0, 75));
            const gsign = W.sign([['GATE', 1], ['authorised personnel only', 0.45]], 5, 1.8, { night: 1.6, border: '#c43a2a', color: '#ffffff', bg: '#2a0b09' });
            gsign.position.set(F.east + 0.6, 4.2, 66);
            gsign.rotation.y = R2;                                           // faces the road
            S(gsign);
        }

        // ---------- access road, roundabout and fountain ----------
        const strip = JS.City.roadStripTexture();
        const roadMat = (w, d) => new THREE.MeshStandardMaterial({ map: W.tex(strip, 1, d / 25), roughness: 0.9 });   // one dash every 25 m along
        flat(439, 66, 14, 392, roadMat(14, 392), 0.06);                       // north-south road in front of the terminals
        const across = (x, len) => {                                          // east-west stretches: the same strip, laid sideways
            const m = new THREE.Mesh(new THREE.PlaneGeometry(14, len), roadMat(14, len));
            m.rotation.set(-R2, 0, R2);
            m.position.set(x, 0.06, 66);
            m.receiveShadow = true;
            S(m);
        };
        across((446 + 518.4) / 2, 72.4);
        across((561.6 + 661) / 2, 99.4);
        for (const z of [57.5, 74.5]) flat((446 + 661) / 2, z, 215, 3, M.concrete(215, 3), 0.05);
        for (const x of [429.5, 448.5]) flat(x, 66, 3, 392, M.concrete(3, 392), 0.05);   // pavements
        flat(431, 66, 0.3, 392, M.paint, 0.065);
        // street lights along the road
        {
            const pts = [];
            for (let z = -120; z <= 250; z += 46) pts.push([450, z]);
            for (let k = 0; k < 4; k++) pts.push([478 + k * 46, 76]);
            const pole = W.inst(new THREE.CylinderGeometry(0.09, 0.13, 8, 8).translate(0, 4, 0), M.steel, pts.length);
            const head = W.inst(new THREE.BoxGeometry(1.2, 0.22, 0.4), W.glowMat(0xffe9b8, 0.25, 8), pts.length);
            pts.forEach((p, i) => { W.put(pole, i, p[0], 0, p[1], 1, 1, 1, 0); W.put(head, i, p[0] - 0.5, 7.9, p[1], 1, 1, 1, 0); W.disc(p[0], p[1], 0.3, 8); });
            S(pole); S(head);
            W.finish(pole, pts.length, false); W.finish(head, pts.length, false);
        }
        // the roundabout: a ring road laid round the fountain, grass in the middle with it
        const fx = 540, fz = 66;
        {
            const ringGeo = new THREE.RingGeometry(9.6, 21.6, 64, 1);
            const p = ringGeo.attributes.position, uv = ringGeo.attributes.uv;
            for (let i = 0; i < p.count; i++) uv.setXY(i, (Math.hypot(p.getX(i), p.getY(i)) - 9.6) / 12, Math.atan2(p.getY(i), p.getX(i)) / (Math.PI * 2) * 9);
            const ring = new THREE.Mesh(ringGeo, new THREE.MeshStandardMaterial({ map: W.tex(strip, 1, 1), roughness: 0.9 }));
            ring.rotation.x = -R2; ring.position.set(fx, 0.065, fz); ring.receiveShadow = true;
            S(ring);
            flat(fx, fz, 19, 19, new THREE.MeshStandardMaterial({ color: 0x5a8440, roughness: 1 }), 0.05);
            const basin = new THREE.Mesh(new THREE.CylinderGeometry(9, 9.6, 1.0, 40), M.concrete(18, 18));
            basin.position.set(fx, 0.5, fz); basin.castShadow = basin.receiveShadow = true;
            S(basin);
            const mirror = new Reflector(new THREE.CircleGeometry(8.5, 48), { textureWidth: 512, textureHeight: 512, color: 0xa8c4cc });
            // The mirror draws the whole scene a second time for its reflection. It only
            // does so when it is in view and near, and every other frame: from the
            // hangars, 150 m away and out of frame, that pass cost more than the rest
            // of the frame put together.
            const reflectScene = mirror.onBeforeRender;
            const mirrorFrustum = new THREE.Frustum(), mirrorMatrix = new THREE.Matrix4(), mirrorPoint = new THREE.Vector3();
            let mirrorFrame = 0;
            mirror.onBeforeRender = function (renderer, scene2, camera, ...rest) {
                mirror.getWorldPosition(mirrorPoint);
                if (mirrorPoint.distanceToSquared(camera.position) > 90 * 90) return;    // a 17 m basin is a speck beyond this
                mirrorFrustum.setFromProjectionMatrix(mirrorMatrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
                if (!mirrorFrustum.intersectsObject(mirror)) return;
                if ((mirrorFrame++ & 1) !== 0) return;
                reflectScene.call(this, renderer, scene2, camera, ...rest);
            };
            mirror.rotation.x = -R2; mirror.position.set(fx, 0.92, fz);
            S(mirror);
            const jet = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.7, 1.6, 14), M.steel);
            jet.position.set(fx, 1.5, fz);
            S(jet);
            W.disc(fx, fz, 10, 1.1);
            const FN = 420, fpos = new Float32Array(FN * 3), fvel = new Float32Array(FN * 3), flife = new Float32Array(FN);
            const fgeo = new THREE.BufferGeometry();
            fgeo.setAttribute('position', new THREE.BufferAttribute(fpos, 3));
            const spray = new THREE.Points(fgeo, new THREE.PointsMaterial({ color: 0xdff2ff, size: 0.22, transparent: true, opacity: 0.75, depthWrite: false }));
            spray.frustumCulled = false;
            S(spray);
            for (let i = 0; i < FN; i++) flife[i] = W.rnd() * 1.6;
            W.tick.push((dt) => {
                for (let i = 0; i < FN; i++) {
                    flife[i] -= dt;
                    if (flife[i] <= 0) {
                        flife[i] = 1.2 + W.rnd() * 0.8;
                        const a = W.rnd() * 6.283, sp = 1.2 + W.rnd() * 2.2;
                        fpos[i * 3] = fx; fpos[i * 3 + 1] = 2.3; fpos[i * 3 + 2] = fz;
                        fvel[i * 3] = Math.cos(a) * sp; fvel[i * 3 + 1] = 7 + W.rnd() * 4; fvel[i * 3 + 2] = Math.sin(a) * sp;
                    }
                    fvel[i * 3 + 1] -= 9.8 * dt;
                    fpos[i * 3] += fvel[i * 3] * dt; fpos[i * 3 + 1] += fvel[i * 3 + 1] * dt; fpos[i * 3 + 2] += fvel[i * 3 + 2] * dt;
                    if (fpos[i * 3 + 1] < 0.95) flife[i] = 0;
                }
                fgeo.attributes.position.needsUpdate = true;
            });
        }

        // ---------- car park: bays in pairs back to back, with aisles between ----------
        const rows = [468.5, 476.5, 490.5, 498.5, 512.5, 520.5, 534.5, 542.5, 556.5, 564.5];
        const cars = [], lines = [];
        for (let r = 0; r < rows.length; r++) {
            const x = rows[r], ry = (r % 2 === 0) ? -R2 : R2;
            for (let z = -112; z <= 240; z += 2.8) {
                lines.push([x + (r % 2 === 0 ? 2.5 : -2.5), z - 1.4]);
                if (z > 38 && z < 94) continue;                              // the road crosses here
                if (W.rnd() < 0.68) cars.push({ x, z, ry });
            }
        }
        flat(516, -37, 108, 166, M.asphalt(108, 166), 0.055);
        flat(516, 168, 108, 164, M.asphalt(108, 164), 0.055);
        lines.forEach((l) => paint(l[0], l[1], 5, 0.12));
        {
            const n = cars.length;
            const body = W.inst(new THREE.BoxGeometry(4.4, 1.25, 1.8).translate(0, 0.85, 0), new THREE.MeshPhysicalMaterial({ color: 0xffffff, metalness: 0.7, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.1 }), n);
            const top = W.inst(new THREE.BoxGeometry(2.3, 0.62, 1.62).translate(-0.1, 1.78, 0), M.glassDark, n);
            const cols = [0xd9dbdd, 0x1c1f24, 0x8f959c, 0x9b1c1c, 0x1d3f73, 0x2f6b3a, 0xc9c2b0, 0xd08a1e];
            cars.forEach((c, i) => {
                const col = cols[Math.floor(W.rnd() * cols.length)];
                W.put(body, i, c.x, 0, c.z, 1, 1, 1, c.ry, col);
                W.put(top, i, c.x, 0, c.z, 1, 1, 1, c.ry);
                W.solid(c.x - 1, c.x + 1, c.z - 2.3, c.z + 2.3, 1.6);
            });
            S(body); S(top);
            W.finish(body, n); W.finish(top, n, false);
            // light poles down the aisles, trees along the edges, and a pay station
            const poles = [];
            for (const x of [484.6, 506.6, 528.6, 550.6]) for (let z = -100; z <= 230; z += 60) poles.push([x, z]);
            const pole = W.inst(new THREE.CylinderGeometry(0.1, 0.14, 9, 8).translate(0, 4.5, 0), M.steel, poles.length);
            const head = W.inst(new THREE.BoxGeometry(1.6, 0.25, 0.6), W.glowMat(0xfff0d8, 0.25, 7), poles.length);
            poles.forEach((p, i) => { W.put(pole, i, p[0], 0, p[1], 1, 1, 1, 0); W.put(head, i, p[0], 9, p[1], 1, 1, 1, 0); W.disc(p[0], p[1], 0.3, 9); });
            S(pole); S(head);
            W.finish(pole, poles.length, false); W.finish(head, poles.length, false);
            const pay = W.sign([['P', 1.2], ['PAY HERE', 0.5]], 2.4, 3, { night: 1.8, bg: '#1d4fa0', border: '#ffffff', color: '#ffffff' });
            pay.position.set(486, 1.5, 96);
            S(pay);
            const pay2 = pay.clone(); pay2.rotation.y = Math.PI; pay2.position.z = 36; S(pay2);
        }
    };
})();

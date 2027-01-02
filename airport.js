/* airport.js — the airport's buildings and equipment: four hangars in two rows
 * that face each other across the service apron; the two terminals
 * (terminal.js); the control tower, fire station and fuel farm; stand markings;
 * ground equipment; landscaping; the lake.
 */
(function () {
    'use strict';
    const JS = window.JS;
    const W = JS.World;
    const A = (JS.Airport = {});
    const R2 = Math.PI / 2;

    // corrugated wall cladding: ribs 12.5 cm apart, panel joints every metre
    const cladC = W.canvas(512, 512);
    {
        const g = cladC.getContext('2d');
        for (let x = 0; x < 512; x += 16) {
            const v = 196 + ((x / 16) % 2) * 22;
            g.fillStyle = `rgb(${v},${v + 3},${v + 7})`;
            g.fillRect(x, 0, 16, 512);
        }
        g.fillStyle = 'rgba(60,60,58,0.35)';
        for (let y = 0; y < 512; y += 128) g.fillRect(0, y, 512, 3);
        for (let i = 0; i < 12; i++) {
            g.fillStyle = 'rgba(80,74,60,0.10)';
            g.beginPath();
            g.ellipse(W.rnd() * 512, W.rnd() * 512, 14 + W.rnd() * 40, 30 + W.rnd() * 80, 0, 0, 7);
            g.fill();
        }
    }
    const pad2 = (n) => String(n).padStart(2, '0');

    // One hangar. cx: centre line; zDoor: the door line; inward: +1 if the hangar
    // extends towards +Z from its door, -1 towards -Z (so the door faces the other way).
    function hangar(scene, i, cx, zDoor, inward, name) {
        const { S, paint, flat, box } = W.tool, M = W.M, H = W.L.hangar;
        const w = H.w, d = H.d, eave = H.eave, W2 = w / 2 + 1.2, rise = H.rise;
        const z = (lz) => zDoor + inward * lz;
        const rect = (a, b, c, e, top) => W.solid(cx + Math.min(a, b), cx + Math.max(a, b), Math.min(z(c), z(e)), Math.max(z(c), z(e)), top);
        const out = inward > 0 ? Math.PI : 0;                       // turn to face out of the door
        const clad = (len, hgt) => new THREE.MeshStandardMaterial({ map: W.tex(cladC, len / 4, hgt / 4), color: i % 2 ? 0xdfe3e8 : 0xd6dbe2, metalness: 0.45, roughness: 0.5 });
        const backMat = clad(w + 2.4, eave), sideMat = clad(d + 1.2, eave);
        const plinth = new THREE.MeshStandardMaterial({ color: 0x8d8f8c, roughness: 0.95 });
        const band = new THREE.MeshStandardMaterial({ color: i < 2 ? 0x1f3f6e : 0x8a2a22, metalness: 0.4, roughness: 0.5 });

        flat(cx, z(d / 2), w + 1, d + 1, M.concrete(w, d), 0.07);
        // plinth, walls, a coloured band along the top, corner columns
        S(box(w + 2.4, 1.2, 1.4, plinth, cx, 0, z(d + 0.2)));
        for (const s of [-1, 1]) S(box(1.4, 1.2, d + 1.4, plinth, cx + s * (w / 2 + 0.5), 0, z(d / 2)));
        S(box(w + 2.4, eave - 1.2, 1.2, backMat, cx, 1.2, z(d + 0.6)));
        for (const s of [-1, 1]) S(box(1.2, eave - 1.2, d + 1.2, sideMat, cx + s * (w / 2 + 0.6), 1.2, z(d / 2)));
        S(box(w + 2.6, 2.2, 1.3, band, cx, eave - 2.2, z(d + 0.65)));
        for (const s of [-1, 1]) S(box(1.3, 2.2, d + 1.4, band, cx + s * (w / 2 + 0.65), eave - 2.2, z(d / 2)));
        for (const sx of [-1, 1]) for (const lz of [0.3, d + 0.3]) S(box(0.9, eave, 0.9, M.steel, cx + sx * (w / 2 + 0.6), 0, z(lz)));

        // the roof: an arch swept along the hangar, and the gables that close its ends
        const arch = W.arc(W2, rise, 28);
        const roof = new THREE.Mesh(W.loft(arch, W.curve([[cx, eave, z(-0.6)], [cx, eave, z(d / 2)], [cx, eave, z(d + 1.2)]]), 24), W.tiled(M.roof, 1 / 8, 1 / 8));
        roof.castShadow = roof.receiveShadow = true;
        S(roof);
        const shape = new THREE.Shape();
        shape.moveTo(-W2, 0);
        arch.forEach((p) => shape.lineTo(p[0], p[1]));
        shape.lineTo(W2, 0);
        const gableGeo = new THREE.ShapeGeometry(shape);
        for (const lz of [d + 0.05, -0.05]) {
            const gable = new THREE.Mesh(gableGeo, new THREE.MeshStandardMaterial({ map: W.tex(cladC, (w + 2.4) / 4, rise / 4), color: 0xe3e6ea, metalness: 0.45, roughness: 0.5, side: THREE.DoubleSide }));
            gable.position.set(cx, eave, z(lz));
            gable.castShadow = true;
            S(gable);
        }
        // a skylight along the crown
        const sky = new THREE.Mesh(W.loft(arch.filter((p) => Math.abs(p[0]) < 5.5), W.curve([[cx, eave + 0.08, z(2)], [cx, eave + 0.08, z(d / 2)], [cx, eave + 0.08, z(d - 2)]]), 2), W.glowMat(0xdfeaff, 0.9, 0.2));
        S(sky);

        // the doorway: jambs, header, the rolled-up door above it, a hazard strip on the floor
        for (const s of [-1, 1]) S(box(0.9, 12.6, 0.9, M.steel, cx + s * (w / 2 - 0.9), 0, z(0.3)));
        S(box(w, 0.7, 1.0, M.steel, cx, 12.3, z(0.3)));
        const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 0.85, w - 2, 16), M.steel);
        drum.rotation.z = R2;
        drum.position.set(cx, 13.6, z(1.15));
        drum.castShadow = true;
        S(drum);
        flat(cx, z(-1.3), w - 2, 1.6, W.tiled(M.hazard, (w - 2) / 2, 0.8), 0.1);
        const sign = W.sign([['HANGAR ' + (i + 1), 1.5], [name, 0.8]], 24, 4.6, { night: 2.2 });
        sign.position.set(cx, 15.6, z(-1.15));
        sign.rotation.y = out;
        S(sign);
        for (const sx of [-1, 1]) for (const lx of [w / 2 + 2.6, w / 2 - 1.4]) {     // bollards guard the door posts
            const b = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.2, 1.1, 10), W.glowMat(0xffc21c, 0.9, 1.4));
            b.position.set(cx + sx * lx, 0.55, z(-2.6));
            b.castShadow = true;
            S(b);
        }

        // inside: ceiling lights, benches, cabinets, drums, a tool chest, a stack of tyres
        const lampMat = W.glowMat(0xfff4dc, 0.4, 7);
        for (const lz of [14, 34]) for (let k = -2; k <= 2; k++) S(box(3.4, 0.12, 0.5, lampMat, cx + k * 9, 17.2, z(lz)));
        const light = new THREE.PointLight(0xfff0d0, 0, 90, 2);
        light.position.set(cx, 13, z(24));
        S(W.light(light, 110));
        W.tick.push(() => { light.intensity = 260 * (W.night || 0); });
        const bench = new THREE.MeshStandardMaterial({ color: 0x2f5fa8, metalness: 0.5, roughness: 0.5 });
        const cab = new THREE.MeshStandardMaterial({ color: 0xb03024, metalness: 0.4, roughness: 0.45 });
        for (const s of [-1, 1]) {
            S(box(1.0, 1.0, 5.5, bench, cx + s * (w / 2 - 1.6), 0, z(26)));
            S(box(1.5, 0.08, 5.8, M.steel, cx + s * (w / 2 - 1.6), 1.0, z(26)));
            S(box(1.2, 2.0, 2.2, M.dark, cx + s * (w / 2 - 2.0), 0, z(8)));
            S(box(1.2, 2.0, 2.2, M.dark, cx + s * (w / 2 - 2.0), 0, z(11)));
            S(box(1.1, 1.3, 2.4, cab, cx + s * (w / 2 - 2.0), 0, z(42)));
            for (let k = 0; k < 3; k++) {
                const drum2 = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 1.1, 14), cab);
                drum2.position.set(cx + s * (w / 2 - 1.8), 0.55, z(16.5 + k * 1.1));
                drum2.castShadow = true;
                S(drum2);
            }
            rect(s * (w / 2 - 2.1), s * (w / 2 - 1.1), 23.2, 28.8, 1.1);            // the bench
        }
        rect(-w / 2 - 1.2, w / 2 + 1.2, d, d + 1.2, eave);                           // back and side walls
        rect(-w / 2 - 1.2, -w / 2, 0, d + 1.2, eave);
        rect(w / 2, w / 2 + 1.2, 0, d + 1.2, eave);
        for (const s of [-1, 1]) {
            rect(s * (w / 2 - 2.6), s * (w / 2 - 1.4), 6.9, 12.1, 2);              // cabinets, tool chest
            rect(s * (w / 2 - 2.6), s * (w / 2 - 1.4), 40.8, 43.2, 1.3);
        }

        // on the roof: vents, two fans that turn, an aerial with a warning light
        const roofY = (x) => eave + rise * (1 - (x / W2) * (x / W2));
        const ventMat = new THREE.MeshStandardMaterial({ color: 0x8e949a, metalness: 0.7, roughness: 0.4 });
        for (const lx of [-13, 13]) for (const lz of [10, 24, 38]) {
            S(box(2.6, 1.0, 2.0, ventMat, cx + lx, roofY(lx), z(lz)));
            S(box(2.9, 0.14, 2.3, M.steel, cx + lx, roofY(lx) + 1.0, z(lz)));
        }
        for (const lz of [17, 31]) {
            const fx = -5;
            S(box(2.2, 0.7, 2.2, ventMat, cx + fx, roofY(fx), z(lz)));
            const blade = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.06, 0.3), M.dark);
            blade.position.set(cx + fx, roofY(fx) + 0.8, z(lz));
            S(blade);
            W.animated.add(blade);
            W.tick.push((dt) => { blade.rotation.y += dt * 9; });
        }
        S(box(0.14, 7, 0.14, M.steel, cx + 16, roofY(16), z(46)));
        const warn = new THREE.Mesh(new THREE.SphereGeometry(0.28, 8, 6), W.glowMat(0xff2020, 0.5, 9));
        warn.position.set(cx + 16, roofY(16) + 7.2, z(46));
        S(warn);
        W.tick.push(() => { warn.material.emissiveIntensity = 0.5 + 9 * (W.night || 0) * ((performance.now() % 1000) < 160 ? 1 : 0.08); });

        // the hangar's number painted on the apron in front of the door
        const c = W.canvas(256, 256), g = c.getContext('2d');
        g.fillStyle = '#e0b020';
        g.font = 'bold 200px Arial, sans-serif';
        g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText(String(i + 1), 128, 138);
        const t = new THREE.CanvasTexture(c);
        t.colorSpace = THREE.SRGBColorSpace;
        const num = new THREE.Mesh(new THREE.PlaneGeometry(9, 9), new THREE.MeshStandardMaterial({ map: t, transparent: true, roughness: 0.8 }));
        num.rotation.set(-R2, 0, inward > 0 ? 0 : Math.PI);
        num.position.set(cx, 0.095, z(-9));
        S(num);

        W.spots.push({ x: cx, z: z(24), heading: inward > 0 ? 0 : Math.PI });   // nose towards the door
    }

    // the control tower: shaft, flared top and cab swept as profiles around a circle.
    // The path is a circle of radius 4.6 and "sideways" points inward, so a profile
    // value is 4.6 minus the radius wanted at that height.
    function tower(scene, x, z) {
        const { S, box } = W.tool, M = W.M, rr = (r) => 4.6 - r;
        const ring = (y, n) => Array.from({ length: n }, (_, k) => new THREE.Vector3(x + 4.6 * Math.cos(k / n * Math.PI * 2), y, z + 4.6 * Math.sin(k / n * Math.PI * 2)));
        const round = (profile, mat) => {
            const m = new THREE.Mesh(W.loft(profile, new THREE.CatmullRomCurve3(ring(0, 36), true), 36), mat);
            m.castShadow = m.receiveShadow = true;
            return S(m);
        };
        round([[rr(4.6), 0], [rr(4.2), 0.6], [rr(3.1), 0.6], [rr(2.6), 7], [rr(2.3), 30], [rr(2.9), 33.6], [rr(3.0), 36]], new THREE.MeshStandardMaterial({ color: 0xd9dbd8, roughness: 0.85, side: THREE.DoubleSide }));
        round([[rr(3.0), 35.8], [rr(5.7), 37.2], [rr(5.7), 40.8], [rr(4.4), 42.3], [rr(0), 42.6]], new THREE.MeshStandardMaterial({ color: 0xe4e6e8, metalness: 0.5, roughness: 0.4, side: THREE.DoubleSide }));
        round([[rr(3.0), 37.3], [rr(5.74), 37.4], [rr(5.74), 40.6], [rr(3.0), 40.5]], M.glassDark);
        const mull = W.inst(W.box, M.steel, 28);
        for (let k = 0; k < 28; k++) W.put(mull, k, x + 5.7 * Math.cos(k / 28 * Math.PI * 2), 37.3, z + 5.7 * Math.sin(k / 28 * Math.PI * 2), 0.16, 3.3, 0.16, -k / 28 * Math.PI * 2);
        S(mull);
        W.finish(mull, 28, false);
        S(box(3.2, 1.6, 2.4, M.dark, x, 42.6, z + 1.2));
        S(box(0.16, 10, 0.16, M.steel, x, 42.6, z - 2.2));
        const dish = new THREE.Mesh(new THREE.BoxGeometry(4.6, 0.5, 0.7), M.white);
        dish.position.set(x, 44.6, z - 0.4);
        dish.castShadow = true;
        S(dish);
        W.animated.add(dish);
        W.tick.push((dt) => { dish.rotation.y += dt * 0.9; });
        const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.3, 8, 6), W.glowMat(0xff2020, 0.5, 9));
        beacon.position.set(x, 52.9, z - 2.2);
        S(beacon);
        W.tick.push(() => { beacon.material.emissiveIntensity = 0.5 + 9 * (W.night || 0) * ((performance.now() % 1200) < 180 ? 1 : 0.05); });
        W.disc(x, z, 5.2, 43);
    }

    // a small building with a low arched roof: the fire station and the pump shed
    function shed(scene, x0, z0, w, d, hgt, rise, colour, doors, label) {
        const { S, box, flat } = W.tool, M = W.M, cx = x0 + w / 2, cz = z0 + d / 2;
        const wall = new THREE.MeshStandardMaterial({ map: W.tex(cladC, w / 4, hgt / 4), color: colour, metalness: 0.4, roughness: 0.55 });
        S(box(w, hgt, 1.0, wall, cx, 0, z0 + d + 0.5));
        for (const s of [-1, 1]) S(box(1.0, hgt, d, wall, cx + s * (w / 2 + 0.5), 0, cz));
        const n = doors.length, gap = n ? w / n : w;
        if (!n) S(box(w, hgt, 1.0, wall, cx, 0, z0 - 0.5));                       // no doors: a solid front
        for (let k = 0; n && k <= n; k++) S(box(k === 0 || k === n ? 1.0 : 2.4, hgt, 1.0, wall, x0 + k * gap, 0, z0 - 0.5));
        if (n) S(box(w + 2, hgt - 7, 1.0, wall, cx, 7, z0 - 0.5));
        doors.forEach((dz, k) => {
            S(box(gap - 2.6, 7, 0.3, dz, x0 + gap * (k + 0.5), 0, z0 - 0.2));
            flat(x0 + gap * (k + 0.5), z0 - 1.6, gap - 2.6, 1.4, W.tiled(M.hazard, (gap - 2.6) / 2, 0.7), 0.1);
        });
        const roof = new THREE.Mesh(W.loft(W.arc(w / 2 + 1, rise, 16), W.curve([[cx, hgt, z0 - 1], [cx, hgt, cz], [cx, hgt, z0 + d + 1]]), 10), W.tiled(M.roof, 1 / 8, 1 / 8));
        roof.castShadow = roof.receiveShadow = true;
        S(roof);
        flat(cx, z0 - 6, w, 10, M.concrete(w, 10), 0.06);
        if (label) {
            const sign = W.sign([[label, 1]], Math.min(w - 4, 26), 2.2, { night: 1.8, size: 0.8 });
            sign.position.set(cx, hgt - 1.1, z0 - 1.05);
            S(sign);
        }
        W.solid(x0 - 1, x0 + w + 1, z0 - 1, z0 + d + 1, hgt + rise);
    }

    // ground equipment: painted metal on dark tyres, each with its own fittings
    function vehicle(scene, kind, x, z, heading) {
        const { S } = W.tool, M = W.M;
        const g = new THREE.Group();
        g.position.set(x, 0, z);
        g.rotation.y = heading;
        const red = new THREE.MeshPhysicalMaterial({ color: 0xc22a1e, metalness: 0.5, roughness: 0.3, clearcoat: 0.8, clearcoatRoughness: 0.2 });
        const yel = new THREE.MeshPhysicalMaterial({ color: 0xe0a81c, metalness: 0.5, roughness: 0.3, clearcoat: 0.8, clearcoatRoughness: 0.2 });
        const canvasTop = new THREE.MeshStandardMaterial({ color: 0x5b6a7a, roughness: 0.95 });
        const part = (w, h, d, mat, px, py, pz) => {
            const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
            m.position.set(px, py + h / 2, pz);
            m.castShadow = true;
            g.add(m);
            return m;
        };
        const wheel = (wx, wz, r) => {
            const w = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.34, 12), M.tyre);
            w.rotation.z = R2;
            w.position.set(wx, r, wz);
            g.add(w);
        };
        const cab = (mat, w, pz, y) => {
            part(w, 1.4, 2.0, mat, 0, y, pz);
            part(w - 0.2, 0.7, 2.1, M.glassDark, 0, y + 0.8, pz);
        };
        let r = 3;
        if (kind === 'fuel') {
            part(2.5, 0.5, 9, M.dark, 0, 0.7, 0); cab(red, 2.5, -3.3, 1.0);
            const tank = new THREE.Mesh(new THREE.CylinderGeometry(1.25, 1.25, 6, 18), M.steel);
            tank.rotation.x = R2; tank.position.set(0, 2.0, 1.0); tank.castShadow = true; g.add(tank);
            for (const wz of [-3.3, 1.2, 2.6]) for (const s of [-1, 1]) wheel(s * 1.05, wz, 0.5);
            part(0.5, 0.5, 1.2, M.dark, 0, 1.2, 4.2);
            r = 5.5;
        } else if (kind === 'tug') {
            part(2.2, 1.0, 4.4, M.white, 0, 0.35, 0); cab(M.white, 2.0, -0.6, 1.35);
            for (const s of [-1, 1]) { wheel(s * 1.0, -1.4, 0.4); wheel(s * 1.0, 1.4, 0.4); }
            r = 2.6;
        } else if (kind === 'baggage') {
            part(2.0, 1.0, 3.2, M.white, 0, 0.35, 0); cab(M.white, 1.8, -0.4, 1.35);
            for (const s of [-1, 1]) wheel(s * 0.9, -1.0, 0.4);
            [3.4, 6.8, 10.2].forEach((cz) => {
                part(1.6, 0.35, 2.6, M.dark, 0, 0.5, cz);
                part(1.5, 1.1, 2.4, canvasTop, 0, 0.85, cz);
                for (const s of [-1, 1]) wheel(s * 0.8, cz, 0.3);
            });
            r = 6.5;
        } else if (kind === 'belt') {
            part(2.2, 1.1, 4.2, M.white, 0, 0.4, 0);
            const boom = part(0.9, 0.5, 7.5, M.dark, 0, 2.3, 0.6);
            boom.rotation.x = -0.42;
            for (const s of [-1, 1]) { wheel(s * 0.95, -1.4, 0.4); wheel(s * 0.95, 1.4, 0.4); }
            r = 4.2;
        } else if (kind === 'gpu') {
            part(1.8, 1.5, 3.0, yel, 0, 0.5, 0);
            for (const s of [-1, 1]) wheel(s * 0.85, 0.4, 0.3);
            r = 2.0;
        } else if (kind === 'stairs') {
            part(2.4, 0.4, 3.2, M.white, 0, 0.5, 1.6);
            part(2.4, 0.25, 2.2, M.white, 0, 3.5, -3.2);
            const flight = part(2.0, 0.25, 7.2, M.white, 0, 1.9, -0.4);
            flight.rotation.x = 0.47;
            for (const s of [-1, 1]) { part(0.08, 1.0, 7.4, M.steel, s * 1.15, 2.6, -0.4).rotation.x = 0.47; wheel(s * 1.0, -2.4, 0.4); wheel(s * 1.0, 2.0, 0.4); }
            r = 4.0;
        } else if (kind === 'bus') {
            part(2.6, 1.5, 10, M.white, 0, 0.6, 0);
            part(2.5, 1.0, 9.6, M.glassDark, 0, 1.8, 0);
            part(2.6, 0.7, 10, M.white, 0, 2.8, 0);
            for (const wz of [-3.4, 0, 3.4]) for (const s of [-1, 1]) wheel(s * 1.1, wz, 0.5);
            r = 5.8;
        } else if (kind === 'fire') {
            part(2.5, 2.3, 8.5, red, 0, 0.7, 0.6);
            part(2.5, 1.5, 2.2, red, 0, 0.7, -3.3);
            part(2.4, 0.7, 2.2, M.glassDark, 0, 1.7, -3.3);
            const ladder = new THREE.Mesh(W.loft([[-0.4, 0], [0.4, 0], [0.4, 0.16], [-0.4, 0.16]], W.curve([[0, 3.1, 3.6], [0, 3.5, 0], [0, 3.9, -3.6]]), 10), M.steel);
            ladder.castShadow = true;
            g.add(ladder);
            for (const wz of [-3.2, 1.4, 2.8]) for (const s of [-1, 1]) wheel(s * 1.1, wz, 0.5);
            r = 5.5;
        }
        scene.add(g);
        W.disc(x, z, r, 3.5);
    }

    // the markings of one aircraft stand: curved lead-in lines swept as splines
    function stand(scene, zs, label) {
        const { S, paint } = W.tool, lane = W.L.lane.x;
        for (const s of [-1, 1]) {
            const ribbon = new THREE.Mesh(W.loft([[-0.225, 0], [0.225, 0]], W.curve([[lane, 0.095, zs + s * 27], [lane, 0.095, zs + s * 9], [lane + 26, 0.095, zs + s * 1.6], [313, 0.095, zs]]), 26), W.M.yellow);
            ribbon.receiveShadow = true;
            S(ribbon);
        }
        paint(318.6, zs, 0.6, 9);
        paint(325, zs, 12, 0.45);
        for (const s of [-1, 1]) paint(304, zs + s * 21, 60, 0.35, W.M.red);
        for (const x of [274, 334]) paint(x, zs, 0.35, 42, W.M.red);
        const c = W.canvas(256, 256), g = c.getContext('2d');
        g.fillStyle = '#e0b020';
        g.font = 'bold 170px Arial, sans-serif';
        g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText(label, 128, 150);
        const t = new THREE.CanvasTexture(c);
        t.colorSpace = THREE.SRGBColorSpace;
        const num = new THREE.Mesh(new THREE.PlaneGeometry(7, 7), new THREE.MeshStandardMaterial({ map: t, transparent: true, roughness: 0.8 }));
        num.rotation.set(-R2, 0, Math.PI / 2);
        num.position.set(298, 0.1, zs - 15);
        S(num);
    }

    A.build = function (scene) {
        const { S, paint, flat, box } = W.tool, M = W.M, L = W.L;
        const names = JS.Aircraft ? JS.Aircraft.DEFS.map((d) => d.name) : [];

        // ---- four hangars: the rows face each other across the service apron ----
        // north row: doors face south; south row: doors face north
        hangar(scene, 0, L.hangar.xs[0], L.hangar.northDoor, -1, names[0]);
        hangar(scene, 1, L.hangar.xs[1], L.hangar.northDoor, -1, names[1]);
        hangar(scene, 2, L.hangar.xs[0], L.hangar.southDoor, 1, names[2]);
        hangar(scene, 3, L.hangar.xs[1], L.hangar.southDoor, 1, names[3]);

        // ---- two terminals, with the stands in front of each ----
        if (JS.Terminal) {
            JS.Terminal.build(scene, { x0: L.term.x0, depth: L.term.depth, z0: L.term.t1[0], z1: L.term.t1[1], name: '1', accent: 0x1d5fa8 });
            JS.Terminal.build(scene, { x0: L.term.x0, depth: L.term.depth, z0: L.term.t2[0], z1: L.term.t2[1], name: '2', accent: 0x8a2a22 });
        }
        L.stands.forEach((pair, k) => pair.forEach((zs, t) => stand(scene, zs, String(k + 1) + (t ? 'B' : 'A'))));

        // ---- control tower, fire station with its engine, fuel farm ----
        tower(scene, 96, -430);
        const doorRed = new THREE.MeshStandardMaterial({ color: 0xa8241a, metalness: 0.5, roughness: 0.45 });
        shed(scene, 128, -396, 48, 36, 9, 2.6, 0xe3e6e8, [doorRed, doorRed, doorRed], 'AIRPORT FIRE AND RESCUE');
        vehicle(scene, 'fire', 152, -352 - 14, Math.PI);
        {
            const bund = new THREE.MeshStandardMaterial({ color: 0xb9bab6, roughness: 0.95 });
            flat(288, -416, 64, 48, M.concrete(64, 48), 0.08);
            for (const [x, z, w, d] of [[288, -440, 64, 1], [288, -392, 64, 1], [256, -416, 1, 48], [320, -416, 1, 48]]) S(box(w, 1.4, d, bund, x, 0, z));
            W.solid(255, 321, -441, -391, 2);
            const tankMat = new THREE.MeshStandardMaterial({ color: 0xdadde0, metalness: 0.8, roughness: 0.32 });
            for (let k = 0; k < 3; k++) {
                const tank = new THREE.Mesh(new THREE.CylinderGeometry(7.5, 7.5, 10, 32), tankMat);
                tank.position.set(288, 5.9, -434 + k * 18);
                tank.castShadow = tank.receiveShadow = true;
                S(tank);
                const dome = new THREE.Mesh(new THREE.SphereGeometry(7.5, 32, 10, 0, Math.PI * 2, 0, Math.PI / 2), tankMat);
                dome.position.set(288, 10.9, -434 + k * 18);
                dome.scale.y = 0.25;
                S(dome);
                const ring = new THREE.Mesh(new THREE.TorusGeometry(7.55, 0.12, 6, 40), M.steel);
                ring.rotation.x = R2; ring.position.set(288, 9.6, -434 + k * 18);
                S(ring);
                S(box(1.6, 10, 1.6, M.steel, 280, 0, -434 + k * 18));
                W.disc(288, -434 + k * 18, 8.2, 12);
            }
            // pipes run from the tanks to a pump shed, swept as small profiles
            const pipe = new THREE.Mesh(W.loft([[-0.16, -0.16], [0.16, -0.16], [0.16, 0.16], [-0.16, 0.16]], W.curve([[300, 1.2, -434], [306, 1.2, -416], [306, 1.2, -376], [296, 1.2, -362]]), 16), M.steel);
            pipe.castShadow = true;
            S(pipe);
            shed(scene, 272, -368, 22, 14, 5, 1.2, 0xd6dbe2, [], '');
        }

        // ---- flood-light masts around the apron ----
        const mastMat = new THREE.MeshStandardMaterial({ color: 0xb8bcc2, metalness: 0.7, roughness: 0.4 });
        const headMat = W.glowMat(0xfff4dc, 0.3, 8);
        for (const [x, z] of [[112, 250], [218, 250], [112, -350], [232, -350], [322, -160], [112, 60], [112, -120], [322, 262]]) {
            const m = new THREE.Group();
            m.add(box(0.9, 30, 0.9, mastMat, 0, 0, 0));
            m.add(box(5, 0.9, 1.4, headMat, 0, 30, 0));
            const l = new THREE.PointLight(0xfff0d0, 0, 300, 2);
            l.position.set(0, 29, 0);
            m.add(W.light(l, 340));
            W.tick.push(() => { l.intensity = 1500 * (W.night || 0); });
            m.position.set(x, 0, z);
            S(m);
            W.disc(x, z, 0.9, 31);
        }

        // ---- ground equipment and cones, kept clear of the lines aircraft taxi along ----
        vehicle(scene, 'fuel', 284, -136, 0);                 // the equipment area north of the first stand
        vehicle(scene, 'baggage', 304, -140, R2);
        vehicle(scene, 'belt', 322, -128, 0);
        vehicle(scene, 'stairs', 286, -122, 0);
        vehicle(scene, 'tug', 318, -116, R2);
        vehicle(scene, 'gpu', 328, -146, 0);
        vehicle(scene, 'tug', 232, -160, R2);
        vehicle(scene, 'gpu', 322, 136, 0);
        vehicle(scene, 'belt', 322, -56, 0);
        vehicle(scene, 'stairs', 280, 242, R2);
        vehicle(scene, 'bus', 150, 236, R2);
        {
            const cones = [];
            for (const zs of [].concat(...L.stands)) for (const [dx, dz] of [[-30, -22], [30, -22], [-30, 22], [30, 22], [-22, 0], [24, 0]]) if (W.rnd() < 0.6) cones.push([304 + dx, zs + dz]);
            for (const cx of L.hangar.xs) for (const s of [-1, 1]) for (let k = 0; k < 4; k++) cones.push([cx + s * 31, (s < 0 ? L.hangar.southDoor : L.hangar.northDoor) - s * (6 + k * 9)]);
            const base = W.inst(new THREE.CylinderGeometry(0.3, 0.36, 0.08, 10).translate(0, 0.04, 0), new THREE.MeshStandardMaterial({ color: 0x2a2a2a, roughness: 0.9 }), cones.length);
            const body = W.inst(new THREE.ConeGeometry(0.2, 0.75, 10).translate(0, 0.45, 0), new THREE.MeshStandardMaterial({ color: 0xff5a14, roughness: 0.7 }), cones.length);
            const band = W.inst(new THREE.CylinderGeometry(0.135, 0.165, 0.12, 10).translate(0, 0.48, 0), new THREE.MeshStandardMaterial({ color: 0xf4f4f0, roughness: 0.6, emissive: 0xf4f4f0, emissiveIntensity: 0.15 }), cones.length);
            cones.forEach((c, i) => { W.put(base, i, c[0], 0, c[1], 1, 1, 1); W.put(body, i, c[0], 0, c[1], 1, 1, 1); W.put(band, i, c[0], 0, c[1], 1, 1, 1); });
            [base, body, band].forEach((im) => { S(im); W.finish(im, cones.length); });
            W.glow.push({ mat: band.material, day: 0.15, night: 0.8 });
        }

        // ---- a windsock at each runway end ----
        for (const [x, z] of [[62, 150], [62, -2750]]) {
            S(box(0.2, 8, 0.2, M.steel, x, 0, z));
            const sock = new THREE.Mesh(new THREE.ConeGeometry(0.9, 3.6, 12, 1, true), new THREE.MeshStandardMaterial({ color: 0xff5a1f, side: THREE.DoubleSide, roughness: 0.8 }));
            sock.rotation.z = R2;
            sock.position.set(x, 7.7, z);
            S(sock);
            W.animated.add(sock);
            W.tick.push(() => { sock.rotation.y = Math.sin(performance.now() * 0.0007) * 0.4 + (W.windStrength ? W.windStrength.value * 0.3 : 0); });
            W.disc(x, z, 0.5, 8);
        }

        // ---- lake to the west of the runway ----
        {
            const noise = W.canvas(256, 256), g = noise.getContext('2d');
            g.fillStyle = '#808080'; g.fillRect(0, 0, 256, 256);
            for (let i = 0; i < 900; i++) {
                g.fillStyle = W.rnd() < 0.5 ? '#6a6a6a' : '#969696';
                g.beginPath(); g.arc(W.rnd() * 256, W.rnd() * 256, 6 + W.rnd() * 20, 0, 7); g.fill();
            }
            const wn = W.detailMaps(noise, 3.5);
            wn.normalMap.repeat.set(70, 190);
            const water = new THREE.MeshPhysicalMaterial({ color: 0x1b5666, roughness: 0.06, metalness: 0.0, envMapIntensity: 1.5, normalMap: wn.normalMap, normalScale: new THREE.Vector2(0.45, 0.45), transparent: true, opacity: 0.94 });
            const lake = new THREE.Mesh(new THREE.PlaneGeometry(4600, 14000, 40, 120), water);
            lake.rotation.x = -R2; lake.position.set(-3820, -0.25, -1200); lake.receiveShadow = true;
            S(lake);
            const shore = new THREE.Mesh(new THREE.PlaneGeometry(70, 14000, 1, 120), new THREE.MeshStandardMaterial({ color: 0xcdbb92, roughness: 1 }));
            shore.rotation.x = -R2; shore.position.set(-1505, 0.02, -1200); shore.receiveShadow = true;
            S(shore);
            W.tick.push((dt) => { wn.normalMap.offset.x += dt * 0.012; wn.normalMap.offset.y += dt * 0.007; });
        }

        // ---- trees: belts north of the hangars, along the apron edges, by the fence ----
        const trees = [];
        for (let k = 0; k < 260; k++) trees.push({ x: W.R(104, 330), z: W.R(-520, -460) });
        for (let k = 0; k < 150; k++) trees.push({ x: W.R(104, 330), z: W.R(320, 370) });
        for (let k = 0; k < 120; k++) trees.push({ x: W.R(-135, -60), z: W.R(-2600, 260) });
        W.trees(scene, trees);
    };
})();

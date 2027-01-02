/* terminal.js — the two passenger terminals. Each has a shell whose roof is an
 * arch swept along a gently bowed spline, glass walls with sliding doors that open
 * for you, and a walkable interior: check-in hall, departure boards, a security
 * line you can pass, gate lounges with windows onto the apron, and doors out to it.
 */
(function () {
    'use strict';
    const JS = window.JS;
    const W = JS.World;
    const T = (JS.Terminal = {});
    const R2 = Math.PI / 2;
    const H = 12;                                   // height of the walls

    // the flights listed on a terminal's departure board
    const FLIGHTS = [['JS 204', 'LONDON', 'BOARDING'], ['JS 118', 'PARIS', 'ON TIME'], ['JS 331', 'NEW YORK', 'ON TIME'],
        ['JS 072', 'DUBAI', 'GATE OPEN'], ['JS 516', 'TOKYO', 'ON TIME'], ['JS 290', 'ROME', 'FINAL CALL'], ['JS 643', 'MADRID', 'ON TIME']];
    function boardTexture(name) {
        const c = W.canvas(1024, 320), g = c.getContext('2d');
        g.fillStyle = '#0c1016'; g.fillRect(0, 0, 1024, 320);
        g.fillStyle = '#f2c12e'; g.font = 'bold 38px Consolas, monospace';
        g.fillText('DEPARTURES   TERMINAL ' + name, 28, 48);
        g.font = '26px Consolas, monospace';
        FLIGHTS.forEach((f, i) => {
            const y = 84 + i * 33;
            g.fillStyle = '#e8ecf0'; g.fillText(f[0], 28, y);
            g.fillText(f[1], 180, y);
            g.fillText(String(1 + (i % 3)), 560, y);
            g.fillStyle = f[2] === 'ON TIME' ? '#7fe08a' : '#ffd24a';
            g.fillText(f[2], 650, y);
        });
        const t = new THREE.CanvasTexture(c);
        t.colorSpace = THREE.SRGBColorSpace;
        t.anisotropy = 8;
        return t;
    }

    T.build = function (scene, o) {
        const { S, paint, flat, box } = W.tool, M = W.M, L = W.L;
        const xa = o.x0, xe = o.x0 + o.depth, xc = (xa + xe) / 2, z0 = o.z0, z1 = o.z1, zc = (z0 + z1) / 2, len = z1 - z0;
        const stands = L.stands[Number(o.name) - 1];
        const doorsZ = [zc - len * 0.25, zc, zc + len * 0.25];            // the three landside entrances
        const solid = W.solid, disc = W.disc;

        // ---------- materials ----------
        const wallMat = new THREE.MeshStandardMaterial({ color: 0xe6e8ea, metalness: 0.25, roughness: 0.5 });
        const accent = new THREE.MeshStandardMaterial({ color: o.accent, metalness: 0.45, roughness: 0.4 });
        const frame = new THREE.MeshStandardMaterial({ color: 0x8d949b, metalness: 0.8, roughness: 0.32 });
        const dark = new THREE.MeshStandardMaterial({ color: 0x2a2f35, roughness: 0.7 });
        const deskMat = new THREE.MeshStandardMaterial({ color: 0xeef1f3, roughness: 0.55 });
        const shell = M.white.clone();                                      // tunnels: seen from both sides
        shell.side = THREE.DoubleSide;
        const bandGlass = M.glassDark.clone();
        bandGlass.side = THREE.DoubleSide;
        const seatMat = new THREE.MeshStandardMaterial({ color: 0x3d5a78, roughness: 0.85 });
        const screenMat = W.glowMat(0x9fd4ff, 1.1, 2.6);
        const leaf = new THREE.MeshStandardMaterial({ color: 0x3f7a34, roughness: 0.95, flatShading: true });
        const facade = JS.City.windowTextures();
        const endGlass = new THREE.MeshStandardMaterial({ map: facade.office.map, emissiveMap: facade.office.lit, emissive: 0xffffff, emissiveIntensity: 0.04, roughness: 0.3, metalness: 0.4 });
        JS.City.windowUV(endGlass, 1 / 16, 1 / 14.4);
        W.glow.push({ mat: endGlass, day: 0.04, night: 2.6 });

        // ---------- floor, forecourt ----------
        flat(xc, zc, o.depth + 1, len + 1, W.tiled(M.floor, (o.depth + 1) / 8, (len + 1) / 8), 0.07);
        flat(xe + 15, zc, 30, len + 8, W.tiled(M.paver, 30 / 8, (len + 8) / 8), 0.06);
        flat(xe + 31, zc, 2.4, len + 8, M.paint, 0.065);                   // kerb line

        // ---------- walls: glass curtains with doorways ----------
        // a stretch of glass wall along z, with mullions, between two openings
        const curtain = (x, zs, ze, rotOut) => {
            S(box(0.22, H, ze - zs, M.glass, x, 0, (zs + ze) / 2));
            const n = Math.max(1, Math.round((ze - zs) / 3)), mull = W.inst(W.box, frame, n + 1);
            for (let k = 0; k <= n; k++) W.put(mull, k, x, 0, zs + (ze - zs) * k / n, 0.5, H, 0.2, 0);
            S(mull);
            W.finish(mull, n + 1, false);
            for (const y of [3.5, 7.2, H - 0.4]) S(box(0.45, 0.25, ze - zs, frame, x, y, (zs + ze) / 2));
            S(box(0.6, 0.9, ze - zs, accent, x, H - 0.9, (zs + ze) / 2));     // a coloured cornice
            solid(x - 0.4, x + 0.4, zs, ze, H);
        };
        // two sliding glass leaves in an opening: they part when the player comes near
        const slidingDoor = (x, z, width, label) => {
            const col = solid(x - 0.5, x + 0.5, z - width / 2, z + width / 2, 3.4);
            const leaves = [-1, 1].map((s) => {
                const leafMesh = new THREE.Mesh(new THREE.BoxGeometry(0.12, 3.4, width / 2), M.glass);
                leafMesh.position.set(x, 1.7, z + s * width / 4);
                S(leafMesh);
                W.animated.add(leafMesh);
                return leafMesh;
            });
            S(box(0.7, 0.5, width + 1.2, frame, x, 3.4, z));                 // the track above
            W.doors.push({ x, z, leaves, width, open: 0, col });
            if (label) {
                const sign = W.sign([[label, 1]], 5.6, 0.9, { night: 1.8, size: 0.8, day: 0.5 });
                sign.position.set(x + 0.45, 4.5, z);
                S(sign);
            }
        };
        const segments = (openings, from, to) => {
            const out = [];
            let s = from === undefined ? z0 : from;
            for (const [a, b] of openings) { if (a > s) out.push([s, a]); s = Math.max(s, b); }
            if (s < (to === undefined ? z1 : to)) out.push([s, to === undefined ? z1 : to]);
            return out;
        };
        const east = doorsZ.map((z) => [z - 3, z + 3]);
        for (const [zs, ze] of segments(east)) curtain(xe, zs, ze, 1);
        doorsZ.forEach((z) => slidingDoor(xe, z, 6, 'ENTRANCE'));
        const west = [[z0 + 10 - 2.2, z0 + 10 + 2.2]].concat(stands.map((z) => [z - 2.6, z + 2.6]), [[z1 - 10 - 2.2, z1 - 10 + 2.2]]);
        for (const [zs, ze] of segments(west)) curtain(xa, zs, ze, -1);
        slidingDoor(xa, z0 + 10, 4.4, 'TO APRON');
        slidingDoor(xa, z1 - 10, 4.4, 'TO APRON');
        stands.forEach((z, k) => {                                           // gate portals: shut glass gates with desks
            S(box(0.12, 3.6, 4.4, M.glassDark, xa, 0, z));
            for (const s of [-1, 1]) S(box(0.6, 3.8, 0.5, frame, xa, 0, z + s * 2.45));
            S(box(0.6, 0.5, 5.4, frame, xa, 3.6, z));
            const sign = W.sign([['GATE ' + (k + 1), 1]], 4.2, 1.2, { night: 2, day: 0.5 });
            sign.position.set(xa + 0.5, 4.8, z);
            sign.rotation.y = R2;
            S(sign);
        });
        for (const [z, sense] of [[z0, -1], [z1, 1]]) {                      // end walls with a window band
            const end = new THREE.Mesh(new THREE.BoxGeometry(o.depth, 4.2, 0.6), wallMat);
            end.position.set(xc, 2.1, z + sense * 0.3);
            end.castShadow = true;
            S(end);
            const band = new THREE.Mesh(new THREE.BoxGeometry(o.depth, 4.6, 0.3), endGlass);
            band.position.set(xc, 6.5, z + sense * 0.3);
            S(band);
            S(box(o.depth, H - 8.8, 0.6, wallMat, xc, 8.8, z + sense * 0.3));
            S(box(o.depth + 0.2, 0.9, 0.8, accent, xc, H - 0.9, z + sense * 0.3));
            for (let k = 0; k <= Math.round(o.depth / 3); k++) S(box(0.2, 4.6, 0.5, frame, xa + k * 3, 4.2, z + sense * 0.45));
            solid(xa, xe, Math.min(z, z + sense * 0.6), Math.max(z, z + sense * 0.6), H);
        }

        // sliding doors: they part when the player comes near and close again behind
        if (!W.doorTick) {
            W.doorTick = true;
            W.tick.push((dt, pp) => {
                for (const d of W.doors) {
                    const near = !!pp && Math.hypot(pp.x - d.x, pp.z - d.z) < 6.5;
                    d.open += ((near ? 1 : 0) - d.open) * Math.min(1, dt * (near ? 7 : 3));
                    d.col.open = d.open > 0.6;
                    d.leaves.forEach((leafMesh, i) => {
                        leafMesh.position.z = d.z + (i ? 1 : -1) * (d.width / 4 + d.open * (d.width / 4 + 0.15));
                    });
                }
            });
        }

        // ---------- roof: an arch swept along a bowed spine, a skylight along the crown ----------
        const half = o.depth / 2 + 3, rise = 9;
        const spine = W.curve([[xc, H, z0 - 3], [xc + 4, H, zc], [xc, H, z1 + 3]]);
        const arch = W.arc(half, rise, 28);
        const roof = new THREE.Mesh(W.loft(arch, spine, 48), W.tiled(M.roof, 1 / 8, 1 / 8));
        roof.castShadow = roof.receiveShadow = true;
        S(roof);
        const sky = new THREE.Mesh(W.loft(arch.filter((p) => Math.abs(p[0]) < 5), W.curve([[xc, H + 0.1, z0 + 4], [xc + 4, H + 0.1, zc], [xc, H + 0.1, z1 - 4]]), 48), W.glowMat(0xe6f0ff, 0.7, 0.1));
        sky.material.side = THREE.DoubleSide;
        S(sky);
        for (const s of [-1, 1]) S(box(1.6, 1.3, len + 6, accent, xc + s * half, H - 1.3, zc));   // eaves
        const roofY = (x) => H + rise * (1 - (x / half) * (x / half));
        for (const lx of [-18, -6, 8, 20]) for (const lz of [z0 + 26, z0 + 70, z0 + 114]) {       // rooftop plant
            S(box(5, 1.7, 3, M.steel, xc + lx, roofY(lx) - 0.1, lz));
            const fan = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.1, 0.4, 16), M.dark);
            fan.position.set(xc + lx, roofY(lx) + 1.8, lz);
            S(fan);
        }
        for (const lz of [z0 + 10, z1 - 10]) S(box(0.25, 9, 0.25, M.steel, xc, roofY(0) - 0.3, lz));
        // the gable ends that close the arch, carrying the terminal's name
        const shape = new THREE.Shape();
        shape.moveTo(-half, 0);
        arch.forEach((p) => shape.lineTo(p[0], p[1]));
        shape.lineTo(half, 0);
        for (const [z, sense] of [[z0 - 0.4, -1], [z1 + 0.4, 1]]) {
            const gable = new THREE.Mesh(new THREE.ShapeGeometry(shape), new THREE.MeshStandardMaterial({ color: 0xe6e8ea, metalness: 0.25, roughness: 0.5, side: THREE.DoubleSide }));
            gable.position.set(xc, H, z);
            gable.rotation.y = sense < 0 ? Math.PI : 0;
            gable.castShadow = true;
            S(gable);
            const sign = W.sign([['TERMINAL ' + o.name, 1]], 20, 3.4, { night: 2.4 });
            sign.position.set(xc, H + 2.4, z + sense * 0.1);
            sign.rotation.y = sense < 0 ? Math.PI : 0;
            S(sign);
        }

        // ---------- interior ----------
        for (let k = 1; k < 5; k++) {                                        // columns down the middle
            const c = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, H, 16), wallMat);
            c.position.set(xc, H / 2, z0 + len * k / 5);
            c.castShadow = true;
            S(c);
            disc(xc, z0 + len * k / 5, 0.65, H);
        }
        for (let k = 0; k < 3; k++) {                                        // check-in islands with queue rails
            const zi = z0 + 30 + k * 40, xi = xe - 22;
            S(box(3, 1.1, 14, deskMat, xi, 0, zi));
            S(box(0.3, 2.7, 14, accent, xi + 5, 0, zi));
            for (let m = -2; m <= 2; m++) S(box(0.12, 0.5, 0.9, screenMat, xi + 4.7, 1.9, zi + m * 2.6));
            for (let m = -1; m <= 1; m++) S(box(0.07, 1.0, 0.07, frame, xi - 5, 0, zi + (m + 1) * 3));   // queue rail
            S(box(0.05, 0.05, 6, frame, xi - 5, 0.9, zi + 3));
            solid(xi - 1.5, xi + 1.5, zi - 7, zi + 7, 1.1);
            solid(xi + 4.8, xi + 5.2, zi - 7, zi + 7, 2.7);
        }
        const boardMat = new THREE.MeshStandardMaterial({ map: boardTexture(o.name), emissiveMap: null, emissive: 0xffffff, emissiveIntensity: 1.0, roughness: 0.6 });
        boardMat.emissiveMap = boardMat.map;
        for (const [x, ry] of [[xe - 26.5, R2], [xa + 30, -R2]]) {           // departure boards, one each way
            const b = new THREE.Mesh(new THREE.PlaneGeometry(13, 4.06), boardMat);
            b.position.set(x, 6.4, zc);
            b.rotation.y = ry;
            S(b);
            S(box(13.6, 4.6, 0.3, dark, x + (ry > 0 ? 0.18 : -0.18), 4.1, zc));
        }
        {   // information desk: a half-round counter in the middle of the hall
            const desk = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 3.2, 1.1, 24, 1, false, 0, Math.PI), deskMat);
            desk.position.set(xc + 9, 0.55, zc + 16);
            desk.castShadow = true;
            S(desk);
            const top = new THREE.Mesh(new THREE.CylinderGeometry(3.5, 3.5, 0.08, 24, 1, false, 0, Math.PI), accent);
            top.position.set(xc + 9, 1.14, zc + 16);
            S(top);
            const sign = W.sign([['i  INFORMATION', 1]], 6, 1, { night: 1.6, day: 0.6, size: 0.8 });
            sign.position.set(xc + 9, 3.3, zc + 16);
            S(sign);
            disc(xc + 9, zc + 16, 3.6, 1.2);
        }
        const sx = xa + 26;                                                  // the security line, with two lanes through it
        for (const [a, b] of segments([[zc - 34, zc - 27], [zc + 27, zc + 34]], z0 + 3, z1 - 3)) {
            S(box(0.14, 2.7, b - a, M.glass, sx, 0, (a + b) / 2));
            solid(sx - 0.2, sx + 0.2, a, b, 2.7);
        }
        for (const z of [zc - 30.5, zc + 30.5]) {                            // metal detector arch and x-ray
            for (const s of [-1, 1]) S(box(0.3, 2.3, 0.3, frame, sx, 0, z + s * 0.9));
            S(box(0.3, 0.3, 2.1, frame, sx, 2.3, z));
            S(box(1.3, 1.7, 3.4, M.dark, sx - 0.2, 0, z + 2.6));
            solid(sx - 0.9, sx + 0.5, z + 0.9, z + 4.3, 1.7);
        }
        // gate lounges: rows of seats facing the windows, a desk at each gate
        const seats = [];
        for (const zs of stands) for (let r = 0; r < 4; r++) for (let m = -2; m <= 2; m++) seats.push([xa + 5 + r * 4.2, zs + m * 4.4 - 2.2, R2]);        // facing the windows
        for (const zz of [zc - 46, zc + 46]) for (let m = 0; m < 5; m++) seats.push([xa + 36, zz + (zz < zc ? m : -m) * 4.4, -R2]);                 // in the hall
        const unit = W.inst(new THREE.BoxGeometry(2.0, 0.12, 0.55).translate(0, 0.5, 0), seatMat, seats.length);
        const back = W.inst(new THREE.BoxGeometry(2.0, 0.55, 0.1).translate(0, 0.8, 0.25), seatMat, seats.length);
        const legs = W.inst(new THREE.BoxGeometry(1.7, 0.45, 0.08).translate(0, 0.225, 0), frame, seats.length);
        seats.forEach((p, i) => { for (const im of [unit, back, legs]) W.put(im, i, p[0], 0, p[1], 1, 1, 1, p[2]); });
        [unit, back, legs].forEach((im) => { S(im); W.finish(im, seats.length); });
        stands.forEach((zs, k) => {
            S(box(2.6, 1.1, 5, deskMat, xa + 7, 0, zs - 15));
            S(box(0.2, 2.6, 5, accent, xa + 5.4, 0, zs - 15));
            solid(xa + 5.7, xa + 8.3, zs - 17.5, zs - 12.5, 1.1);
            solid(xa + 5.3, xa + 5.5, zs - 17.5, zs - 12.5, 2.6);
        });
        // shops: kiosks with lit signs
        const kiosk = (x, z, w, d, label, colour) => {
            S(box(w, 3.3, d, new THREE.MeshStandardMaterial({ color: 0xf1f0ec, roughness: 0.7 }), x, 0, z));
            S(box(w + 0.6, 0.5, d + 0.6, new THREE.MeshStandardMaterial({ color: colour, roughness: 0.5 }), x, 3.3, z));
            const sign = W.sign([[label, 1]], Math.min(w, d) * 0.9, 1.2, { night: 2.6, day: 0.7, bg: '#101418', border: '#2a3038', color: colour === 0xd9a516 ? '#ffd24a' : '#ffffff' });
            sign.position.set(x + (x > xc ? -w / 2 - 0.05 : w / 2 + 0.05), 2.5, z);
            sign.rotation.y = x > xc ? -R2 : R2;
            S(sign);
            solid(x - w / 2, x + w / 2, z - d / 2, z + d / 2, 3.3);
        };
        kiosk(xe - 8, z0 + 15, 9, 16, 'CAFE  ESPRESSO', 0x7a4a22);
        kiosk(xe - 8, z1 - 15, 9, 16, 'DUTY FREE', 0x1d5fa8);
        kiosk(xa + 21, z0 + 16, 7, 14, 'NEWS  BOOKS', 0xd9a516);
        kiosk(xa + 21, z1 - 16, 7, 14, 'TRAVEL  ESSENTIALS', 0x2f8a5a);
        for (const [x, z] of [[xc - 8, zc - 18], [xc - 8, zc + 18], [xe - 16, zc - 12], [xe - 16, zc + 12]]) {   // planters
            const pot = new THREE.Mesh(new THREE.CylinderGeometry(1.3, 1.1, 0.7, 16), accent);
            pot.position.set(x, 0.35, z);
            pot.castShadow = true;
            S(pot);
            const bush = new THREE.Mesh(new THREE.IcosahedronGeometry(1.25, 1), leaf);
            bush.position.set(x, 1.5, z);
            bush.scale.y = 1.3;
            bush.castShadow = true;
            S(bush);
            disc(x, z, 1.4, 0.8);
        }
        // hanging wayfinding signs, ceiling light coves and the interior lights
        const way = (text, x, z, ry) => { const s = W.sign([[text, 1]], 7, 1.1, { night: 1.8, day: 0.6, size: 0.8 }); s.position.set(x, 4.3, z); s.rotation.y = ry; S(s); };
        way('CHECK-IN  1 - 3', xe - 30, zc, -R2);
        way('GATES  1 - 3   \u2192', sx + 3, zc, R2);
        way('EXIT  \u2192  APRON', xa + 12, zc, R2);
        const cove = W.glowMat(0xfff4dc, 1.2, 3.2);
        for (const lx of [-14, 0, 14]) S(box(1.2, 0.15, len - 8, cove, xc + lx, H - 0.5, zc));
        for (const lz of [z0 + len / 4, zc, z1 - len / 4]) {
            const l = new THREE.PointLight(0xfff2e0, 210, 55, 2);
            l.position.set(xc, 9.5, lz);
            S(W.light(l, 60));                                     // counted only from nearer than its light itself reaches (55 m), so nothing switches off while still lighting something
        }

        // ---------- landside: a canopy swept in front of the doors, bollards, a totem ----------
        {
            const canopy = new THREE.Mesh(W.loft(W.arc(7.5, 1.3, 12), W.curve([[xe + 9, 5.6, z0 + 16], [xe + 9, 5.6, zc], [xe + 9, 5.6, z1 - 16]]), 24), M.steel);
            canopy.castShadow = true;
            S(canopy);
            for (let k = 0; k < 6; k++) {
                const z = z0 + 18 + k * (len - 36) / 5;
                S(box(0.4, 5.4, 0.4, frame, xe + 12.5, 0, z));
                W.disc(xe + 12.5, z, 0.6, 5.4);
            }
            const fascia = W.sign([['TERMINAL ' + o.name, 1]], 26, 2.0, { night: 2.4 });
            fascia.position.set(xe + 16.6, 5.0, zc);
            fascia.rotation.y = R2;
            S(fascia);
            const totem = W.sign([['TERMINAL ' + o.name, 1.1], [o.name === '1' ? 'HANGARS  1 - 4' : 'CAR PARK  P', 0.7]], 3.2, 5.2, { night: 2 });
            totem.position.set(xe + 27, 2.6, zc + 10);
            totem.rotation.y = R2;
            S(totem);
            const back2 = totem.clone();
            back2.rotation.y = -R2;
            back2.position.x += 0.1;
            S(back2);
            W.solid(xe + 26.6, xe + 27.4, zc + 9.6, zc + 10.4, 5.4);
            const bollards = [];
            for (let z = z0 + 6; z < z1 - 5; z += 3) bollards.push([xe + 21.5, z]);
            const bol = W.inst(new THREE.CylinderGeometry(0.14, 0.16, 1.0, 10).translate(0, 0.5, 0), M.steel, bollards.length);
            bollards.forEach((b, i) => W.put(bol, i, b[0], 0, b[1], 1, 1, 1));
            S(bol);
            W.finish(bol, bollards.length);
        }

        // ---------- airside: jet bridges swept from the gates out to the stands ----------
        stands.forEach((zs) => {
            const path = W.curve([[xa - 2, 5.3, zs - 9], [xa - 15, 5.0, zs - 8.4], [322, 4.4, zs - 5.4], [317, 4.1, zs - 3.9]]);
            // an octagonal tunnel section, listed so that its faces point outward
            const oct = [[-1.45, -1.2], [-1.45, 1.2], [0, 1.45], [1.45, 1.2], [1.45, -1.2], [0, -1.45], [-1.45, -1.2]];
            const tunnel = new THREE.Mesh(W.loft(oct, path, 30), shell);
            tunnel.castShadow = true;
            S(tunnel);
            for (const s of [-1, 1]) {                                       // a window band down each side
                S(new THREE.Mesh(W.loft([[s * 1.47, -0.45], [s * 1.47, 0.55]], path, 30), bandGlass));
            }
            const head = new THREE.Mesh(new THREE.CylinderGeometry(2.4, 2.4, 3.2, 20), M.white);
            head.position.set(xa - 1.6, 4.2, zs - 9);
            head.castShadow = true;
            S(head);
            S(box(2.6, 2.9, 2.6, M.white, 318, 2.7, zs - 3.9));              // the cab at the aircraft door
            S(box(0.4, 3.6, 0.4, frame, xa - 15, 0, zs - 8.4));              // its support
            S(box(2.2, 0.5, 1.2, M.dark, xa - 15, 0, zs - 8.4));
            W.disc(xa - 15, zs - 8.4, 0.6, 3.6);
        });
    };
})();

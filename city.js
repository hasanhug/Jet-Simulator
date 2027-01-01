/* city.js — the procedural city east of the airport: streets with lane markings,
 * crossings, lights and signals; glass towers, offices, apartments and shops with
 * rooftop plant; parks and trees that move in the wind; car parks; a building
 * site with a crane; traffic; and chimney smoke.
 */
(function () {
    'use strict';
    const JS = window.JS, W = JS.World;
    const C = (JS.City = {});
    const R2 = Math.PI / 2;
    let seed = 77123;
    const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
    const R = (a, b) => a + rnd() * (b - a);
    const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
    function grain(g, w, h, n, colors, a) {
        for (let i = 0; i < n; i++) {
            g.fillStyle = pick(colors);
            g.globalAlpha = a * (0.3 + rnd() * 0.7);
            g.fillRect(rnd() * w, rnd() * h, 1 + rnd() * 2, 1 + rnd() * 2);
        }
        g.globalAlpha = 1;
    }

    // ---------- facade textures: colour map plus a map of which windows are lit ----------
    const FACADE = { glass: '#566577', office: '#cbc6bb', home: '#b5765f' };
    const WIN = { glass: [4, 6, 56, 52], office: [10, 12, 44, 34], home: [15, 13, 34, 31] }; // x, y, w, h in a unit cell (of 64)
    C.windowTextures = () => {
        const out = {};
        const T = 512, k = T / 256;                     // 2K-class facade detail
        for (const kind of Object.keys(FACADE)) {
            const c = W.canvas(T, T), g = c.getContext('2d'), e = W.canvas(T, T), ge = e.getContext('2d');
            g.scale(k, k); ge.scale(k, k);
            g.fillStyle = FACADE[kind]; g.fillRect(0, 0, 256, 256);
            grain(g, 256, 256, kind === 'glass' ? 2600 : 9000, ['rgba(255,255,255,1)', 'rgba(0,0,0,1)'], kind === 'glass' ? 0.05 : 0.13);
            if (kind === 'home') {                      // brick courses
                g.fillStyle = 'rgba(70,35,28,0.28)';
                for (let y = 0; y < 256; y += 6) g.fillRect(0, y, 256, 1);
            }
            ge.fillStyle = '#000'; ge.fillRect(0, 0, 256, 256);
            const [wx, wy, ww, wh] = WIN[kind];
            for (let r = 0; r < 4; r++) {
                for (let col = 0; col < 4; col++) {
                    const x = col * 64 + wx, y = r * 64 + wy;
                    const shade = 18 + Math.floor(rnd() * 26);
                    g.fillStyle = `rgb(${shade},${shade + 8},${shade + 18})`;
                    g.fillRect(x, y, ww, wh);
                    g.fillStyle = 'rgba(255,255,255,0.18)'; g.fillRect(x, y, ww, 2);       // sill highlight
                    g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(x, y + wh - 2, ww, 2);
                    if (rnd() < (kind === 'glass' ? 0.4 : 0.55)) {
                        ge.fillStyle = pick(['#ffd9a0', '#ffe9c8', '#cfe6ff', '#fff3dd']);
                        ge.fillRect(x, y, ww, wh);
                    }
                }
            }
            out[kind] = { map: W.tex(c), lit: W.tex(e) };
        }
        return out;
    };

    // Window rows that keep their real size on every building: the UVs come from
    // the instance's own metres instead of the unit box's 0..1 coordinates.
    C.windowUV = (mat, u, v) => {
        mat.onBeforeCompile = (sh) => {
            sh.vertexShader = 'varying float vRoofN;\n' + sh.vertexShader.replace('#include <uv_vertex>', [
                'vRoofN = abs(normal.y);',
                '#ifdef USE_INSTANCING',
                'vec3 jsS = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));',
                '#else',
                'vec3 jsS = vec3(1.0);',
                '#endif',
                'float jsU = abs(normal.x) > 0.5 ? position.z * jsS.z : position.x * jsS.x;',
                'vec2 jsUV = vRoofN > 0.5 ? vec2(0.002) : vec2(jsU * ' + u.toFixed(5) + ', position.y * jsS.y * ' + v.toFixed(5) + ');',
                '#ifdef USE_MAP', 'vMapUv = jsUV;', '#endif',
                '#ifdef USE_EMISSIVEMAP', 'vEmissiveMapUv = jsUV;', '#endif'
            ].join('\n'));
            sh.fragmentShader = 'varying float vRoofN;\n' + sh.fragmentShader.replace('#include <emissivemap_fragment>',
                'totalEmissiveRadiance *= (1.0 - step(0.5, vRoofN));\n#include <emissivemap_fragment>');
        };
        mat.customProgramCacheKey = () => 'winuv' + u + '_' + v;
    };

    // one 164 m tile of the street grid. Each edge carries half of a 24 m street,
    // so neighbouring tiles join into full streets centred on the block edges.
    C.roadTexture = () => {
        const S = 2048, m = S / 164, c = W.canvas(S, S), g = c.getContext('2d');   // 2K: about 8 cm per pixel
        g.fillStyle = '#b7b8b2'; g.fillRect(0, 0, S, S);                      // pavement
        grain(g, S, S, 9000, ['rgba(255,255,255,1)', 'rgba(0,0,0,1)'], 0.09);
        g.strokeStyle = 'rgba(80,80,76,0.3)'; g.lineWidth = 1;
        for (let k = 14; k < 152; k += 2) {                                  // paving joints
            g.beginPath(); g.moveTo(k * m, 12 * m); g.lineTo(k * m, 152 * m); g.stroke();
            g.beginPath(); g.moveTo(12 * m, k * m); g.lineTo(152 * m, k * m); g.stroke();
        }
        const street = (x, y, w, h) => {
            g.fillStyle = '#33363a'; g.fillRect(x, y, w, h);
            g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip();
            grain(g, S, S, 2600, ['rgba(255,255,255,1)', 'rgba(0,0,0,1)'], 0.12);
            g.restore();
        };
        for (const a of [0, 152]) {                                          // street halves on all four edges
            street(0, a * m, S, 12 * m); street(a * m, 0, 12 * m, S);
        }
        g.fillStyle = '#d8d8d2';                                              // kerbs round the block
        g.fillRect(0, 12 * m - 2, S, 3); g.fillRect(0, 152 * m - 1, S, 3);
        g.fillRect(12 * m - 2, 0, 3, S); g.fillRect(152 * m - 1, 0, 3, S);
        g.fillStyle = '#e6e4dc';
        for (let k = 26; k < 138; k += 6) {                                  // centre dashes, split across the tile edges
            g.fillRect(k * m, 0, 3 * m, 1.2); g.fillRect(k * m, S - 1.2, 3 * m, 1.2);
            g.fillRect(0, k * m, 1.2, 3 * m); g.fillRect(S - 1.2, k * m, 1.2, 3 * m);
        }
        for (const a of [0, 152]) {                                          // crossings beside each corner
            for (let k = 1.4; k < 11; k += 1.6) {
                g.fillRect(14 * m, (a + k) * m, 6 * m, 0.8 * m); g.fillRect(144 * m, (a + k) * m, 6 * m, 0.8 * m);
                g.fillRect((a + k) * m, 14 * m, 0.8 * m, 6 * m); g.fillRect((a + k) * m, 144 * m, 0.8 * m, 6 * m);
            }
            // stop lines for the approaching lane (traffic keeps right)
            g.fillRect(21 * m, (a + 6.4) * m, 0.9 * m, 5 * m); g.fillRect(141 * m, (a + 0.6) * m, 0.9 * m, 5 * m);
            g.fillRect((a + 6.4) * m, 21 * m, 5 * m, 0.9 * m); g.fillRect((a + 0.6) * m, 141 * m, 5 * m, 0.9 * m);
        }
        return c;
    };
    // a plain road strip: asphalt with a dashed centre line down its length
    C.roadStripTexture = () => {
        const c = W.canvas(64, 256), g = c.getContext('2d');
        g.fillStyle = '#33363a'; g.fillRect(0, 0, 64, 256);
        grain(g, 64, 256, 900, ['rgba(255,255,255,1)', 'rgba(0,0,0,1)'], 0.12);
        g.fillStyle = '#d8d8d2'; g.fillRect(0, 0, 2, 256); g.fillRect(62, 0, 2, 256);
        g.fillStyle = '#e4e4de'; g.fillRect(31, 0, 2, 110);
        return c;
    };

    // ---------- the city ----------
    const X0 = 640, Z0 = -1500, P = 164, B = 140, NX = 12, NZ = 18;
    const DOWN = { x: 1760, z: -80 };

    C.build = function (scene) {
        const S = (m) => { scene.add(m); return m; };
        const inst = (geo, mat, items, shadows) => {
            const im = new THREE.InstancedMesh(geo, mat, Math.max(1, items.length));
            items.forEach((it, i) => W.put(im, i, it.x, it.y || 0, it.z, it.sx || 1, it.sy || 1, it.sz || 1, it.ry || 0, it.color));
            S(im);
            return W.finish(im, items.length, shadows);
        };

        // streets and pavings
        const cityRoadMat = new THREE.MeshStandardMaterial({ map: W.tex(C.roadTexture(), NX, NZ), roughness: 0.92, metalness: 0.0 });
        W.wet.push({ mat: cityRoadMat, dry: 0.92, wet: 0.34 });
        const roads = new THREE.Mesh(new THREE.PlaneGeometry(NX * P, NZ * P, NX, NZ), cityRoadMat);
        roads.name = 'cityRoads';
        roads.rotation.x = -R2; roads.position.set(X0 + NX * P / 2, 0.08, Z0 + NZ * P / 2); roads.receiveShadow = true;
        S(roads);

        // blocks
        const lists = { glass: [], office: [], home: [] }, roofs = [], antennas = [], awnings = [], trees = [], bushes = [];
        const parks = [], lots = [];
        let site = null;
        for (let i = 0; i < NX; i++) {
            for (let j = 0; j < NZ; j++) {
                const bx = X0 + i * P + 12, bz = Z0 + j * P + 12, cx = bx + B / 2, cz = bz + B / 2;
                const d = Math.hypot(cx - DOWN.x, cz - DOWN.z), r = rnd();
                if (i === 7 && j === 5) { site = { cx, cz }; continue; }
                if (d > 520 && r < 0.10) { parks.push({ cx, cz }); continue; }
                if (d > 520 && r < 0.15) { lots.push({ cx, cz }); continue; }
                const add = (kind, x, z, w, dd, h, ry) => {
                    lists[kind].push({ x, z, sx: w, sy: h, sz: dd, ry: ry || 0, color: new THREE.Color().setHSL(rnd(), 0.03, R(0.82, 1.08)).getHex() });
                    const n = 1 + Math.floor(rnd() * 3);
                    for (let k = 0; k < n; k++) roofs.push({ x: x + R(-w * 0.3, w * 0.3), y: h, z: z + R(-dd * 0.3, dd * 0.3), sx: R(2, 5), sy: R(1.2, 3.2), sz: R(2, 5), color: 0x9aa0a6 });
                    if (h > 60 && rnd() < 0.6) antennas.push({ x, y: h, z, sx: 0.5, sy: R(8, 18), sz: 0.5, color: 0xc8ccd2 });
                };
                if (d < 440) {                                                   // downtown: one glass tower a block
                    const w = R(54, 68), dd = R(54, 68);
                    add('glass', cx, cz, w, dd, R(110, 170) + (1 - d / 440) * 90);
                } else if (d < 900) {                                             // offices and apartments
                    for (const [qx, qz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
                        if (rnd() < 0.12) continue;
                        const kind = rnd() < 0.6 ? 'office' : 'home';
                        add(kind, cx + qx * 34 + R(-3, 3), cz + qz * 34 + R(-3, 3), R(34, 48), R(34, 48), R(24, 70), 0);
                    }
                } else {                                                        // neighbourhoods: homes and local shops
                    for (const [qx, qz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
                        if (rnd() < 0.2) { bushes.push({ x: cx + qx * 34, z: cz + qz * 34 }); continue; }
                        const kind = rnd() < 0.75 ? 'home' : 'office';
                        const x = cx + qx * 34 + R(-4, 4), z = cz + qz * 34 + R(-4, 4), w = R(28, 42), dd = R(28, 42);
                        add(kind, x, z, w, dd, R(9, 26), 0);
                        if (rnd() < 0.5) awnings.push({ x: x + R(-0.3, 0.3) * w, y: 3.4, z: z + dd / 2 + 0.4, sx: R(6, 12), sy: 1.3, sz: 0.3, color: new THREE.Color().setHSL(rnd(), 0.8, 0.55).getHex() });
                    }
                }
            }
        }

        const win = C.windowTextures();
        const facade = (kind, u, v, rough, metal) => {
            const m = new THREE.MeshStandardMaterial({
                map: win[kind].map, emissiveMap: win[kind].lit, emissive: 0xffffff, emissiveIntensity: 0.04,
                roughness: rough, metalness: metal, envMapIntensity: 1.0
            });
            W.glow.push({ mat: m, day: 0.04, night: kind === 'glass' ? 2.8 : 3.0 });
            C.windowUV(m, u, v);
            return m;
        };
        inst(W.box, facade('glass', 1 / 13.2, 1 / 15.2, 0.12, 0.7), lists.glass);
        inst(W.box, facade('office', 1 / 16, 1 / 14.4, 0.7, 0.1), lists.office);
        inst(W.box, facade('home', 1 / 18, 1 / 12, 0.9, 0.0), lists.home);
        inst(W.box, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, metalness: 0.5 }), roofs);
        inst(W.box, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.4, metalness: 0.8 }), antennas, false);
        const awnMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 0.1, roughness: 0.6, side: THREE.DoubleSide });
        awnMat.onBeforeCompile = (sh) => {   // signs glow in their own colour
            sh.fragmentShader = sh.fragmentShader.replace('vec3 totalEmissiveRadiance = emissive;',
                '#ifdef USE_INSTANCING_COLOR\nvec3 totalEmissiveRadiance = emissive * vColor;\n#else\nvec3 totalEmissiveRadiance = emissive;\n#endif');
        };
        awnMat.customProgramCacheKey = () => 'awning';
        W.glow.push({ mat: awnMat, day: 0.1, night: 3.6 });
        inst(W.box, awnMat, awnings, false);
        W.colliders.push(...[...lists.glass, ...lists.office, ...lists.home].map((b) => ({ minX: b.x - b.sx / 2, maxX: b.x + b.sx / 2, minZ: b.z - b.sz / 2, maxZ: b.z + b.sz / 2 })));

        // parks: lawn, gravel paths, trees, bushes
        const lawnMat = new THREE.MeshStandardMaterial({ map: W.tex(W.grassCanvas, 8), roughness: 1 });
        const pathMat = new THREE.MeshStandardMaterial({ color: 0xcdbd9a, roughness: 1 });
        const flat = (mat, x, z, w, d, y) => {
            const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d, 2, 2), mat);
            m.rotation.x = -R2; m.position.set(x, y || 0.11, z); m.receiveShadow = true;
            return S(m);
        };
        for (const p of parks) {
            flat(lawnMat, p.cx, p.cz, B, B, 0.11);
            flat(pathMat, p.cx, p.cz, 4, B - 4); flat(pathMat, p.cx, p.cz, B - 4, 4);
            for (let k = 0; k < 22; k++) {
                const x = p.cx + R(-62, 62), z = p.cz + R(-62, 62);
                if (Math.abs(x - p.cx) < 4 || Math.abs(z - p.cz) < 4) continue;
                (rnd() < 0.75 ? trees : bushes).push({ x, z });
            }
        }
        // car parks: bays, lamps and parked cars
        const parked = [];
        const bayTex = (() => {
            const c = W.canvas(128, 128), g = c.getContext('2d');
            g.fillStyle = '#2f3236'; g.fillRect(0, 0, 128, 128);
            grain(g, 128, 128, 700, ['rgba(255,255,255,1)', 'rgba(0,0,0,1)'], 0.1);
            g.fillStyle = '#dcdcD6';
            for (let x = 0; x <= 128; x += 32) g.fillRect(x - 1, 0, 2, 44);
            for (let x = 0; x <= 128; x += 32) g.fillRect(x - 1, 84, 2, 44);
            return W.tex(c, 8, 8);
        })();
        const bayMat = new THREE.MeshStandardMaterial({ map: bayTex, roughness: 0.9 });
        W.wet.push({ mat: bayMat, dry: 0.9, wet: 0.35 });
        for (const l of lots) {
            flat(bayMat, l.cx, l.cz, B, B, 0.11);
            for (let k = 0; k < 26; k++) {
                if (rnd() < 0.35) continue;
                parked.push({ x: l.cx + R(-60, 60), z: l.cz + (Math.floor(rnd() * 8) - 4) * 15.4 + 3.6, ry: 0 });
            }
        }

        // building site: fenced dirt, concrete frame, stacked materials, a tower crane
        if (site) {
            const dirt = new THREE.MeshStandardMaterial({ color: 0x7a6448, roughness: 1 });
            flat(dirt, site.cx, site.cz, B, B, 0.13);
            const concrete = new THREE.MeshStandardMaterial({ map: W.tex(W.concreteCanvas, 6, 6), color: 0xb9bab6, roughness: 0.9 });
            inst(W.box, concrete, Array.from({ length: 7 }, (_, f) => ({ x: site.cx - 30, y: f * 3.4, z: site.cz + 20, sx: 44, sy: 0.5, sz: 30 }))); // frame so far
            inst(W.box, concrete, Array.from({ length: 24 }, (_, k) => ({ x: site.cx - 50 + (k % 6) * 8, z: site.cz + 6 + Math.floor(k / 6) * 9.3, sx: 0.7, sy: 24, sz: 0.7 })));
            const yellowM = new THREE.MeshStandardMaterial({ color: 0xf0b41c, metalness: 0.4, roughness: 0.5 });
            const crane = new THREE.Group();
            const add = (w, h, d, x, y, z, mat) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat || yellowM); m.position.set(x, y, z); m.castShadow = true; crane.add(m); return m; };
            add(7, 1.6, 7, 0, 0.8, 0); add(1.8, 62, 1.8, 0, 32.6, 0); add(3.2, 2.6, 3.2, 0, 64.8, 0, new THREE.MeshStandardMaterial({ color: 0x26303a, metalness: 0.6, roughness: 0.3 }));
            add(52, 1.5, 1.5, 26, 66.6, 0); add(16, 1.5, 1.5, -8, 66.6, 0); add(4, 3, 3.4, -14, 64.6, 0, concrete);
            add(0.1, 22, 0.1, 44, 55, 0, null); add(2.4, 1.2, 2.4, 44, 43.4, 0, null);
            crane.position.set(site.cx + 50, 0, site.cz - 45);
            S(crane);
            W.tick.push((dt) => { crane.rotation.y = Math.sin(performance.now() * 0.00008) * 2.2; });
            inst(W.box, new THREE.MeshStandardMaterial({ color: 0xc9a46a, roughness: 1 }), [{ x: site.cx + 52, z: site.cz + 44, sx: 14, sy: 3, sz: 10 }, { x: site.cx + 34, z: site.cz + 48, sx: 10, sy: 2.2, sz: 8 }]);
            const fence = new THREE.MeshStandardMaterial({ color: 0x3f78b8, metalness: 0.5, roughness: 0.5 });
            for (const [x, z, w, d] of [[site.cx, site.cz - 68, B, 0.3], [site.cx, site.cz + 68, B, 0.3], [site.cx - 68, site.cz, 0.3, B], [site.cx + 68, site.cz, 0.3, B]]) inst(W.box, fence, [{ x, z, sx: w, sy: 2.2, sz: d }], false);
            W.colliders.push({ x: site.cx + 50, z: site.cz - 45, r: 6 }, { minX: site.cx - 52, maxX: site.cx - 8, minZ: site.cz + 5, maxZ: site.cz + 35 });
        }

        // green belt between the airport and the city, plus street trees
        for (let k = 0; k < 300; k++) {
            const x = R(442, 614), z = R(-300, 1200);                 // east of the fuel farm and hangars
            if (Math.abs(z - 215) < 17 || Math.hypot(x - 470, z - 215) < 15) continue;   // keep the access road and fountain clear
            trees.push({ x, z });
        }
        for (let i = 0; i <= NX; i++) for (let z = Z0 + 30; z < Z0 + NZ * P; z += 46) if (rnd() < 0.5) trees.push({ x: X0 + i * P + (rnd() < 0.5 ? -14.5 : 14.5), z: z + R(-4, 4) });
        const trunkGeo = new THREE.CylinderGeometry(0.22, 0.34, 3, 7).translate(0, 1.5, 0);
        const crownGeo = new THREE.IcosahedronGeometry(1, 1);
        const treeItems = trees.map((t) => ({ ...t, sx: R(2, 3.6), sy: R(2.4, 4.2), sz: R(2, 3.6), ry: rnd() * 6.28, color: new THREE.Color().setHSL(R(0.22, 0.34), R(0.35, 0.55), R(0.22, 0.36)).getHex() }));
        const bushItems = bushes.map((b) => ({ ...b, sx: R(1, 1.8), sy: R(0.8, 1.3), sz: R(1, 1.8), ry: rnd() * 6.28, color: new THREE.Color().setHSL(R(0.25, 0.33), 0.45, R(0.2, 0.3)).getHex() }));
        inst(trunkGeo, new THREE.MeshStandardMaterial({ color: 0x5a4330, roughness: 1 }), treeItems);
        const leafMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, flatShading: true });
        leafMat.onBeforeCompile = (sh) => {        // wind: the higher the branch, the more it moves
            sh.uniforms.uTime = W.windTime = { value: 0 };
            sh.uniforms.uWind = W.windStrength = { value: 1 };
            sh.vertexShader = 'uniform float uTime; uniform float uWind;\n' + sh.vertexShader.replace('#include <begin_vertex>', [
                'vec3 transformed = vec3(position);',
                '#ifdef USE_INSTANCING',
                'float jsPhase = instanceMatrix[3][0] * 0.21 + instanceMatrix[3][2] * 0.17;',
                '#else', 'float jsPhase = 0.0;', '#endif',
                'float jsLift = max(0.0, position.y + 0.6);',
                'transformed.x += (sin(uTime * 1.7 + jsPhase) * 0.07 + sin(uTime * 3.9 + jsPhase * 1.3) * 0.02) * jsLift * uWind;',
                'transformed.z += cos(uTime * 1.3 + jsPhase * 0.7) * 0.05 * jsLift * uWind;'
            ].join('\n'));
        };
        leafMat.customProgramCacheKey = () => 'wind';
        const crowns = inst(crownGeo, leafMat, treeItems.map((t) => ({ ...t, y: 2.6 + t.sy * 0.55 })));
        inst(crownGeo, leafMat, bushItems.map((b) => ({ ...b, y: b.sy * 0.35 })));
        W.tick.push((dt) => { if (W.windTime) W.windTime.value += dt; });

        // street lights with pools of light
        const poles = [], heads = [], pools = [];
        for (let i = 0; i <= NX; i++) for (let k = 0, z = Z0 + 34; z < Z0 + NZ * P - 20; z += 40, k++) {
            const s = k % 2 ? 13.2 : -13.2;                                     // alternate sides; the arm points at the road
            poles.push({ x: X0 + i * P + s, z, sx: 1, sy: 9, sz: 1, ry: s > 0 ? R2 : -R2 });
            heads.push({ x: X0 + i * P + s * 0.82, y: 8.9, z, sx: 1, sy: 1, sz: 1, ry: 0 });
            pools.push({ x: X0 + i * P + s * 0.45, z, sx: 1, sz: 1, ry: 0 });
        }
        for (let j = 0; j <= NZ; j++) for (let k = 0, x = X0 + 34; x < X0 + NX * P - 20; x += 40, k++) {
            const s = k % 2 ? 13.2 : -13.2;
            poles.push({ x, z: Z0 + j * P + s, sx: 1, sy: 9, sz: 1, ry: s > 0 ? 0 : Math.PI });
            heads.push({ x, y: 8.9, z: Z0 + j * P + s * 0.82, sx: 1, sy: 1, sz: 1, ry: 0 });
            pools.push({ x, z: Z0 + j * P + s * 0.45, sx: 1, sz: 1, ry: 0 });
        }
        const poleGeo = (() => {   // post with an arm reaching 1.8 m over the road (toward -Z before turning)
            const post = new THREE.CylinderGeometry(0.09, 0.14, 9, 8).translate(0, 4.5, 0);
            const arm = new THREE.BoxGeometry(0.12, 0.12, 2.0).translate(0, 8.9, -0.9);
            return mergeGeos([post, arm]);
        })();
        inst(poleGeo, new THREE.MeshStandardMaterial({ color: 0x9ea4aa, metalness: 0.8, roughness: 0.35 }), poles, false);
        const headGeo = new THREE.BoxGeometry(0.7, 0.16, 0.34);
        inst(headGeo, W.glowMat(0xffe9b8, 0.15, 9), heads, false);
        const poolMat = new THREE.MeshBasicMaterial({ color: 0xffd9a0, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, map: softDisc() });
        const poolMesh = inst(new THREE.PlaneGeometry(22, 22).rotateX(-R2), poolMat, pools.map((p) => ({ ...p, y: 0.12 })), false);
        poolMesh.renderOrder = 2;
        W.tick.push(() => { poolMat.opacity = 0.3 * (W.night || 0); });

        // traffic signals: group A controls the north-south streets, group B the
        // east-west ones; each alternates green against the other's red
        const sigPoles = [], sigRedA = [], sigGrnA = [], sigRedB = [], sigGrnB = [];
        for (let i = 0; i <= NX; i++) for (let j = 0; j <= NZ; j++) {
            const x = X0 + i * P, z = Z0 + j * P;
            for (const [sx, sz, ns] of [[-1, -1, 1], [1, 1, 1], [-1, 1, 0], [1, -1, 0]]) {
                sigPoles.push({ x: x + sx * 13.4, z: z + sz * 13.4, sx: 1, sy: 5.6, sz: 1, ry: ns ? (sz > 0 ? Math.PI : 0) : (sx > 0 ? -R2 : R2) });
                const lampAt = { y: 0, sx: 1, sy: 1, sz: 1, ry: 0, x: x + sx * 13.4 - sx * 0.32, z: z + sz * 13.4 - sz * 0.32 };
                (ns ? sigRedA : sigRedB).push({ ...lampAt, y: 5.25 });
                (ns ? sigGrnA : sigGrnB).push({ ...lampAt, y: 4.75 });
            }
        }
        inst(new THREE.CylinderGeometry(0.08, 0.12, 5.6, 8).translate(0, 2.8, 0), new THREE.MeshStandardMaterial({ color: 0x3a3f44, metalness: 0.6, roughness: 0.45 }), sigPoles, false);
        inst(new THREE.BoxGeometry(0.36, 1.0, 0.3), new THREE.MeshStandardMaterial({ color: 0x1b1d20, roughness: 0.6 }), sigPoles.map((p) => ({ x: p.x, y: 4.5, z: p.z, sx: 1, sy: 1, sz: 1, ry: p.ry })), false);
        // street name plates on each signal post, lit faintly so they read after dark
        const plateMat = new THREE.MeshStandardMaterial({ color: 0x1d6b3a, emissive: 0x2a8a4a, emissiveIntensity: 0.05, roughness: 0.5 });
        W.glow.push({ mat: plateMat, day: 0.05, night: 0.5 });
        inst(W.box, plateMat, sigPoles.map((p) => ({ x: p.x, y: 3.3, z: p.z, sx: 0.07, sy: 0.5, sz: 2.2, ry: p.ry })), false);
        const lampGeo = new THREE.SphereGeometry(0.13, 8, 6);
        const redA = inst(lampGeo, W.glowMat(0xff2a1a, 1.2, 7), sigRedA, false);
        const grnA = inst(lampGeo, W.glowMat(0x22ff66, 1.0, 7), sigGrnA, false);
        const redB = inst(lampGeo, W.glowMat(0xff2a1a, 1.2, 7), sigRedB, false);
        const grnB = inst(lampGeo, W.glowMat(0x22ff66, 1.0, 7), sigGrnB, false);
        W.tick.push(() => {
            const aGreen = Math.floor(performance.now() / 14000) % 2 === 0;
            grnA.visible = redB.visible = aGreen;
            grnB.visible = redA.visible = !aGreen;
        });

        // traffic: cars driving the streets, parked cars, headlights after dark
        const carCols = [0xd9dbdd, 0x1c1f24, 0x8f959c, 0x9b1c1c, 0x1d3f73, 0x2f6b3a, 0xc9c2b0, 0xd08a1e];
        const lanes = [];
        for (let i = 1; i < NX; i += 2) for (const s of [-1, 1]) lanes.push({ ax: 'z', fixed: X0 + i * P + s * 3.2, dir: s > 0 ? -1 : 1, lo: Z0 + 10, hi: Z0 + NZ * P - 10 });
        for (let j = 1; j < NZ; j += 2) for (const s of [-1, 1]) lanes.push({ ax: 'x', fixed: Z0 + j * P + s * 3.2, dir: s > 0 ? 1 : -1, lo: X0 + 10, hi: X0 + NX * P - 10 });
        const moving = [];
        for (const l of lanes) for (let k = 0; k < 3; k++) moving.push({ lane: l, at: R(l.lo, l.hi), v: R(9, 15) * l.dir, color: pick(carCols) });
        const carBody = new THREE.BoxGeometry(1.8, 1.05, 4.4).translate(0, 0.72, 0);
        const carTop = new THREE.BoxGeometry(1.6, 0.62, 2.3).translate(0, 1.5, 0.15);
        const carMat = new THREE.MeshPhysicalMaterial({ color: 0xffffff, metalness: 0.7, roughness: 0.28, clearcoat: 1.0, clearcoatRoughness: 0.12 });
        const glass = new THREE.MeshPhysicalMaterial({ color: 0x10161c, metalness: 0.6, roughness: 0.08 });
        const nCars = moving.length + parked.length;
        const bodies = S(new THREE.InstancedMesh(carBody, carMat, nCars)), tops = S(new THREE.InstancedMesh(carTop, glass, nCars));
        const headGeoL = new THREE.BoxGeometry(1.5, 0.18, 0.1).translate(0, 0.72, -2.2), tailGeoL = new THREE.BoxGeometry(1.5, 0.16, 0.1).translate(0, 0.78, 2.2);
        const headMat = new THREE.MeshStandardMaterial({ color: 0x2a2a2a, emissive: 0xfff4dc, emissiveIntensity: 0.4, roughness: 0.4 });
        const tailMat = new THREE.MeshStandardMaterial({ color: 0x2a0808, emissive: 0xff2a1a, emissiveIntensity: 0.5, roughness: 0.4 });
        const lampsF = S(new THREE.InstancedMesh(headGeoL, headMat, nCars)), lampsR = S(new THREE.InstancedMesh(tailGeoL, tailMat, nCars));
        const place = (i, x, z, ry, color) => {
            W.put(bodies, i, x, 0, z, 1, 1, 1, ry, color);
            W.put(tops, i, x, 0, z, 1, 1, 1, ry);
            W.put(lampsF, i, x, 0, z, 1, 1, 1, ry); W.put(lampsR, i, x, 0, z, 1, 1, 1, ry);
        };
        W.tick.push((dt) => {
            moving.forEach((c, i) => {
                c.at += c.v * dt;
                if (c.at > c.lane.hi) c.at = c.lane.lo; else if (c.at < c.lane.lo) c.at = c.lane.hi;
                const ry = c.lane.ax === 'z' ? (c.dir < 0 ? 0 : Math.PI) : (c.dir > 0 ? -R2 : R2);
                place(i, c.lane.ax === 'z' ? c.lane.fixed : c.at, c.lane.ax === 'z' ? c.at : c.lane.fixed, ry, c.color);
            });
            [bodies, tops, lampsF, lampsR].forEach((m) => { m.instanceMatrix.needsUpdate = true; });
        });
        parked.forEach((p, k) => place(moving.length + k, p.x, p.z, p.ry || 0, pick(carCols)));
        [bodies, tops].forEach((m) => { m.castShadow = true; W.finish(m, nCars); });
        [lampsF, lampsR].forEach((m) => W.finish(m, nCars, false));
        W.tick.push(() => { const on = (W.night || 0) > 0.25 ? 1 : 0.25; headMat.emissiveIntensity = 0.4 + 8.6 * on; tailMat.emissiveIntensity = 0.5 + 4.5 * on; });

        // industry on the northern edge: two chimneys with smoke
        const ix = X0 + 10 * P + 82, iz = Z0 + 16 * P + 82;
        const hall = new THREE.MeshStandardMaterial({ map: W.tex(W.metalCanvas, 12, 2), color: 0xc4c8cc, metalness: 0.5, roughness: 0.5 });
        inst(W.box, hall, [{ x: ix, z: iz, sx: 110, sy: 18, sz: 90 }]);
        const bandMat = new THREE.MeshStandardMaterial({ color: 0xdadde0, roughness: 0.6 }), redMat = new THREE.MeshStandardMaterial({ color: 0xc23b2e, roughness: 0.6 });
        for (const dx of [-34, 10]) {
            for (let b = 0; b < 6; b++) {
                const seg = new THREE.Mesh(new THREE.CylinderGeometry(2.4 - b * 0.15, 2.6 - b * 0.15, 11, 16), b % 2 ? redMat : bandMat);
                seg.position.set(ix + dx, 18 + 5.5 + b * 11, iz - 30); seg.castShadow = true; S(seg);
            }
            W.colliders.push({ x: ix + dx, z: iz - 30, r: 3.2 });
        }
        W.colliders.push({ minX: ix - 55, maxX: ix + 55, minZ: iz - 45, maxZ: iz + 45 });
        const SN = 90, spos = new Float32Array(SN * 3), svel = new Float32Array(SN * 3), slife = new Float32Array(SN);
        const sgeo = new THREE.BufferGeometry(); sgeo.setAttribute('position', new THREE.BufferAttribute(spos, 3));
        const smoke = new THREE.Points(sgeo, new THREE.PointsMaterial({ map: softDisc(), color: 0xd7dade, size: 16, transparent: true, opacity: 0.22, depthWrite: false }));
        smoke.frustumCulled = false; S(smoke);
        for (let i = 0; i < SN; i++) slife[i] = rnd() * 9;
        W.tick.push((dt) => {
            for (let i = 0; i < SN; i++) {
                slife[i] -= dt;
                if (slife[i] <= 0) {
                    slife[i] = 7 + rnd() * 5;
                    const dx = rnd() < 0.5 ? -34 : 10;
                    spos[i * 3] = ix + dx; spos[i * 3 + 1] = 85; spos[i * 3 + 2] = iz - 30;
                    svel[i * 3] = 1.6; svel[i * 3 + 1] = 3.2 + rnd() * 1.6; svel[i * 3 + 2] = 0.6;
                }
                spos[i * 3] += svel[i * 3] * dt; spos[i * 3 + 1] += svel[i * 3 + 1] * dt; spos[i * 3 + 2] += svel[i * 3 + 2] * dt;
            }
            sgeo.attributes.position.needsUpdate = true;
        });

        // puddles on roads and the apron: dark, mirror-smooth patches that appear in rain
        const pudMat = new THREE.MeshPhysicalMaterial({ color: 0x0b1014, roughness: 0.02, metalness: 0.0, envMapIntensity: 2.2, transparent: true, opacity: 0, alphaMap: softDisc(), depthWrite: false });
        const pudGeo = new THREE.CircleGeometry(1, 20).rotateX(-R2);
        const puds = [];
        for (let k = 0; k < 70; k++) {
            const inCity = rnd() < 0.6;
            puds.push({ x: inCity ? X0 + Math.round(R(0, NX)) * P + R(-9, 9) : R(100, 335), z: inCity ? Z0 + R(0, NZ * P) : R(-280, 100), sx: R(2.5, 7), sz: R(1.6, 4.5), ry: rnd() * 6.28 });
        }
        const pudMesh = inst(pudGeo, pudMat, puds.map((p) => ({ ...p, y: 0.11 })), false);
        pudMesh.renderOrder = 1;
        W.tick.push(() => { pudMesh.visible = (W.wetness || 0) > 0.05; pudMat.opacity = 0.75 * (W.wetness || 0); });
    };

    // small helpers used above
    function softDisc() {
        if (C._disc) return C._disc;
        const c = W.canvas(64, 64), g = c.getContext('2d');
        const gr = g.createRadialGradient(32, 32, 2, 32, 32, 32);
        gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.55, 'rgba(255,255,255,0.45)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
        C._disc = new THREE.CanvasTexture(c);
        return C._disc;
    }
    function mergeGeos(list) {   // minimal merge for non-indexed twins: build one BufferGeometry from position/normal
        const pos = [], nor = [];
        for (const g of list) {
            const n = g.toNonIndexed();
            pos.push(...n.attributes.position.array); nor.push(...n.attributes.normal.array);
        }
        const out = new THREE.BufferGeometry();
        out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
        return out;
    }
})();

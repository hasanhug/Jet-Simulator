/* city.js — the city: the supplied model (city_model_large.glb), placed beside the
 * airport, with suburbs, woodland and moving traffic around it so that it is the
 * centre of a town rather than a block alone in a field.
 *
 * The model arrives as about 1,400 objects made of some 12,000 pieces; those are
 * combined into one mesh per material, and every solid part's own bounds become the
 * walls the walking player cannot pass.
 */
(function () {
    'use strict';
    const JS = window.JS;
    const W = JS.World;
    const C = (JS.City = {});
    const R2 = Math.PI / 2;

    // the model's own grid: 7 blocks of 68.3 m across its 478 m
    const P = 68.3, HALF = 239;
    const CX = 900, CZ = 0;                                  // where the model's centre stands

    // materials the player walks on rather than into, and parts too small to block
    const GROUND = /^(Asphalt|Sidewalk|Grass|Water|DeepWater|Sand|Paint|YellowPaint|Leaf|Leaf2|Trunk)$/;
    const TRIVIAL = /^(Trim|Tyre|CarGlass|HeadLamp|TailLamp|LampGlow|SigRed|SigAmber|SigGreen)$/;

    let seed = 77123;
    const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
    const R = (a, b) => a + rnd() * (b - a);

    // a matching night texture: the window panes of a facade atlas glow warm, a
    // different set in each pane, and the frames stay dark
    function litWindows(map) {
        const img = map && map.image;
        if (!img || !img.width) return null;
        const w = img.width, h = img.height, c = W.canvas(w, h), g = c.getContext('2d');
        g.drawImage(img, 0, 0);
        const src = g.getImageData(0, 0, w, h), out = g.createImageData(w, h);
        const cell = Math.round(w / 9);                                  // about half a window pane
        const hash = (cx, cy) => { const s = Math.sin(cx * 127.1 + cy * 311.7) * 43758.5453; return s - Math.floor(s); };
        for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
                const i = (y * w + x) * 4, r = src.data[i], gr = src.data[i + 1], b = src.data[i + 2];
                const pane = b > r + 24 || (r > 200 && gr > 185 && b > 140 && r - b > 30);   // glass, or an already-lit pane
                if (!pane) continue;
                const alreadyLit = r > 200 && r - b > 30;
                const level = alreadyLit ? 1 : hash(Math.floor(x / cell), Math.floor(y / cell)) < 0.34 ? 0.5 + 0.5 * hash(Math.floor(y / cell) + 7, Math.floor(x / cell)) : 0;
                out.data[i] = 255 * level; out.data[i + 1] = 214 * level; out.data[i + 2] = 150 * level; out.data[i + 3] = 255;
            }
        }
        g.putImageData(out, 0, 0);
        const t = new THREE.CanvasTexture(c);
        t.colorSpace = THREE.SRGBColorSpace;
        t.flipY = map.flipY;                                             // laid out exactly like the facade texture
        t.wrapS = t.wrapT = map.wrapS;
        return t;
    }

    // keep only the boxes that are not inside another (a tower has hundreds of parts)
    function outermost(boxes) {
        const out = [];
        for (const b of boxes) {
            let inside = false;
            for (const o of boxes) {
                if (o === b) continue;
                if (o[0] <= b[0] + 0.01 && o[1] <= b[1] + 0.01 && o[2] >= b[2] - 0.01 && o[3] >= b[3] - 0.01) { inside = true; break; }
            }
            if (!inside) out.push(b);
        }
        return out;
    }

    // ---------- textures shared with the airport ----------
    function grain(g, w, h, n, colors, a) {
        for (let i = 0; i < n; i++) {
            g.fillStyle = colors[Math.floor(rnd() * colors.length)];
            g.globalAlpha = a * (0.3 + rnd() * 0.7);
            g.fillRect(rnd() * w, rnd() * h, 1 + rnd() * 2, 1 + rnd() * 2);
        }
        g.globalAlpha = 1;
    }
    const FACADE = { glass: '#566577', office: '#cbc6bb', home: '#b5765f' };
    const WIN = { glass: [4, 6, 56, 52], office: [10, 12, 44, 34], home: [15, 13, 34, 31] };
    C.windowTextures = () => {
        const out = {};
        const T = 512, k = T / 256;
        for (const kind of Object.keys(FACADE)) {
            const c = W.canvas(T, T), g = c.getContext('2d'), e = W.canvas(T, T), ge = e.getContext('2d');
            g.scale(k, k); ge.scale(k, k);
            g.fillStyle = FACADE[kind]; g.fillRect(0, 0, 256, 256);
            grain(g, 256, 256, kind === 'glass' ? 2600 : 9000, ['rgba(255,255,255,1)', 'rgba(0,0,0,1)'], kind === 'glass' ? 0.05 : 0.13);
            if (kind === 'home') { g.fillStyle = 'rgba(70,35,28,0.28)'; for (let y = 0; y < 256; y += 6) g.fillRect(0, y, 256, 1); }
            ge.fillStyle = '#000'; ge.fillRect(0, 0, 256, 256);
            const [wx, wy, ww, wh] = WIN[kind];
            for (let r = 0; r < 4; r++) {
                for (let col = 0; col < 4; col++) {
                    const x = col * 64 + wx, y = r * 64 + wy;
                    const shade = 18 + Math.floor(rnd() * 26);
                    g.fillStyle = `rgb(${shade},${shade + 8},${shade + 18})`;
                    g.fillRect(x, y, ww, wh);
                    g.fillStyle = 'rgba(255,255,255,0.18)'; g.fillRect(x, y, ww, 2);
                    g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(x, y + wh - 2, ww, 2);
                    if (rnd() < (kind === 'glass' ? 0.4 : 0.55)) { ge.fillStyle = ['#ffd9a0', '#ffe9c8', '#cfe6ff', '#fff3dd'][Math.floor(rnd() * 4)]; ge.fillRect(x, y, ww, wh); }
                }
            }
            out[kind] = { map: W.tex(c), lit: W.tex(e) };
        }
        return out;
    };
    // window rows that keep their real size on every building: the UVs come from the
    // building's own metres instead of the unit box's 0..1 coordinates
    C.windowUV = (mat, u, v) => {
        mat.onBeforeCompile = (sh) => {
            sh.vertexShader = 'varying float vRoofN;\n' + sh.vertexShader.replace('#include <uv_vertex>', [
                'vRoofN = abs(normal.y);',
                '#ifdef USE_INSTANCING',
                'vec3 jsS = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));',
                '#else', 'vec3 jsS = vec3(1.0);', '#endif',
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
    // a plain road strip: asphalt with a dashed centre line down its length (one dash per tile)
    C.roadStripTexture = () => {
        const c = W.canvas(64, 256), g = c.getContext('2d');
        g.fillStyle = '#33363a'; g.fillRect(0, 0, 64, 256);
        grain(g, 64, 256, 900, ['rgba(255,255,255,1)', 'rgba(0,0,0,1)'], 0.12);
        g.fillStyle = '#d8d8d2'; g.fillRect(0, 0, 2, 256); g.fillRect(62, 0, 2, 256);
        g.fillStyle = '#e4e4de'; g.fillRect(31, 0, 2, 110);
        return c;
    };
    // one tile of the street grid outside the model: a 12 m street along two edges
    // (which join into full streets between tiles), narrow pavements beside them, and
    // gardens everywhere else
    C.roadTexture = () => {
        const S = 2048, m = S / P, c = W.canvas(S, S), g = c.getContext('2d');
        g.fillStyle = '#71964c'; g.fillRect(0, 0, S, S);
        for (let i = 0; i < 420; i++) {                                    // uneven lawn
            g.fillStyle = rnd() < 0.5 ? 'rgba(140,176,96,0.26)' : 'rgba(78,118,54,0.26)';
            g.beginPath(); g.ellipse(rnd() * S, rnd() * S, 20 + rnd() * 90, 14 + rnd() * 60, rnd() * 3, 0, 7); g.fill();
        }
        grain(g, S, S, 14000, ['rgba(255,255,255,1)', 'rgba(0,0,0,1)'], 0.06);
        const pave = (x, y, w, h) => {
            g.fillStyle = '#b7b8b2'; g.fillRect(x, y, w, h);
            g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip();
            grain(g, S, S, 900, ['rgba(255,255,255,1)', 'rgba(0,0,0,1)'], 0.09);
            g.restore();
        };
        pave(0, 6 * m, S, 3.5 * m); pave(0, (P - 9.5) * m, S, 3.5 * m);
        pave(6 * m, 0, 3.5 * m, S); pave((P - 9.5) * m, 0, 3.5 * m, S);
        g.strokeStyle = 'rgba(80,80,76,0.3)'; g.lineWidth = 1;
        for (let k = 7; k < P - 6; k += 2) {
            g.beginPath(); g.moveTo(k * m, 6 * m); g.lineTo(k * m, 9.5 * m); g.stroke();
            g.beginPath(); g.moveTo(k * m, (P - 9.5) * m); g.lineTo(k * m, (P - 6) * m); g.stroke();
            g.beginPath(); g.moveTo(6 * m, k * m); g.lineTo(9.5 * m, k * m); g.stroke();
            g.beginPath(); g.moveTo((P - 9.5) * m, k * m); g.lineTo((P - 6) * m, k * m); g.stroke();
        }
        const street = (x, y, w, h) => {
            g.fillStyle = '#33363a'; g.fillRect(x, y, w, h);
            g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip();
            grain(g, S, S, 2600, ['rgba(255,255,255,1)', 'rgba(0,0,0,1)'], 0.1);
            g.restore();
        };
        for (const a of [0, P - 6]) { street(0, a * m, S, 6 * m); street(a * m, 0, 6 * m, S); }
        g.fillStyle = '#d8d8d2';
        g.fillRect(0, 6 * m - 2, S, 3); g.fillRect(0, (P - 6) * m - 1, S, 3);
        g.fillRect(6 * m - 2, 0, 3, S); g.fillRect((P - 6) * m - 1, 0, 3, S);
        g.fillStyle = '#e4e4de';
        for (let k = 12; k < P - 12; k += 5) {
            g.fillRect(k * m, 0, 2.6 * m, 1.2); g.fillRect(k * m, S - 1.2, 2.6 * m, 1.2);
            g.fillRect(0, k * m, 1.2, 2.6 * m); g.fillRect(S - 1.2, k * m, 2.4, 2.6 * m);
        }
        for (const a of [0, P - 6]) {
            for (let k = 1; k < 5.2; k += 1.1) {                           // crossings beside each corner
                g.fillRect(7.6 * m, (a + k) * m, 4.4 * m, 0.55 * m); g.fillRect((P - 12) * m, (a + k) * m, 4.4 * m, 0.55 * m);
                g.fillRect((a + k) * m, 7.6 * m, 0.55 * m, 4.4 * m); g.fillRect((a + k) * m, (P - 12) * m, 0.55 * m, 4.4 * m);
            }
        }
        return c;
    };

    let root = null;                     // the model
    let walls = [];                      // solid bounds in the model's own coordinates: [minX, minZ, maxX, maxZ, top]
    let placed = null;
    const modelMats = {};                // the model's materials by name, for the suburbs to share its look

    C.build = function (scene) {
        return new Promise((resolve) => {
            if (!window.EMBEDDED_CITY || !window.GLTFLoader) { console.error('City model missing'); resolve(false); return; }
            new GLTFLoader().load(window.EMBEDDED_CITY, (gltf) => {
                try {
                    root = gltf.scene;
                    root.updateMatrixWorld(true);
                    let pieces = 0, tris = 0;
                    const box = new THREE.Box3(), boxes = [], mats = new Set();
                    root.traverse((o) => {
                        if (!o.isMesh) return;
                        pieces++;
                        tris += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3;
                        mats.add(o.material);
                        modelMats[o.material.name] = o.material;
                        box.setFromObject(o);
                        const h = box.max.y - box.min.y, name = o.material.name || '';
                        if (h > 1.4 && box.max.y > 1.4 && !GROUND.test(name) && !TRIVIAL.test(name)) boxes.push([box.min.x, box.min.z, box.max.x, box.max.z, box.max.y]);
                    });
                    walls = outermost(boxes);
                    const saved = W.bake(root);                           // one mesh per material
                    for (const m of mats) {
                        m.envMapIntensity = 1.0;
                        if (/^Glass/.test(m.name || '')) {
                            const lit = litWindows(m.map);
                            if (lit) { m.emissiveMap = lit; m.emissive = new THREE.Color(0xffffff); m.emissiveIntensity = 0; W.glow.push({ mat: m, day: 0, night: 1.0 }); }
                        }
                        if (/LampGlow|HeadLamp/.test(m.name || '')) W.glow.push({ mat: m, day: m.emissiveIntensity, night: m.emissiveIntensity * 2.5 });
                    }
                    root.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
                    scene.add(root);
                    C.stats = { pieces, triangles: Math.round(tris), materials: mats.size, combined: saved, walls: walls.length };
                    if (placed) C.place(placed.x, placed.z, placed.rot);
                    try { C.outskirts(scene); } catch (e) { console.error('Could not build the suburbs', e); }
                    resolve(true);
                } catch (e) { console.error('Could not set up the city', e); resolve(false); }
            }, undefined, (e) => { console.error('Could not load the city', e); resolve(false); });
        });
    };

    // stand the model at (x, z), turned by rot radians, and line its walls up with it
    C.place = function (x, z, rot) {
        placed = { x, z, rot };
        if (!root) return;
        root.position.set(x, 0, z);
        root.rotation.y = rot;
        if (C.colliders) for (const c of C.colliders) W.colliders.splice(W.colliders.indexOf(c), 1);
        C.colliders = [];
        const c = Math.cos(rot), s = Math.sin(rot);
        for (const w of walls) {
            const xs = [], zs = [];
            for (const [px, pz] of [[w[0], w[1]], [w[2], w[1]], [w[0], w[3]], [w[2], w[3]]]) { xs.push(px * c + pz * s + x); zs.push(-px * s + pz * c + z); }
            const col = { minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs), top: Math.min(w[4], 40) };
            W.colliders.push(col);
            C.colliders.push(col);
        }
    };

    // ---------- the suburbs: the model's grid carried outward ----------
    // Low houses with pitched roofs, apartment slabs and shops with the model's own
    // facade textures, parks, trees, street lights and traffic, thinning into
    // woodland towards the edge. All instanced.
    C.outskirts = function (scene) {
        const S = (m) => { scene.add(m); return m; };
        const { S: S2, flat, box } = W.tool, M = W.M;
        // The grid: tile boundaries at x = CX ± HALF + k·P, z = CZ ± HALF + k·P, the
        // model's own. The town thins into woodland with distance from the centre,
        // and keeps clear of the airport and of the runway's approaches.
        const x0 = CX - HALF, z0 = CZ - HALF;                               // the model's north-west corner
        const K = { x0: -25, x1: 28, z0: -54, z1: 46 };
        const west = (k) => x0 + k * P, north = (k) => z0 + k * P;
        const isModel = (i, j) => i >= 0 && i < 7 && j >= 0 && j < 7;
        const allowed = (i, j) => {
            const x = west(i) + P / 2, z = north(j) + P / 2;
            if (x < 420) return false;                                      // the runway's clear zone
            if (x < 600 && z > -3150 && z < 450) return false;              // the airport
            return true;
        };
        // first pass: which tiles are built on and which are woodland
        const town = new Set(), wood = new Set(), tiles = [];
        for (let i = K.x0; i < K.x1; i++) for (let j = K.z0; j < K.z1; j++) {
            if (isModel(i, j) || !allowed(i, j) || (i === -1 && j >= 0 && j < 7)) continue;
            tiles.push(i + ',' + j);
            const far = Math.hypot(west(i) + P / 2 - CX, north(j) + P / 2 - CZ);
            if (rnd() < Math.min(1, Math.max(0, (far - 430) / 780)) * 0.96) wood.add(i + ',' + j); else town.add(i + ',' + j);
        }
        // streets, pavements and gardens: one merged surface with a whole texture tile per block
        const roadMat = new THREE.MeshStandardMaterial({ map: W.tex(C.roadTexture(), 1, 1), roughness: 0.92 });
        W.wet.push({ mat: roadMat, dry: 0.92, wet: 0.34 });
        const groundGeo = window.mergeGeometries([...town].map((k) => {
            const [i, j] = k.split(',').map(Number);
            return new THREE.PlaneGeometry(P, P).rotateX(-R2).translate(west(i) + P / 2, 0.045, north(j) + P / 2);
        }), false);
        if (groundGeo) { const g = new THREE.Mesh(groundGeo, roadMat); g.receiveShadow = true; S(g); }
        // west of the model, between it and the airport: a boulevard park with the access road through it
        flat(west(-0.5), CZ, P, 2 * HALF, new THREE.MeshStandardMaterial({ map: W.tex(W.grassTile(), 2, 14), roughness: 1 }), 0.04);

        // street lights (posts already 9 m tall) and traffic signals, only where tiles are built on
        const poles = [], heads = [], sigP = [], sigR = [], sigG = [];
        for (const key of town) {
            const [i, j] = key.split(',').map(Number);
            const x = west(i), z = north(j), s = (i + j) % 2 ? 8.2 : -8.2;
            poles.push({ x: x + P * 0.5, z: z + s, sx: 1, sy: 1, sz: 1, ry: s > 0 ? 0 : Math.PI });
            heads.push({ x: x + P * 0.5, y: 8.9, z: z + s * 0.8, sx: 1, sy: 1, sz: 1 });
            if (town.has((i - 1) + ',' + j) || town.has(i + ',' + (j - 1))) {
                for (const sgn of [-1, 1]) {
                    sigP.push({ x: x + sgn * 7.6, z: z + sgn * 7.6, sx: 1, sy: 1, sz: 1 });
                    const lamp = { x: x + sgn * 7.6 - sgn * 0.3, y: 4.9, z: z + sgn * 7.6 - sgn * 0.3, sx: 1, sy: 1, sz: 1 };
                    sigR.push(lamp);
                    sigG.push({ ...lamp, y: 4.3 });
                }
            }
        }
        const inst = (geo, mat, items, shadows) => {
            const im = W.inst(geo, mat, items.length);
            items.forEach((it, k) => W.put(im, k, it.x, it.y || 0, it.z, it.sx, it.sy, it.sz, it.ry, it.color));
            S(im);
            return W.finish(im, items.length, shadows);
        };
        inst(new THREE.CylinderGeometry(0.09, 0.13, 9, 7).translate(0, 4.5, 0).toNonIndexed(), M.steel, poles, false);
        inst(new THREE.BoxGeometry(0.9, 0.2, 0.4), W.glowMat(0xffe9b8, 0.25, 8), heads, false);
        inst(new THREE.CylinderGeometry(0.07, 0.1, 5.2, 7).translate(0, 2.6, 0), new THREE.MeshStandardMaterial({ color: 0x3a3f44, metalness: 0.6, roughness: 0.45 }), sigP, false);
        inst(new THREE.BoxGeometry(0.32, 0.9, 0.28), M.dark, sigP.map((p) => ({ x: p.x, y: 4.05, z: p.z, sx: 1, sy: 1, sz: 1 })), false);
        const lampGeo = new THREE.SphereGeometry(0.12, 8, 6);
        const red = inst(lampGeo, W.glowMat(0xff2a1a, 1.1, 6), sigR, false), green = inst(lampGeo, W.glowMat(0x22ff66, 0.8, 6), sigG, false);
        W.tick.push(() => { const a = Math.floor(performance.now() / 14000) % 2 === 0; red.visible = a; green.visible = !a; });

        // suburbs share the model's facade atlases, with window rows kept to real size
        const facadeMat = (name, cellW, cellH) => {
            const src = modelMats[name];
            if (!src || !src.map) return null;
            const m = new THREE.MeshStandardMaterial({ map: src.map, roughness: src.roughness, metalness: 0.05, emissive: 0xffffff, emissiveIntensity: 0 });
            const lit = litWindows(src.map);
            if (lit) { m.emissiveMap = lit; W.glow.push({ mat: m, day: 0, night: 1.0 }); }
            C.windowUV(m, 1 / (4 * cellW), 1 / (4 * cellH));
            return m;
        };
        const facades = [['Brick', 3.4, 3.1], ['BrickBrown', 3.4, 3.1], ['Stucco', 3.6, 3.2], ['White', 3.6, 3.2], ['Concrete', 3.8, 3.3], ['Yellow', 3.6, 3.2], ['SageGreen', 3.6, 3.2], ['Terracotta', 3.4, 3.1], ['Shops', 4.2, 3.6], ['GlassTeal', 3.0, 3.3], ['GlassBronze', 3.0, 3.3]]
            .map(([n, a, b]) => facadeMat(n, a, b)).filter(Boolean);
        if (!facades.length) return;
        // houses: plain walls coloured per house, pitched roofs coloured per house
        const houseMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85 });
        const roofShape = new THREE.Shape();
        roofShape.moveTo(-0.5, 0); roofShape.lineTo(0, 0.42); roofShape.lineTo(0.5, 0); roofShape.lineTo(-0.5, 0);
        const roofGeo = (() => {                                              // a pitched roof as a prism: a triangle swept along its ridge
            const g = W.loft([[-0.55, 0], [0, 0.42], [0.55, 0]], W.curve([[0, 0, -0.55], [0, 0, 0], [0, 0, 0.55]]), 1);
            g.computeVertexNormals();
            return g;
        })();
        const roofMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, side: THREE.DoubleSide });
        const byFacade = facades.map(() => []);
        const houses = [], roofs = [], trees = [], woodTrees = [], cars = [];
        // the box a turned building occupies, so the player cannot walk through it
        const slabSolid = (x, z, w, d, ry, top) => {
            const c = Math.abs(Math.cos(ry)), s = Math.abs(Math.sin(ry));
            W.solid(x - (c * w + s * d) / 2 - 0.2, x + (c * w + s * d) / 2 + 0.2, z - (s * w + c * d) / 2 - 0.2, z + (s * w + c * d) / 2 + 0.2, top);
        };
        const treeAt = (x, z) => { if (rnd() < 0.8) trees.push({ x: x + R(-2, 2), z: z + R(-2, 2) }); };
        const parkLawn = () => new THREE.MeshStandardMaterial({ map: W.tex(W.grassTile(), 3, 3), color: 0xd2e8c4, roughness: 1 });
        for (const key of tiles) {
            const [i, j] = key.split(',').map(Number);
            const bx = west(i) + 7.5, bz = north(j) + 7.5, bs = P - 15;       // the buildable inside of the tile
            const cx = bx + bs / 2, cz = bz + bs / 2;
            if (wood.has(key)) {                                               // woodland: trees only, sparser far out
                const n = Math.hypot(cx - CX, cz - CZ) > 1500 ? 5 : 12;
                for (let k = 0; k < n; k++) woodTrees.push({ x: bx + R(-7, bs + 7), z: bz + R(-7, bs + 7) });
                continue;
            }
            const r = rnd();
            if (r < 0.09) {                                                   // a park
                flat(cx, cz, bs - 3, bs - 3, parkLawn(), 0.06);
                flat(cx, cz, 3, bs - 4, M.paver, 0.07);
                for (let k = 0; k < 14; k++) trees.push({ x: bx + R(3, bs - 3), z: bz + R(3, bs - 3) });
                continue;
            }
            if (r < 0.26) {                                                   // apartment slabs or an office block
                const f = Math.floor(rnd() * facades.length), h = R(12, 15) + (rnd() < 0.3 ? R(6, 15) : 0);
                const w = R(28, 40), d = R(11, 16), x = cx + R(-6, 6), z = cz + (rnd() < 0.5 ? 11 : -11), ry = rnd() < 0.5 ? 0 : R2;
                byFacade[f].push({ x, z, sx: w, sy: h, sz: d, ry });
                slabSolid(x, z, w, d, ry, h);
                for (let k = 0; k < 4; k++) treeAt(bx + R(4, bs - 4), bz + R(4, bs - 4));
                continue;
            }
            if (r < 0.4) {                                                    // shops with a car park
                byFacade[8 % facades.length].push({ x: bx + bs - 7, z: cz, sx: 12, sy: 4.4, sz: bs - 8, ry: 0 });
                slabSolid(bx + bs - 7, cz, 12, bs - 8, 0, 4.4);
                for (let k = 0; k < 7; k++) { const z = bz + 6 + k * 7.4; for (const dz of [0, 5]) if (rnd() < 0.6) cars.push({ x: bx + 10 + dz, z, ry: dz ? R2 : -R2 }); }
                flat(bx + 7, cz, 14, bs - 8, M.asphalt(14, bs - 8), 0.055);
                continue;
            }
            // houses along the edges of the block, gardens between them
            const n = 4 + Math.floor(rnd() * 3);
            for (let k = 0; k < n; k++) {
                const side = k % 4, t = (k + 0.5) / n;
                const x = side < 2 ? bx + 8 + t * (bs - 16) : (side === 2 ? bx + 8 : bx + bs - 8), z = side < 2 ? (side === 0 ? bz + 8 : bz + bs - 8) : bz + 8 + t * (bs - 16);
                const w = R(9, 13), d = R(8, 11), h = R(5, 7.5), ry = side < 2 ? 0 : R2;
                houses.push({ x, z, sx: w, sy: h, sz: d, ry, color: new THREE.Color().setHSL(R(0.07, 0.13), R(0.1, 0.35), R(0.62, 0.86)).getHex() });
                roofs.push({ x, y: h, z, sx: w + 0.4, sy: Math.min(w, d) + 0.4, sz: d + 0.4, ry, color: new THREE.Color().setHSL(R(0.02, 0.08), R(0.35, 0.6), R(0.22, 0.4)).getHex() });
                slabSolid(x, z, w, d, ry, h);
                if (rnd() < 0.8) treeAt(x + (side < 2 ? R(-6, 6) : (side === 2 ? -9 : 9)), z + (side < 2 ? (side === 0 ? 9 : -9) : R(-6, 6)));   // a garden tree
                if (rnd() < 0.7) { const px = x + (side < 2 ? R(-3, 3) : (side === 2 ? -7.5 : 7.5)), pz = z + (side < 2 ? (side === 0 ? 7.5 : -7.5) : R(-3, 3)); cars.push({ x: px, z: pz, ry }); }
            }
            for (let k = 0; k < 3; k++) treeAt(cx + R(-10, 10), cz + R(-10, 10));
        }
        byFacade.forEach((items, f) => { if (items.length) inst(W.box, facades[f], items); });
        inst(W.box, houseMat, houses);
        inst(roofGeo, roofMat, roofs);
        if (cars.length) {
            const body = W.inst(new THREE.BoxGeometry(4.3, 1.3, 1.8).translate(0, 0.85, 0), new THREE.MeshPhysicalMaterial({ color: 0xffffff, metalness: 0.7, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.1 }), cars.length);
            const top = W.inst(new THREE.BoxGeometry(2.2, 0.6, 1.6).translate(-0.1, 1.75, 0), M.glassDark, cars.length);
            const cols = [0xd9dbdd, 0x1c1f24, 0x8f959c, 0x9b1c1c, 0x1d3f73, 0xc9c2b0, 0xd08a1e];
            cars.forEach((c, k) => { W.put(body, k, c.x, 0, c.z, 1, 1, 1, c.ry, cols[Math.floor(rnd() * cols.length)]); W.put(top, k, c.x, 0, c.z, 1, 1, 1, c.ry); });
            S(body); S(top);
            W.finish(body, cars.length); W.finish(top, cars.length, false);
        }
        // traffic runs along the streets between built-up tiles, wrapping at the town's edge
        const moving = [];
        const extent = { x: [Infinity, -Infinity], z: [Infinity, -Infinity] };
        for (const key of town) {
            const [i, j] = key.split(',').map(Number);
            extent.x = [Math.min(extent.x[0], west(i)), Math.max(extent.x[1], west(i + 1))];
            extent.z = [Math.min(extent.z[0], north(j)), Math.max(extent.z[1], north(j + 1))];
            if (town.has((i - 1) + ',' + j)) for (const s of [-1, 1]) if (rnd() < 0.5) moving.push({ ax: 'z', fixed: west(i) + s * 2.6, dir: s > 0 ? -1 : 1, at: R(north(j) + 10, north(j + 1) - 10), v: R(9, 14) });
            if (town.has(i + ',' + (j - 1))) for (const s of [-1, 1]) if (rnd() < 0.5) moving.push({ ax: 'x', fixed: north(j) + s * 2.6, dir: s > 0 ? 1 : -1, at: R(west(i) + 10, west(i + 1) - 10), v: R(9, 14) });
        }
        if (moving.length) {
            const body = W.inst(new THREE.BoxGeometry(1.8, 1.3, 4.3).translate(0, 0.85, 0), new THREE.MeshPhysicalMaterial({ color: 0xffffff, metalness: 0.7, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.1 }), moving.length);
            const top = W.inst(new THREE.BoxGeometry(1.6, 0.6, 2.2).translate(0, 1.75, 0.1), M.glassDark, moving.length);
            const cols = [0xd9dbdd, 0x1c1f24, 0x8f959c, 0x9b1c1c, 0x1d3f73, 0xc9c2b0, 0xd08a1e];
            moving.forEach((c, k) => { c.color = cols[Math.floor(rnd() * cols.length)]; });
            const lo = { z: extent.z[0] + 10, x: extent.x[0] + 10 }, hi = { z: extent.z[1] - 10, x: extent.x[1] - 10 };
            W.tick.push((dt) => {
                moving.forEach((c, k) => {
                    c.at += c.v * c.dir * dt;
                    if (c.at > hi[c.ax]) c.at = lo[c.ax]; else if (c.at < lo[c.ax]) c.at = hi[c.ax];
                    const ry = c.ax === 'z' ? (c.dir < 0 ? 0 : Math.PI) : (c.dir > 0 ? -R2 : R2);
                    const px = c.ax === 'z' ? c.fixed : c.at, pz = c.ax === 'z' ? c.at : c.fixed;
                    W.put(body, k, px, 0, pz, 1, 1, 1, ry, c.color);
                    W.put(top, k, px, 0, pz, 1, 1, 1, ry);
                });
                body.instanceMatrix.needsUpdate = true;
                top.instanceMatrix.needsUpdate = true;
            });
            S(body); S(top);
            W.finish(body, moving.length); W.finish(top, moving.length, false);
        }
        W.trees(scene, trees, woodTrees);
        C.outskirtsStats = { houses: houses.length, blocks: byFacade.reduce((a, b) => a + b.length, 0), trees: trees.length, woodlandTrees: woodTrees.length, cars: cars.length + moving.length, townTiles: town.size, woodTiles: wood.size };
    };
})();

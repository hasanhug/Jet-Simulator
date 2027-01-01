/* world.js — the airport: runway, taxiway, apron, four hangars, terminal,
 * control tower, ground, lake and fountain. Also the shared helpers the city
 * is built with (textures, instancing, day-night material hooks).
 */
(function () {
    'use strict';
    const JS = window.JS;
    const W = (JS.World = JS.World || {});
    const R2 = Math.PI / 2;
    W.colliders = [];        // boxes and circles the walking player cannot pass
    W.spots = [];            // parking spot of each hangar, in hangar order
    W.glow = [];             // { mat, day, night } emissive strength follows the clock
    W.wet = [];              // { mat, dry, wet } roughness follows the rain
    W.tick = [];             // functions called every frame with (dt)

    // deterministic layout: the same airport every time
    let seed = 20240611;
    const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
    const R = (a, b) => a + rnd() * (b - a);
    const pick = (arr) => arr[Math.floor(rnd() * arr.length)];

    // ---------- textures ----------
    W.canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
    W.tex = (canvas, repeatX, repeatY) => {
        const t = new THREE.CanvasTexture(canvas);
        t.wrapS = t.wrapT = THREE.RepeatWrapping;
        t.colorSpace = THREE.SRGBColorSpace;
        t.anisotropy = 8;
        if (repeatX) t.repeat.set(repeatX, repeatY || repeatX);
        return t;
    };
    function speckle(g, w, h, n, colors, r0, r1, a) {
        for (let i = 0; i < n; i++) {
            g.fillStyle = pick(colors);
            g.globalAlpha = a * (0.35 + rnd() * 0.65);
            g.beginPath();
            g.arc(rnd() * w, rnd() * h, r0 + rnd() * (r1 - r0), 0, 7);
            g.fill();
        }
        g.globalAlpha = 1;
    }
    function stains(g, w, h, n, col, a) {
        for (let i = 0; i < n; i++) {
            const x = rnd() * w, y = rnd() * h, r = R(18, 70);
            const gr = g.createRadialGradient(x, y, 0, x, y, r);
            gr.addColorStop(0, `rgba(${col},${a})`);
            gr.addColorStop(1, `rgba(${col},0)`);
            g.fillStyle = gr;
            g.fillRect(x - r, y - r, r * 2, r * 2);
        }
    }
    // normal and roughness maps derived from a greyscale height canvas
    W.detailMaps = (heightCanvas, strength) => {
        const w = heightCanvas.width, h = heightCanvas.height;
        const src = heightCanvas.getContext('2d').getImageData(0, 0, w, h).data;
        const nc = W.canvas(w, h), na = nc.getContext('2d'), nd = na.createImageData(w, h);
        const rc = W.canvas(w, h), ra = rc.getContext('2d'), rd = ra.createImageData(w, h);
        const at = (x, y) => src[(((y + h) % h) * w + ((x + w) % w)) * 4] / 255;
        for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
                const dx = (at(x + 1, y) - at(x - 1, y)) * strength, dy = (at(x, y + 1) - at(x, y - 1)) * strength;
                const inv = 1 / Math.sqrt(dx * dx + dy * dy + 1), i = (y * w + x) * 4;
                nd.data[i] = (-dx * inv * 0.5 + 0.5) * 255; nd.data[i + 1] = (dy * inv * 0.5 + 0.5) * 255;
                nd.data[i + 2] = (inv * 0.5 + 0.5) * 255; nd.data[i + 3] = 255;
                const v = 175 + at(x, y) * 70;                 // pits and seams are a little rougher
                rd.data[i] = rd.data[i + 1] = rd.data[i + 2] = v; rd.data[i + 3] = 255;
            }
        }
        na.putImageData(nd, 0, 0);
        ra.putImageData(rd, 0, 0);
        const t = (c) => { const x = new THREE.CanvasTexture(c); x.wrapS = x.wrapT = THREE.RepeatWrapping; return x; };
        return { normalMap: t(nc), roughnessMap: t(rc) };
    };
    // shared per-material map repeats
    W.repeat = (maps, x, y) => { for (const m of Object.values(maps)) m.repeat.set(x, y || x); return maps; };

    const concreteH = W.canvas(512, 512);          // height: slab joints plus grit
    {
        const g = concreteH.getContext('2d');
        g.scale(2, 2);
        g.fillStyle = '#808080'; g.fillRect(0, 0, 256, 256);
        speckle(g, 256, 256, 5200, ['#707070', '#8c8c8c', '#666666', '#979797'], 0.3, 1.2, 0.7);
        g.strokeStyle = '#4a4a4a'; g.lineWidth = 1;
        g.strokeRect(0.5, 0.5, 255, 255);
    }
    const asphaltH = W.canvas(512, 512);
    {
        const g = asphaltH.getContext('2d');
        g.scale(2, 2);
        g.fillStyle = '#808080'; g.fillRect(0, 0, 256, 256);
        speckle(g, 256, 256, 8400, ['#6a6a6a', '#969696', '#585858', '#a4a4a4'], 0.3, 1.4, 0.8);
    }
    // ground textures are 2K-class (1024 px here over tiles of a few metres, the
    // street tile 2048): sharp underfoot, mip-mapped into the distance
    const concreteC = W.canvas(1024, 1024), asphaltC = W.canvas(1024, 1024), grassC = W.canvas(1024, 1024), metalC = W.canvas(256, 256);
    {
        const g = concreteC.getContext('2d');
        g.scale(2, 2);
        g.fillStyle = '#a3a4a0'; g.fillRect(0, 0, 512, 512);
        speckle(g, 512, 512, 22000, ['#94958f', '#b0b1ac', '#8a8b86', '#b8b9b3'], 0.25, 1.1, 0.5);
        g.strokeStyle = 'rgba(58,58,56,0.6)'; g.lineWidth = 1.2;
        for (let i = 0; i <= 2; i++) {
            g.beginPath(); g.moveTo(i * 256, 0); g.lineTo(i * 256, 512); g.stroke();
            g.beginPath(); g.moveTo(0, i * 256); g.lineTo(512, i * 256); g.stroke();
        }
        stains(g, 512, 512, 16, '48,46,42', 0.18);     // oil and water marks
        stains(g, 512, 512, 8, '30,30,30', 0.3);
    }
    {
        const g = asphaltC.getContext('2d');
        g.scale(2, 2);
        g.fillStyle = '#34373b'; g.fillRect(0, 0, 512, 512);
        speckle(g, 512, 512, 24000, ['#2c2f33', '#3d4045', '#272a2e', '#45484d'], 0.3, 1.2, 0.6);
        stains(g, 512, 512, 10, '12,12,14', 0.28);     // tyre rubber
    }
    {
        const g = grassC.getContext('2d');
        g.scale(2, 2);
        g.fillStyle = '#5a8440'; g.fillRect(0, 0, 512, 512);
        for (let i = 0; i < 40; i++) {
            const x = rnd() * 512, y = rnd() * 512, r = R(30, 110), light = rnd() > 0.5;
            const gr = g.createRadialGradient(x, y, 0, x, y, r);
            gr.addColorStop(0, light ? 'rgba(150,190,90,0.22)' : 'rgba(40,80,35,0.22)');
            gr.addColorStop(1, 'rgba(0,0,0,0)');
            g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2);
        }
        speckle(g, 512, 512, 38000, ['#4a7234', '#6c9a4c', '#3f6a2c', '#7fae58', '#547f3a'], 0.3, 1.1, 0.7);
    }
    {
        const g = metalC.getContext('2d');              // corrugated cladding
        for (let x = 0; x < 256; x += 8) {
            const v = 196 + ((x / 8) % 2) * 26;
            g.fillStyle = `rgb(${v},${v + 2},${v + 5})`;
            g.fillRect(x, 0, 8, 256);
        }
        stains(g, 256, 256, 10, '90,80,60', 0.16);
    }

    // ---------- instancing helpers ----------
    const _m = new THREE.Matrix4(), _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _e = new THREE.Euler(), _c = new THREE.Color();
    W.put = (im, i, x, y, z, sx, sy, sz, ry, color) => {
        _p.set(x, y, z);
        _q.setFromEuler(_e.set(0, ry || 0, 0));
        _s.set(sx, sy, sz);
        _m.compose(_p, _q, _s);
        im.setMatrixAt(i, _m);
        if (color) im.setColorAt(i, _c.set(color));
    };
    W.finish = (im, n, shadows) => {
        im.count = n;
        im.instanceMatrix.needsUpdate = true;
        if (im.instanceColor) im.instanceColor.needsUpdate = true;
        im.castShadow = shadows !== false;
        im.receiveShadow = true;
        return im;
    };
    W.inst = (geo, mat, n) => new THREE.InstancedMesh(geo, mat, Math.max(1, n));
    W.box = (() => { const g = new THREE.BoxGeometry(1, 1, 1); g.translate(0, 0.5, 0); return g; })();
    W.glowMat = (color, day, night) => {
        const m = new THREE.MeshStandardMaterial({ color: 0x2a2a2a, emissive: color, emissiveIntensity: day, roughness: 0.5 });
        W.glow.push({ mat: m, day, night });
        return m;
    };
    W.applyDayNight = () => {
        const n = W.night || 0, w = W.wetness || 0;
        for (const g of W.glow) g.mat.emissiveIntensity = g.day + (g.night - g.day) * n;
        for (const x of W.wet) x.mat.roughness = x.dry + (x.wet - x.dry) * w;
    };
    const box = (w, h, d, mat, x, y, z, shadow) => {
        const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
        m.position.set(x, y + h / 2, z);
        m.castShadow = shadow !== false;
        m.receiveShadow = true;
        return m;
    };
    const solid = (x0, x1, z0, z1) => W.colliders.push({ minX: x0, maxX: x1, minZ: z0, maxZ: z1 });
    const disc = (x, z, r) => W.colliders.push({ x, z, r });

    // A ground surface is subdivided into tiles of about 120 m. One pair of
    // triangles stretching for kilometres loses so much depth precision that a
    // paved area 4 cm above the grass would lose the depth test against it.
    const tiles = (size) => Math.max(1, Math.ceil(size / 120));
    function slab(x, z, w, d, mat, y) {
        const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d, tiles(w), tiles(d)), mat);
        m.rotation.x = -R2;
        m.position.set(x, y || 0.04, z);
        m.receiveShadow = true;
        return m;
    }

    // ---------- the airport ----------
    W.build = function (scene) {
        const S = (m) => { scene.add(m); return m; };

        // ground: grass everywhere, then paved areas laid on top
        const grassMat = new THREE.MeshStandardMaterial({ map: W.tex(grassC, 700), roughness: 1.0, metalness: 0, vertexColors: true });
        W.wet.push({ mat: grassMat, dry: 1.0, wet: 0.82 });
        const groundGeo = new THREE.PlaneGeometry(30000, 30000, 200, 200);
        {   // large, soft patches of different greens (fields, marsh, downland) so
            // the grass does not read as one repeating tile when seen from the air
            const pos = groundGeo.attributes.position, col = new Float32Array(pos.count * 3);
            const hash = (i, j) => { const s = Math.sin(i * 127.1 + j * 311.7) * 43758.5453; return s - Math.floor(s); };
            for (let v = 0; v < pos.count; v++) {
                const x = pos.getX(v), z = -pos.getY(v);                // the plane is turned a quarter turn to lie flat
                const fi = Math.floor(x / 520), fj = Math.floor(z / 520);
                const h = hash(fi, fj), h2 = hash(fi + 7, fj + 3);
                const calm = (x > -700 && x < 620 && z > -1700 && z < 500) ? 0.22 : 1;   // even ground around the airfield
                col[v * 3] = 1 + ((h - 0.5) * 0.36 + (h2 - 0.5) * 0.1) * calm;
                col[v * 3 + 1] = 1 + ((h2 - 0.5) * 0.24) * calm;
                col[v * 3 + 2] = 1 + ((h - 0.5) * 0.2) * calm;
            }
            groundGeo.setAttribute('color', new THREE.BufferAttribute(col, 3));
        }
        const ground = S(new THREE.Mesh(groundGeo, grassMat));
        ground.rotation.x = -R2;
        ground.receiveShadow = true;

        const cMaps = W.detailMaps(concreteH, 2.0);
        const concreteMat = new THREE.MeshStandardMaterial({
            map: W.tex(concreteC, 60, 95), normalMap: cMaps.normalMap, roughnessMap: cMaps.roughnessMap,
            normalScale: new THREE.Vector2(0.5, 0.5), roughness: 1.0, metalness: 0.0
        });
        W.repeat({ n: cMaps.normalMap, r: cMaps.roughnessMap }, 60, 95);
        W.wet.push({ mat: concreteMat, dry: 0.95, wet: 0.38 });
        const aMaps = W.detailMaps(asphaltH, 2.6);
        const asphaltMat = new THREE.MeshStandardMaterial({
            map: W.tex(asphaltC, 9, 320), normalMap: aMaps.normalMap, roughnessMap: aMaps.roughnessMap,
            normalScale: new THREE.Vector2(0.7, 0.7), roughness: 1.0, metalness: 0.0
        });
        W.repeat({ n: aMaps.normalMap, r: aMaps.roughnessMap }, 9, 320);
        W.wet.push({ mat: asphaltMat, dry: 0.95, wet: 0.3 });
        const paint = new THREE.MeshStandardMaterial({ color: 0xe9e9e2, roughness: 0.75 });
        const yellow = new THREE.MeshStandardMaterial({ color: 0xe0b020, roughness: 0.75 });
        const stripe = (x, z, w, d, mat, y) => {
            const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d, tiles(w), tiles(d)), mat);
            m.rotation.x = -R2;
            m.position.set(x, y || 0.09, z);
            m.receiveShadow = true;
            return S(m);
        };

        // runway: 45 m wide, 1600 m long, threshold at z = +100
        S(slab(0, -700, 45, 1600, asphaltMat));
        for (let z = 70; z > -1500; z -= 60) stripe(0, z, 0.9, 30, paint);                 // centre line
        stripe(-21.5, -700, 0.9, 1600, paint); stripe(21.5, -700, 0.9, 1600, paint);      // edge lines
        for (const end of [100, -1500]) {                                                 // threshold piano keys
            const dir = end > 0 ? -1 : 1;
            for (const s of [-1, 1]) {
                for (let i = 0; i < 6; i++) stripe(s * (3 + i * 3.1), end + dir * 12, 1.8, 24, paint);
                for (let k = 0; k < 3; k++) stripe(s * 8, end + dir * (170 + k * 150), 2.6, 36, paint); // touchdown bars
            }
        }
        // runway designators painted at both thresholds
        const numberTex = (text) => {
            const c = W.canvas(256, 128), g = c.getContext('2d');
            g.fillStyle = '#e9e9e2';
            g.font = 'bold 118px Arial, sans-serif';
            g.textAlign = 'center'; g.textBaseline = 'middle';
            g.fillText(text, 128, 70);
            const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
        };
        for (const [text, z, flip] of [['27', 52, 0], ['09', -1452, Math.PI]]) {
            const m = new THREE.Mesh(new THREE.PlaneGeometry(14, 7), new THREE.MeshStandardMaterial({ map: numberTex(text), transparent: true, roughness: 0.8 }));
            m.rotation.set(-R2, 0, flip);
            m.position.set(0, 0.08, z);
            S(m);
        }
        // runway edge lights (white) and threshold lights (green at the start, red at the far end)
        const lampGeo = new THREE.SphereGeometry(0.22, 8, 6);
        const edgeLamp = S(W.inst(lampGeo, W.glowMat(0xfff1c8, 0.2, 6), 120));
        const thrLamp = S(W.inst(lampGeo, W.glowMat(0x35ff70, 0.3, 6), 40));
        let li = 0, ti = 0;
        for (let z = 90; z > -1500; z -= 60) {
            W.put(edgeLamp, li++, -23.4, 0.35, z, 1, 1, 1);
            W.put(edgeLamp, li++, 23.4, 0.35, z, 1, 1, 1);
        }
        for (let x = -22; x <= 22; x += 4) W.put(thrLamp, ti++, x, 0.35, 101.5, 1, 1, 1);
        W.finish(edgeLamp, li, false); W.finish(thrLamp, ti, false);

        // taxiways and apron
        S(slab(80, -245, 20, 640, asphaltMat));                                          // parallel taxiway
        S(slab(44, 78, 72, 18, asphaltMat)); S(slab(44, -560, 72, 18, asphaltMat));     // connectors
        S(slab(220, -90, 248, 400, concreteMat));                                        // apron
        for (let z = 60; z > -540; z -= 18) stripe(80, z, 0.5, 9, yellow, 0.08);          // taxiway centre line
        for (let x = 112; x < 340; x += 18) stripe(x, -292, 0.5, 9, yellow, 0.08);        // apron edge line
        W.hangars = [];
        const zc = [62, 4, -54, -112];
        for (const z of zc) {
            for (let x = 92; x < 340; x += 14) stripe(x, z, 9, 0.5, yellow, 0.08);       // lead-in line to each hangar
            stripe(338, z, 0.5, 36, yellow, 0.08);
        }

        // ---- four hangars in a row, doors facing the apron ----
        const wallMat = new THREE.MeshStandardMaterial({ map: W.tex(metalC, 8, 2), color: 0xc9ccd1, metalness: 0.55, roughness: 0.5 });
        const floorMat = new THREE.MeshStandardMaterial({ map: W.tex(concreteC, 10, 10), roughness: 0.9, metalness: 0 });
        const roofMat = new THREE.MeshStandardMaterial({ map: W.tex(metalC, 30, 1), color: 0xb4b9c0, metalness: 0.65, roughness: 0.45, side: THREE.DoubleSide });
        const darkMat = new THREE.MeshStandardMaterial({ color: 0x3c4046, metalness: 0.6, roughness: 0.5 });
        const steel = new THREE.MeshStandardMaterial({ color: 0x9aa0a6, metalness: 0.8, roughness: 0.35 });
        const cabMat = new THREE.MeshStandardMaterial({ color: 0xb12b2b, metalness: 0.3, roughness: 0.5 });
        const names = JS.Aircraft.DEFS.map((d) => d.name);
        zc.forEach((z, i) => {
            const g = new THREE.Group();
            g.add(box(58, 0.3, 56, floorMat, 373, -0.12, z));
            g.add(box(1.6, 15, 56, wallMat, 401, 0, z));                                 // back wall
            g.add(box(58, 15, 1.6, wallMat, 373, 0, z - 28));                            // side walls
            g.add(box(58, 15, 1.6, wallMat, 373, 0, z + 28));
            const arch = new THREE.Mesh(new THREE.CylinderGeometry(28, 28, 58, 40, 1, true, R2, Math.PI), roofMat);
            arch.rotation.x = R2; arch.position.set(373, 15, z); arch.scale.set(1, 1, 0.24);
            arch.castShadow = true; arch.receiveShadow = true;
            g.add(arch);
            g.add(box(58, 3.2, 1.8, wallMat, 344, 14.8, z));                              // header over the door
            for (const s of [-1, 1]) g.add(box(1.8, 15, 1.8, steel, 344, 0, z + s * 28.2)); // door posts
            // interior: ceiling lights, benches, cabinets, drums, floor markings
            const lampMat = W.glowMat(0xfff4dc, 0.3, 7);
            for (let k = -2; k <= 2; k++) g.add(box(3.4, 0.12, 0.5, lampMat, 372 + k * 9, 17.6, z - 12));
            for (let k = -2; k <= 2; k++) g.add(box(3.4, 0.12, 0.5, lampMat, 372 + k * 9, 17.6, z + 12));
            // Lights use the physical inverse-square falloff, with strengths that put
            // them far below daylight, as real floodlights are.
            const light = new THREE.PointLight(0xfff0d0, 0, 90, 2);
            light.position.set(372, 14, z);
            g.add(light);
            W.tick.push((dt) => { light.intensity = 260 * (W.night || 0); });
            const bench = new THREE.MeshStandardMaterial({ color: 0x2f5fa8, metalness: 0.5, roughness: 0.5 });
            for (const s of [-1, 1]) {
                g.add(box(5, 1.0, 0.9, bench, 378, 0, z + s * 25.6));
                g.add(box(5, 0.08, 1.6, steel, 378, 1.0, z + s * 25.6));
                g.add(box(1.4, 2.0, 0.9, darkMat, 386, 0, z + s * 25.8));
                g.add(box(1.4, 2.0, 0.9, darkMat, 392, 0, z + s * 25.8));
                for (let k = 0; k < 3; k++) {
                    const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 1.1, 14), cabMat);
                    drum.position.set(396, 0.55, z + s * (20 - k * 1.1));
                    drum.castShadow = true;
                    g.add(drum);
                }
            }
            const mk = new THREE.Mesh(new THREE.PlaneGeometry(40, 46), new THREE.MeshStandardMaterial({ color: 0xe0b020, transparent: true, opacity: 0.85, roughness: 0.8 }));
            mk.rotation.x = -R2; mk.position.set(374, 0.06, z);
            g.add(mk);
            const inner = new THREE.Mesh(new THREE.PlaneGeometry(38.6, 44.6), floorMat);
            inner.rotation.x = -R2; inner.position.set(374, 0.07, z); inner.receiveShadow = true;
            g.add(inner);
            // sign: hangar number and the aircraft that lives here
            const c = W.canvas(1280, 192), sg = c.getContext('2d');
            sg.fillStyle = '#14181d'; sg.fillRect(0, 0, 1280, 192);
            sg.strokeStyle = '#e0b020'; sg.lineWidth = 10; sg.strokeRect(12, 12, 1256, 168);
            sg.fillStyle = '#f2c12e'; sg.font = 'bold 104px Arial, sans-serif'; sg.textAlign = 'left'; sg.textBaseline = 'middle';
            sg.fillText('HANGAR ' + (i + 1), 44, 98);
            sg.fillStyle = '#e8ecf0'; sg.font = 'bold 56px Arial, sans-serif';
            sg.fillText(names[i], 610, 100);
            const signTex = new THREE.CanvasTexture(c); signTex.colorSpace = THREE.SRGBColorSpace; signTex.anisotropy = 8;
            const sign = new THREE.Mesh(new THREE.PlaneGeometry(40, 6), new THREE.MeshStandardMaterial({ map: signTex, emissiveMap: signTex, emissive: 0xffffff, emissiveIntensity: 0.05, roughness: 0.6 }));
            sign.rotation.y = -R2; sign.position.set(343.0, 12.4, z);
            g.add(sign);
            W.glow.push({ mat: sign.material, day: 0.05, night: 2.2 });
            S(g);
            // walls stop the player; the front stays open
            solid(400.2, 402.2, z - 29, z + 29);
            solid(344, 401, z - 29.2, z - 27.2); solid(344, 401, z + 27.2, z + 29.2);
            solid(385, 393.4, z - 26.6, z - 25.0); solid(385, 393.4, z + 25.0, z + 26.6);
            W.spots.push({ x: 374, z, heading: R2 });    // nose toward the door (-X)
        });

        // ---- terminal with glass front and four gates ----
        const glassTex = JS.City.windowTextures().glass;
        const termMat = new THREE.MeshStandardMaterial({ map: glassTex.map, emissiveMap: glassTex.lit, emissive: 0xffffff, emissiveIntensity: 0.05, roughness: 0.18, metalness: 0.55 });
        W.glow.push({ mat: termMat, day: 0.05, night: 2.8 });
        JS.City.windowUV(termMat, 0.0625, 0.075);
        const term = new THREE.Group();
        term.add(box(220, 13, 38, termMat, 220, 0, 162));
        term.add(box(226, 1.2, 44, new THREE.MeshStandardMaterial({ color: 0xe4e6e8, metalness: 0.4, roughness: 0.5 }), 220, 13, 162));
        const bridgeMat = new THREE.MeshStandardMaterial({ color: 0xd6d9dd, metalness: 0.45, roughness: 0.5 });
        const stands = [165, 215, 265, 315];
        for (const x of stands) {
            // jet bridge: from the terminal front (z = 143) across to the front-left door
            const b = box(3.6, 3.2, 15.4, bridgeMat, x + 4.8, 4.0, 135.4);
            b.rotation.y = Math.atan2(-2.4, -15);
            term.add(b);
            term.add(box(2.6, 4.0, 2.6, darkMat, x + 5.6, 0, 137));
            const roof = box(4.0, 0.25, 15.4, darkMat, x + 4.8, 7.2, 135.4);
            roof.rotation.y = b.rotation.y;
            term.add(roof);
        }
        S(term);
        solid(108, 332, 142, 183);
        for (const x of stands) disc(x + 5.6, 137, 2.0);

        // ---- control tower ----
        const tower = new THREE.Group();
        tower.add(new THREE.Mesh(new THREE.CylinderGeometry(3.6, 4.4, 36, 20), new THREE.MeshStandardMaterial({ map: W.tex(concreteC, 3, 6), roughness: 0.85 })).translateY(18));
        const cab = new THREE.Mesh(new THREE.CylinderGeometry(8, 6.4, 5.5, 16), new THREE.MeshPhysicalMaterial({ color: 0x1c2a36, metalness: 0.9, roughness: 0.08, envMapIntensity: 1.5 }));
        cab.position.y = 38.8;
        const cap = new THREE.Mesh(new THREE.CylinderGeometry(8.4, 8.4, 0.8, 16), new THREE.MeshStandardMaterial({ color: 0xdfe2e6, metalness: 0.5, roughness: 0.4 }));
        cap.position.y = 41.9;
        const mast = box(0.35, 9, 0.35, steel, 0, 42.3, 0);
        const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.5, 10, 8), W.glowMat(0xff2020, 0.4, 9));
        beacon.position.y = 51.6;
        tower.add(cab, cap, mast, beacon);
        tower.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
        tower.position.set(92, 0, 126);
        W.tick.push(() => { beacon.material.emissiveIntensity = 0.4 + 9 * (W.night || 0) * ((performance.now() % 1200) < 180 ? 1 : 0.05); });
        S(tower);
        disc(92, 126, 5);

        // ---- apron flood-light masts ----
        const mastMat = new THREE.MeshStandardMaterial({ color: 0xb8bcc2, metalness: 0.7, roughness: 0.4 });
        const headMat = W.glowMat(0xfff4dc, 0.3, 8);
        // flood-light masts stand in two rows along the apron, clear of the routes
        // the aircraft taxi from the hangars to the runway
        for (const [x, z] of [[130, 104], [300, 104], [130, -20], [300, -20], [130, -150], [300, -150], [130, -284], [300, -284]]) {
            const m = new THREE.Group();
            m.add(box(0.9, 30, 0.9, mastMat, 0, 0, 0));
            m.add(box(5, 0.9, 1.4, headMat, 0, 30, 0));
            const l = new THREE.PointLight(0xfff0d0, 0, 300, 2);
            l.position.set(0, 29, 0);
            m.add(l);
            W.tick.push(() => { l.intensity = 1500 * (W.night || 0); });
            m.position.set(x, 0, z);
            S(m);
            disc(x, z, 0.9);
        }

        // ---- fuel farm, windsock, parked airliners at the gates ----
        const tankMat = new THREE.MeshStandardMaterial({ color: 0xd9dcdf, metalness: 0.75, roughness: 0.35 });
        for (let k = 0; k < 3; k++) {
            const t = new THREE.Mesh(new THREE.CylinderGeometry(9, 9, 11, 28), tankMat);
            t.position.set(418, 5.5, -236 - k * 24);
            t.castShadow = t.receiveShadow = true;
            S(t);
            const ring = new THREE.Mesh(new THREE.TorusGeometry(9, 0.25, 8, 32), darkMat);
            ring.rotation.x = R2; ring.position.set(418, 10.4, -236 - k * 24);
            S(ring);
            disc(418, -236 - k * 24, 9.6);
        }
        solid(400, 432, -272, -214);
        const sockPole = box(0.18, 7, 0.18, steel, 60, 0, 40);
        S(sockPole);
        const sock = new THREE.Mesh(new THREE.ConeGeometry(0.9, 3.4, 12, 1, true), new THREE.MeshStandardMaterial({ color: 0xff5a1f, side: THREE.DoubleSide, roughness: 0.8 }));
        sock.rotation.z = R2;
        sock.position.set(60, 6.7, 40);
        S(sock);
        W.tick.push((dt) => { sock.rotation.y = Math.sin(performance.now() * 0.0007) * 0.35; });
        disc(60, 40, 0.5);

        // airliners parked at the gates (not flyable): simple but recognisable,
        // nose in toward the terminal, standing on their own landing gear
        const tyre = new THREE.MeshStandardMaterial({ color: 0x141414, roughness: 0.9 });
        const staticPlane = (x, z, tail) => {
            const g = new THREE.Group();
            const white = new THREE.MeshPhysicalMaterial({ color: 0xf1f3f5, metalness: 0.1, roughness: 0.35, clearcoat: 0.6 });
            const body = new THREE.Mesh(new THREE.CapsuleGeometry(2, 30, 8, 16), white);
            body.rotation.x = R2; body.position.y = 4.2;
            const wing = box(32, 0.45, 5.5, white, 0, 2.9, 0.5);
            const fin = box(0.5, 7.5, 5.5, new THREE.MeshPhysicalMaterial({ color: tail, metalness: 0.2, roughness: 0.4 }), 0, 5.2, 13.5);
            fin.rotation.x = -0.25;
            const stab = box(12, 0.35, 3.4, white, 0, 5.4, 13.8);
            g.add(body, wing, fin, stab);
            for (const s of [-1, 1]) {
                const e = new THREE.Mesh(new THREE.CylinderGeometry(1.25, 1.1, 3.6, 16), steel);
                e.rotation.x = R2; e.position.set(s * 5.5, 2.0, -1.5);
                g.add(e, box(0.5, 1.0, 2.6, white, s * 5.5, 2.9, -1.5));
            }
            for (const [gx, gz] of [[0, 11.5], [-4.2, -1.5], [4.2, -1.5]]) {   // nose gear and two main gear
                const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 2.8, 10), steel);
                leg.position.set(gx, 1.9, gz);
                const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.62, 0.5, 14), tyre);
                wheel.rotation.z = R2; wheel.position.set(gx, 0.62, gz);
                g.add(leg, wheel);
            }
            g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
            g.rotation.y = Math.PI;                 // nose toward the terminal (+Z)
            g.position.set(x, 0, z);
            S(g);
            for (let k = -2; k <= 2; k++) disc(x, z + k * 7, 3.2);
        };
        staticPlane(165, 118, 0xc8322b); staticPlane(215, 118, 0x1f4fa8); staticPlane(265, 118, 0x1d8a5a); staticPlane(315, 118, 0xd08a1e);

        // ---- lake to the west, and a fountain on the roundabout by the entrance ----
        const waterN = W.detailMaps((() => { const c = W.canvas(256, 256), g = c.getContext('2d'); g.fillStyle = '#808080'; g.fillRect(0, 0, 256, 256); speckle(g, 256, 256, 900, ['#6a6a6a', '#969696'], 6, 26, 0.5); return c; })(), 3.5);
        const waterMat = new THREE.MeshPhysicalMaterial({
            color: 0x1b5666, roughness: 0.06, metalness: 0.0, envMapIntensity: 1.5,
            normalMap: waterN.normalMap, normalScale: new THREE.Vector2(0.45, 0.45), transparent: true, opacity: 0.94
        });
        waterN.normalMap.repeat.set(70, 190);
        const lake = new THREE.Mesh(new THREE.PlaneGeometry(4600, 14000, 40, 120), waterMat);
        lake.rotation.x = -R2; lake.position.set(-3820, -0.25, 0); lake.receiveShadow = true;
        S(lake);
        const shore = new THREE.Mesh(new THREE.PlaneGeometry(70, 14000, 1, 120), new THREE.MeshStandardMaterial({ map: W.tex(concreteC, 4, 300), color: 0xcdbb92, roughness: 1 }));
        shore.rotation.x = -R2; shore.position.set(-1505, 0.02, 0); shore.receiveShadow = true;
        S(shore);
        W.tick.push((dt) => { waterN.normalMap.offset.x += dt * 0.012; waterN.normalMap.offset.y += dt * 0.007; });

        const fx = 470, fz = 215;
        const basin = new THREE.Mesh(new THREE.CylinderGeometry(9, 9.6, 1.0, 40), new THREE.MeshStandardMaterial({ map: W.tex(concreteC, 6, 1), roughness: 0.8 }));
        basin.position.set(fx, 0.5, fz); basin.castShadow = basin.receiveShadow = true;
        S(basin);
        const mirror = new Reflector(new THREE.CircleGeometry(8.5, 48), { textureWidth: 512, textureHeight: 512, color: 0xa8c4cc });
        mirror.rotation.x = -R2; mirror.position.set(fx, 0.92, fz);
        S(mirror);
        const jet = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.7, 1.6, 14), steel);
        jet.position.set(fx, 1.5, fz);
        S(jet);
        disc(fx, fz, 10);
        // fountain spray: a small particle simulation with gravity
        const FN = 420, fpos = new Float32Array(FN * 3), fvel = new Float32Array(FN * 3), flife = new Float32Array(FN);
        const fgeo = new THREE.BufferGeometry();
        fgeo.setAttribute('position', new THREE.BufferAttribute(fpos, 3));
        const spray = new THREE.Points(fgeo, new THREE.PointsMaterial({ color: 0xdff2ff, size: 0.22, transparent: true, opacity: 0.75, depthWrite: false }));
        spray.frustumCulled = false;
        S(spray);
        for (let i = 0; i < FN; i++) { flife[i] = rnd() * 1.6; }
        W.tick.push((dt) => {
            for (let i = 0; i < FN; i++) {
                flife[i] -= dt;
                if (flife[i] <= 0) {
                    flife[i] = 1.2 + rnd() * 0.8;
                    const a = rnd() * 6.283, sp = 1.2 + rnd() * 2.2;
                    fpos[i * 3] = fx; fpos[i * 3 + 1] = 2.3; fpos[i * 3 + 2] = fz;
                    fvel[i * 3] = Math.cos(a) * sp; fvel[i * 3 + 1] = 7 + rnd() * 4; fvel[i * 3 + 2] = Math.sin(a) * sp;
                }
                fvel[i * 3 + 1] -= 9.8 * dt;
                fpos[i * 3] += fvel[i * 3] * dt; fpos[i * 3 + 1] += fvel[i * 3 + 1] * dt; fpos[i * 3 + 2] += fvel[i * 3 + 2] * dt;
                if (fpos[i * 3 + 1] < 0.95) flife[i] = 0;
            }
            fgeo.attributes.position.needsUpdate = true;
        });

        // access road: east from the terminal roundabout to the city's western street
        const road = new THREE.Mesh(new THREE.PlaneGeometry(330, 24, 3, 1), new THREE.MeshStandardMaterial({ map: W.tex(JS.City.roadStripTexture(), 1, 13), roughness: 0.9 }));
        road.rotation.x = -R2; road.position.set(495, 0.06, 215); road.receiveShadow = true;
        S(road);
        const ring = new THREE.Mesh(new THREE.RingGeometry(9.6, 21.6, 48, 1), new THREE.MeshStandardMaterial({ map: W.tex(JS.City.roadStripTexture(), 9, 1), roughness: 0.9 }));
        ring.rotation.x = -R2; ring.position.set(fx, 0.065, fz); ring.receiveShadow = true;
        S(ring);
        W.grassCanvas = grassC; W.concreteCanvas = concreteC; W.metalCanvas = metalC;
    };
})();

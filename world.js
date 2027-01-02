/* world.js — the airport's ground side, and the building tools everything shares.
 *
 * Layout (x east, z south): a 3,000 m runway along x = 0 with a parallel taxiway;
 * the apron; then the hangars (airport.js), the two terminals (terminal.js), and
 * beyond them the fence, road and car park.
 *
 * Tools: textures and PBR materials, instancing, lit signs, trees, and lofting —
 * sweeping a profile along a spline — which is how roofs, tunnels, the tower and
 * the painted lead-in lines are made.
 */
(function () {
    'use strict';
    const JS = window.JS;
    const W = (JS.World = JS.World || {});
    const R2 = Math.PI / 2, UP = new THREE.Vector3(0, 1, 0);
    W.colliders = [];        // boxes and circles the walking player cannot pass
    W.spots = [];            // parking spot of each hangar, in hangar order
    W.glow = [];             // { mat, day, night } emissive strength follows the clock
    W.wet = [];              // { mat, dry, wet } roughness follows the rain
    W.tick = [];             // called every frame with (dt, playerPosition)
    W.doors = [];            // sliding doors that open for the player
    W.animated = new Set();  // meshes that move: never combined into the static ones
    W.live = new Set();      // materials changed while the game runs: never shared with other pieces

    // deterministic layout: the same airport every time
    let seed = 20240611;
    W.rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
    const rnd = W.rnd;
    const R = (W.R = (a, b) => a + rnd() * (b - a));
    const pick = (W.pick = (arr) => arr[Math.floor(rnd() * arr.length)]);
    const solid = (W.solid = (x0, x1, z0, z1, top) => { const c = { minX: x0, maxX: x1, minZ: z0, maxZ: z1, top: top || 15 }; W.colliders.push(c); return c; });
    const disc = (W.disc = (x, z, r, top) => { W.colliders.push({ x, z, r, top: top || 12 }); });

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

    // height canvases: slab joints plus grit
    const concreteH = W.canvas(512, 512), asphaltH = W.canvas(512, 512);
    {
        const g = concreteH.getContext('2d');
        g.scale(2, 2);
        g.fillStyle = '#808080'; g.fillRect(0, 0, 256, 256);
        speckle(g, 256, 256, 5200, ['#707070', '#8c8c8c', '#666666', '#979797'], 0.3, 1.2, 0.7);
        g.strokeStyle = '#4a4a4a'; g.lineWidth = 1; g.strokeRect(0.5, 0.5, 255, 255);
    }
    {
        const g = asphaltH.getContext('2d');
        g.scale(2, 2);
        g.fillStyle = '#808080'; g.fillRect(0, 0, 256, 256);
        speckle(g, 256, 256, 8400, ['#6a6a6a', '#969696', '#585858', '#a4a4a4'], 0.3, 1.4, 0.8);
    }
    // 2K-class ground textures (1024 px over tiles of a few metres)
    const concreteC = W.canvas(1024, 1024), asphaltC = W.canvas(1024, 1024), grassC = W.canvas(1024, 1024);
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
        stains(g, 512, 512, 10, '48,46,42', 0.045);                // faint oil and water marks
        stains(g, 512, 512, 4, '30,30,30', 0.06);
    }
    {
        const g = asphaltC.getContext('2d');
        g.scale(2, 2);
        g.fillStyle = '#34373b'; g.fillRect(0, 0, 512, 512);
        speckle(g, 512, 512, 24000, ['#2c2f33', '#3d4045', '#272a2e', '#45484d'], 0.3, 1.2, 0.6);
        stains(g, 512, 512, 10, '12,12,14', 0.28);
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
    // polished terrazzo floor for the interiors, with its height map
    const floorH = W.canvas(512, 512), floorC = W.canvas(1024, 1024);
    {
        const g = floorH.getContext('2d');
        g.fillStyle = '#8a8a8a'; g.fillRect(0, 0, 512, 512);
        speckle(g, 512, 512, 6000, ['#828282', '#929292'], 0.4, 1.4, 0.5);
        g.strokeStyle = '#404040'; g.lineWidth = 4;
        for (let i = 0; i <= 2; i++) {
            g.beginPath(); g.moveTo(i * 256, 0); g.lineTo(i * 256, 512); g.stroke();
            g.beginPath(); g.moveTo(0, i * 256); g.lineTo(512, i * 256); g.stroke();
        }
    }
    {
        const g = floorC.getContext('2d');
        g.scale(2, 2);
        for (let ty = 0; ty < 2; ty++) for (let tx = 0; tx < 2; tx++) {
            const v = 200 + Math.floor(rnd() * 14);
            g.fillStyle = `rgb(${v},${v - 4},${v - 12})`;
            g.fillRect(tx * 256, ty * 256, 256, 256);
        }
        speckle(g, 512, 512, 9000, ['#b4aea2', '#cfc9bd', '#a39d92'], 0.3, 1.2, 0.25);
        g.strokeStyle = 'rgba(90,86,80,0.75)'; g.lineWidth = 1.5;
        for (let i = 0; i <= 2; i++) {
            g.beginPath(); g.moveTo(i * 256, 0); g.lineTo(i * 256, 512); g.stroke();
            g.beginPath(); g.moveTo(0, i * 256); g.lineTo(512, i * 256); g.stroke();
        }
    }
    // standing-seam metal for roofs, and pavers, hazard stripes, wood
    const seamH = W.canvas(512, 512), seamC = W.canvas(512, 512), paverC = W.canvas(512, 512), hazardC = W.canvas(256, 256), woodC = W.canvas(512, 512);
    {
        const g = seamH.getContext('2d');
        g.fillStyle = '#7c7c7c'; g.fillRect(0, 0, 512, 512);
        for (let x = 0; x < 512; x += 64) { g.fillStyle = '#c0c0c0'; g.fillRect(x, 0, 6, 512); g.fillStyle = '#505050'; g.fillRect(x + 6, 0, 4, 512); }
    }
    {
        const g = seamC.getContext('2d');
        g.fillStyle = '#c3c8ce'; g.fillRect(0, 0, 512, 512);
        for (let x = 0; x < 512; x += 64) { g.fillStyle = '#e1e5ea'; g.fillRect(x, 0, 6, 512); g.fillStyle = '#8f959c'; g.fillRect(x + 6, 0, 4, 512); }
        g.fillStyle = 'rgba(70,74,80,0.35)';
        for (let y = 0; y < 512; y += 128) g.fillRect(0, y, 512, 2);
        stains(g, 512, 512, 8, '90,84,70', 0.14);
    }
    {
        const g = paverC.getContext('2d');
        for (let ty = 0; ty < 4; ty++) for (let tx = 0; tx < 4; tx++) {
            const v = 158 + Math.floor(rnd() * 22);
            g.fillStyle = `rgb(${v + 8},${v + 4},${v - 4})`;
            g.fillRect(tx * 128, ty * 128, 128, 128);
        }
        speckle(g, 512, 512, 5000, ['rgba(255,255,255,1)', 'rgba(0,0,0,1)'], 0.4, 1.3, 0.12);
        g.strokeStyle = 'rgba(70,68,62,0.7)'; g.lineWidth = 3;
        for (let i = 0; i <= 4; i++) {
            g.beginPath(); g.moveTo(i * 128, 0); g.lineTo(i * 128, 512); g.stroke();
            g.beginPath(); g.moveTo(0, i * 128); g.lineTo(512, i * 128); g.stroke();
        }
    }
    {
        const g = hazardC.getContext('2d');
        g.fillStyle = '#d9a516'; g.fillRect(0, 0, 256, 256);
        g.fillStyle = '#16181b';
        for (let x = -256; x < 512; x += 128) {
            g.beginPath(); g.moveTo(x, 0); g.lineTo(x + 64, 0); g.lineTo(x - 192, 256); g.lineTo(x - 256, 256); g.closePath(); g.fill();
        }
    }
    {
        const g = woodC.getContext('2d');
        for (let y = 0; y < 512; y += 64) {
            g.fillStyle = `rgb(${120 + Math.floor(rnd() * 30)},${74 + Math.floor(rnd() * 16)},${38 + Math.floor(rnd() * 10)})`;
            g.fillRect(0, y, 512, 64);
            g.fillStyle = 'rgba(50,28,12,0.35)';
            for (let k = 0; k < 9; k++) g.fillRect(0, y + 4 + k * 7 + rnd() * 3, 512, 1);
            g.fillStyle = 'rgba(30,16,6,0.7)'; g.fillRect(0, y, 512, 2);
        }
    }

    // ---------- building tools ----------
    W.grassTile = () => grassC;             // the grass texture as a canvas, for lawns elsewhere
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
    const glowMats = new Map();
    W.glowMat = (color, day, night) => {
        // lamps made to the same recipe share one material, so that they are one
        // piece of drawing instead of dozens
        const key = color + '|' + day + '|' + night;
        if (glowMats.has(key)) return glowMats.get(key);
        const m = new THREE.MeshStandardMaterial({ color: 0x2a2a2a, emissive: color, emissiveIntensity: day, roughness: 0.5 });
        W.glow.push({ mat: m, day, night });
        glowMats.set(key, m);
        return m;
    };
    // ---------- lamps ----------
    // Every light in the scene is worked out for every pixel drawn, and a change
    // in how many are switched on makes the renderer rebuild every shader on
    // screen, which shows as a stall of a second or more. So the airport's lamps
    // only describe a place, a colour and a strength; they are never switched on
    // themselves. A fixed number of real lights always exists, and each frame
    // they stand at the lamp positions that matter most where you are (the
    // nearest and strongest), so the number of lights never changes.
    const lampSources = [], lampSpots = [], lampPool = [];
    let landingLight = null;
    W.light = (l, range) => { l.visible = false; lampSources.push({ l, range: range || 170 }); return l; };
    W.spot = (l) => { l.visible = false; lampSpots.push(l); return l; };
    W.finishLights = (scene) => {
        for (let i = 0; i < 3; i++) { const p = new THREE.PointLight(0xffffff, 0, 10, 2); lampPool.push(p); scene.add(p); }
        landingLight = new THREE.SpotLight(0xffffff, 0, 10, 0.3, 0.45, 2);   // for whichever aircraft needs its landing light
        scene.add(landingLight, landingLight.target);
    };
    const _lp = new THREE.Vector3(), ranked = [];
    W.tick.push((dt, focus) => {
        if (!focus || !landingLight) return;
        ranked.length = 0;
        for (const n of lampSources) {
            const l = n.l;
            if (l.intensity <= 0.01) continue;
            l.updateWorldMatrix(true, false);
            _lp.setFromMatrixPosition(l.matrixWorld);
            const dx = _lp.x - focus.x, dy = _lp.y - (focus.y + 1.5), dz = _lp.z - focus.z, d2 = dx * dx + dy * dy + dz * dz;
            if (d2 > n.range * n.range) continue;
            const worth = l.intensity / (d2 + 25);                        // how much it lights the spot you are standing in
            if (ranked.length >= lampPool.length && worth <= ranked[ranked.length - 1].worth) continue;
            ranked.push({ l, x: _lp.x, y: _lp.y, z: _lp.z, worth });
            ranked.sort((a, b) => b.worth - a.worth);
            if (ranked.length > lampPool.length) ranked.length = lampPool.length;
        }
        for (let i = 0; i < lampPool.length; i++) {
            const p = lampPool[i], r = ranked[i];
            if (!r) { p.intensity = 0; continue; }
            p.position.set(r.x, r.y, r.z);
            p.color.copy(r.l.color); p.intensity = r.l.intensity; p.distance = r.l.distance; p.decay = r.l.decay;
        }
        let best = null, bestWorth = 0;                                    // the landing light: the aircraft being flown, or the nearest with its light on
        for (const l of lampSpots) {
            if (l.intensity <= 0.01) continue;
            l.updateWorldMatrix(true, false);
            _lp.setFromMatrixPosition(l.matrixWorld);
            const dx = _lp.x - focus.x, dz = _lp.z - focus.z, worth = l.intensity / (dx * dx + dz * dz + 400);
            if (worth > bestWorth) { bestWorth = worth; best = { l, x: _lp.x, y: _lp.y, z: _lp.z }; }
        }
        if (best) {
            landingLight.position.set(best.x, best.y, best.z);
            landingLight.target.position.setFromMatrixPosition(best.l.target.matrixWorld);
            landingLight.color.copy(best.l.color); landingLight.intensity = best.l.intensity; landingLight.distance = best.l.distance;
            landingLight.angle = best.l.angle; landingLight.penumbra = best.l.penumbra; landingLight.decay = best.l.decay;
        } else landingLight.intensity = 0;
    });
    W.applyDayNight = () => {
        const n = W.night || 0, w = W.wetness || 0;
        for (const g of W.glow) g.mat.emissiveIntensity = g.day + (g.night - g.day) * n;
        for (const x of W.wet) x.mat.roughness = x.dry + (x.wet - x.dry) * w;
    };
    // a copy of a material whose maps repeat differently
    W.tiled = (base, rx, ry) => {
        const m = base.clone();
        for (const k of ['map', 'normalMap', 'roughnessMap']) if (m[k]) { m[k] = m[k].clone(); m[k].repeat.set(rx, ry || rx); m[k].needsUpdate = true; }
        return m;
    };
    // a lit sign: lines of [text, size, colour] on a dark board
    W.sign = (lines, w, h, o) => {
        o = o || {};
        const c = W.canvas(1024, Math.max(64, Math.round(1024 * h / w))), g = c.getContext('2d'), H = c.height;
        g.fillStyle = o.bg || '#14181d'; g.fillRect(0, 0, c.width, H);
        if (o.border !== false) { g.strokeStyle = o.border || '#e0b020'; g.lineWidth = H * 0.05; g.strokeRect(H * 0.06, H * 0.06, c.width - H * 0.12, H - H * 0.12); }
        g.textBaseline = 'middle';
        const total = lines.reduce((a, l) => a + (l[1] || 1), 0);
        let y = 0;
        for (const l of lines) {
            const f = (l[1] || 1) / total;
            let size = Math.round(H * f * (o.size || 0.72));
            const left = l[3] === 'left';
            for (let pass = 0; pass < 24; pass++) {                         // never wider than the board
                g.font = `bold ${size}px Arial, sans-serif`;
                if (g.measureText(l[0]).width <= c.width * (left ? 0.76 : 0.86)) break;
                size = Math.round(size * 0.9);
            }
            g.fillStyle = l[2] || o.color || '#f2c12e';
            g.textAlign = left ? 'left' : 'center';
            g.fillText(l[0], left ? H * 0.22 : c.width / 2, H * (y + f / 2));
            y += f;
        }
        const t = new THREE.CanvasTexture(c);
        t.colorSpace = THREE.SRGBColorSpace;
        t.anisotropy = 8;
        const day = o.day === undefined ? 0.35 : o.day;
        const m = new THREE.MeshStandardMaterial({ map: t, emissiveMap: t, emissive: 0xffffff, emissiveIntensity: day, roughness: 0.6 });
        if (o.night !== 0) W.glow.push({ mat: m, day, night: o.night || 2.2 });
        return new THREE.Mesh(new THREE.PlaneGeometry(w, h), m);
    };

    // Sweep a 2-D profile along a curve. profile: [[sideways, up], ...] offsets from
    // the path; up: which way is "up" for the profile. Front faces point towards up.
    W.curve = (pts) => new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(p[0], p[1], p[2])), false, 'centripetal');
    W.loft = (profile, curve, steps, up) => {
        up = up || UP;
        const pos = [], uv = [], idx = [], n = profile.length;
        const T = new THREE.Vector3(), U = new THREE.Vector3(), S = new THREE.Vector3(), p = new THREE.Vector3();
        const arc = [0];
        for (let j = 1; j < n; j++) arc.push(arc[j - 1] + Math.hypot(profile[j][0] - profile[j - 1][0], profile[j][1] - profile[j - 1][1]));
        const len = curve.getLength();
        for (let i = 0; i <= steps; i++) {
            const t = i / steps;
            curve.getPointAt(t, p);
            curve.getTangentAt(t, T);
            U.copy(up).addScaledVector(T, -up.dot(T));
            if (U.lengthSq() < 1e-8) U.set(1, 0, 0).addScaledVector(T, -T.x);
            U.normalize();
            S.crossVectors(T, U);
            for (let j = 0; j < n; j++) {
                pos.push(p.x + S.x * profile[j][0] + U.x * profile[j][1], p.y + S.y * profile[j][0] + U.y * profile[j][1], p.z + S.z * profile[j][0] + U.z * profile[j][1]);
                uv.push(arc[j], t * len);
            }
        }
        for (let i = 0; i < steps; i++) for (let j = 0; j < n - 1; j++) {
            const a = i * n + j, b = a + n;
            idx.push(a, a + 1, b, b, a + 1, b + 1);
        }
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
        g.setIndex(idx);
        g.computeVertexNormals();
        return g;
    };
    // an arc profile, left to right: rise is its height at the centre
    W.arc = (halfWidth, rise, steps) => Array.from({ length: steps + 1 }, (_, k) => {
        const x = -halfWidth + 2 * halfWidth * k / steps;
        return [x, rise * (1 - (x / halfWidth) * (x / halfWidth))];
    });

    // Combine static pieces into as few meshes as possible: every separate mesh
    // costs a draw call, and on a modest computer the processor's time spent
    // issuing draw calls is what limits the frame rate.
    // Two pieces count as alike when their materials look the same, even if they
    // were made separately, and even if their textures repeat a different number
    // of times: that repeat is baked into the vertices instead, so all the
    // concrete in the airport becomes one mesh, all the asphalt another, and so on.
    // Left alone: moving things, instanced and skinned things, anything with its
    // own drawing behaviour, and materials that change while the game runs.
    const TEX_SLOTS = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap', 'alphaMap', 'bumpMap',
        'clearcoatMap', 'clearcoatNormalMap', 'clearcoatRoughnessMap', 'sheenColorMap', 'sheenRoughnessMap', 'specularMap',
        'specularColorMap', 'specularIntensityMap', 'transmissionMap', 'thicknessMap'];
    const MAT_PROPS = ['type', 'roughness', 'metalness', 'emissiveIntensity', 'envMapIntensity', 'side', 'transparent', 'opacity',
        'depthWrite', 'depthTest', 'alphaTest', 'vertexColors', 'flatShading', 'clearcoat', 'clearcoatRoughness', 'ior', 'reflectivity',
        'sheen', 'sheenRoughness', 'transmission', 'blending', 'dithering', 'wireframe', 'toneMapped', 'forceSinglePass', 'premultipliedAlpha'];
    const plainTexture = (t) => {
        if (!t || !t.isTexture) return null;
        t.updateMatrix();
        const e = t.matrix.elements;
        return { turn: e[1] !== 0 || e[3] !== 0, sx: e[0], sy: e[4], ox: e[6], oy: e[7] };   // repeat and offset in uvs
    };
    const imageIds = new WeakMap();                 // a texture is known by the picture it carries, not by its own self:
    let imageCount = 0;                             // two textures over one picture are the same to the eye
    const imageId = (t) => {
        const d = t.source && t.source.data;
        if (!d || typeof d !== 'object') return t.source ? t.source.uuid : 'none';
        if (!imageIds.has(d)) imageIds.set(d, ++imageCount);
        return imageIds.get(d);
    };
    W.bake = (root) => {
        const merge = window.mergeGeometries;
        if (!merge) return 0;
        root.updateMatrixWorld(true);
        const live = new Set(W.live);
        for (const g of W.glow) live.add(g.mat);                     // their glow follows the clock, or blinks
        // nothing inside anything that moves is touched, down to the last lamp on an aircraft
        const moving = new Set();
        for (const a of W.animated) a.traverse((x) => moving.add(x));
        const groups = new Map();
        root.traverse((o) => {
            const m = o.material;
            if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh || moving.has(o) || !m || Array.isArray(m)) return;
            if (m.isShaderMaterial || m.onBeforeCompile !== THREE.Material.prototype.onBeforeCompile || Object.keys(m.userData).length) return;
            if (o.onBeforeRender !== THREE.Object3D.prototype.onBeforeRender || o.onBeforeShadow !== THREE.Object3D.prototype.onBeforeShadow) return;
            const g = o.geometry;
            if (!g.attributes || !g.attributes.position) return;
            // The repeat and offset shared by every texture of this material (they must
            // agree). They are written into the vertices, so pieces whose textures
            // repeat a different number of times can share one material after all.
            let uv = null, textured = false;
            for (const k of TEX_SLOTS) {
                const t = m[k];
                if (!t || !t.isTexture) continue;
                const p = plainTexture(t);
                if (p.turn) return;                                  // a rotated texture: leave this piece alone
                if ((t.channel || 0) !== 0) { if (p.sx !== 1 || p.sy !== 1 || p.ox !== 0 || p.oy !== 0) return; continue; }   // the second set of uvs, as it comes
                textured = true;
                if (p.sx === 1 && p.sy === 1 && p.ox === 0 && p.oy === 0) continue;
                if (uv && (uv.sx !== p.sx || uv.sy !== p.sy || uv.ox !== p.ox || uv.oy !== p.oy)) return;
                uv = p;
            }
            // only the vertex data the material uses is kept, so that pieces built in
            // different ways (with or without an index, with spare data attached) can join
            const keep = ['position', 'normal'];
            if (textured) keep.push('uv');
            if (TEX_SLOTS.some((k) => m[k] && m[k].isTexture && (m[k].channel || 0) === 1)) keep.push('uv1');
            if (m.vertexColors) keep.push('color');
            for (const k of keep) if (k !== 'normal' && !g.attributes[k]) return;
            let key;
            if (live.has(m)) key = 'live|' + m.uuid;                 // only with pieces using this very material
            else {
                const sig = [];
                for (const k of MAT_PROPS) sig.push(m[k]);
                sig.push(m.color.getHex(), m.emissive ? m.emissive.getHex() : '', m.normalScale ? m.normalScale.x + ',' + m.normalScale.y : '', m.envMap ? m.envMap.uuid : '');
                for (const k of TEX_SLOTS) { const t = m[k]; if (t && t.isTexture) sig.push(k, imageId(t), t.colorSpace, t.wrapS, t.wrapT, t.flipY, t.minFilter, t.magFilter, t.anisotropy, t.channel || 0); }
                key = sig.join(',');
            }
            key += '|' + keep.map((k) => k + (g.attributes[k] ? g.attributes[k].itemSize + (g.attributes[k].normalized ? 'n' : '') : '-')).join('.') + '|' + (o.castShadow ? 1 : 0) + '|' + o.renderOrder;
            if (!groups.has(key)) groups.set(key, { list: [], keep });
            groups.get(key).list.push({ o, e: uv || { sx: 1, sy: 1, ox: 0, oy: 0 } });
        });
        let saved = 0;
        for (const grp of groups.values()) {
            const list = grp.list;
            if (list.length < 2) continue;
            // pieces that already share one material need no new one; otherwise the
            // first material stands in for all of them, with its textures set to repeat once
            const firstMat = list[0].o.material;
            let mat = firstMat;
            if (list.some((x) => x.o.material !== firstMat)) {
                mat = firstMat.clone();
                for (const k of TEX_SLOTS) { const t = mat[k]; if (t && t.isTexture) { mat[k] = t.clone(); mat[k].repeat.set(1, 1); mat[k].offset.set(0, 0); mat[k].updateMatrix(); } }
            }
            const loose = list.some((x) => !x.o.geometry.index);     // joined pieces must all be indexed, or all not
            const parts = [];
            for (const { o, e } of list) {
                let geo = o.geometry.clone();
                if (loose && geo.index) { const flat = geo.toNonIndexed(); geo.dispose(); geo = flat; }
                for (const k of Object.keys(geo.attributes)) if (!grp.keep.includes(k)) geo.deleteAttribute(k);
                if (!geo.attributes.normal) geo.computeVertexNormals();
                geo.applyMatrix4(o.matrixWorld);
                const a = geo.attributes.uv;
                if (a) for (let i = 0; i < a.count; i++) a.setXY(i, a.getX(i) * e.sx + e.ox, a.getY(i) * e.sy + e.oy);   // the texture's repeat, written into the vertices
                parts.push(geo);
            }
            const geometry = merge(parts, false);
            for (const p of parts) p.dispose();
            if (!geometry) continue;
            const mesh = new THREE.Mesh(geometry, mat);
            mesh.castShadow = list[0].o.castShadow;
            mesh.receiveShadow = true;
            mesh.renderOrder = list[0].o.renderOrder;
            for (const { o } of list) o.removeFromParent();
            root.add(mesh);
            saved += list.length - 1;
        }
        W.baked = { meshes: groups.size, merged: saved };
        return saved;
    };

    // trees with crowns that move in the wind. list: [{ x, z }]. wood: far-away
    // woodland, drawn as one plain crown per tree without trunks or shadows.
    W.trees = (scene, list, wood) => {
        const put = (im, items, shadows) => { items.forEach((it, i) => W.put(im, i, it.x, it.y || 0, it.z, it.sx, it.sy, it.sz, it.ry, it.color)); scene.add(im); return W.finish(im, items.length, shadows); };
        const leaf = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, flatShading: true });
        leaf.onBeforeCompile = (sh) => {        // wind: the higher the branch, the more it moves
            sh.uniforms.uTime = W.windTime = { value: 0 };
            sh.uniforms.uWind = W.windStrength = { value: 1 };
            sh.vertexShader = 'uniform float uTime; uniform float uWind;\n' + sh.vertexShader.replace('#include <begin_vertex>', [
                'vec3 transformed = vec3(position);',
                '#ifdef USE_INSTANCING', 'float jsPhase = instanceMatrix[3][0] * 0.21 + instanceMatrix[3][2] * 0.17;', '#else', 'float jsPhase = 0.0;', '#endif',
                'float jsLift = max(0.0, position.y + 0.6);',
                'transformed.x += (sin(uTime * 1.7 + jsPhase) * 0.07 + sin(uTime * 3.9 + jsPhase * 1.3) * 0.02) * jsLift * uWind;',
                'transformed.z += cos(uTime * 1.3 + jsPhase * 0.7) * 0.05 * jsLift * uWind;'
            ].join('\n'));
        };
        leaf.customProgramCacheKey = () => 'wind';
        if (list && list.length) {
            const trunks = [], crowns = [];
            for (const t of list) {
                const s = R(0.85, 1.25), h = R(2.2, 4.0), r = R(2, 3.4);
                trunks.push({ x: t.x, z: t.z, sx: R(0.8, 1.2) * s, sy: s, sz: R(0.8, 1.2) * s });
                crowns.push({ x: t.x, y: 2.2 * s + h * 0.5, z: t.z, sx: r, sy: h, sz: r, ry: rnd() * 6.28, color: new THREE.Color().setHSL(R(0.23, 0.33), R(0.45, 0.62), R(0.13, 0.23)).getHex() });
            }
            put(W.inst(new THREE.CylinderGeometry(0.22, 0.34, 3, 7).translate(0, 1.5, 0), new THREE.MeshStandardMaterial({ color: 0x5a4330, roughness: 1 }), trunks.length), trunks);
            put(W.inst(new THREE.IcosahedronGeometry(1, 1), leaf, crowns.length), crowns);
        }
        if (wood && wood.length) {
            const crowns = wood.map((t) => ({ x: t.x, y: R(2.4, 4.4), z: t.z, sx: R(2.8, 4.8), sy: R(2.6, 4.8), sz: R(2.8, 4.8), ry: rnd() * 6.28, color: new THREE.Color().setHSL(R(0.24, 0.33), R(0.4, 0.58), R(0.11, 0.2)).getHex() }));
            put(W.inst(new THREE.IcosahedronGeometry(1, 0), leaf, crowns.length), crowns, false);
        }
        if (!W.windTick) { W.windTick = true; W.tick.push((dt) => { if (W.windTime) W.windTime.value += dt; }); }
    };

    // ---------- the layout, shared with the other airport files ----------
    const L = W.L = {
        runway: { x: 0, north: -2800, south: 200, width: 50 },
        taxi: { x: 85, width: 23 },
        apron: { x0: 100, x1: 330, z0: -350, z1: 300 },
        hangar: { w: 50, d: 48, eave: 13, rise: 7, xs: [143, 199], northDoor: -276, southDoor: -130 },
        term: { x0: 338, depth: 60, t1: [-104, 36], t2: [96, 236], forecourt: 428 },
        lane: { x: 248, zNorth: -203, zSouth: 280 },
        fence: { west: -150, east: 428, north: -2960, south: 330 }
    };
    W.L.stands = [0, 1, 2].map((k) => [L.term.t1[0] + 28 + 42 * k, L.term.t2[0] + 28 + 42 * k]);

    // A ground surface is subdivided into tiles of about 120 m. One pair of
    // triangles stretching for kilometres loses so much depth precision that a
    // paved area 4 cm above the grass would lose the depth test against it.
    const tiles = (size) => Math.max(1, Math.ceil(size / 120));
    // With vary set, the slab is shaded in slow irregular patches, so that the
    // repeat of its texture does not show across a large area.
    const slab = (x, z, w, d, mat, y, vary) => {
        const fine = vary ? Math.max(1, Math.ceil(w / 35)) : tiles(w), fineD = vary ? Math.max(1, Math.ceil(d / 35)) : tiles(d);
        const geo = new THREE.PlaneGeometry(w, d, fine, fineD);
        const m = new THREE.Mesh(geo, mat);
        if (vary) {
            const p = geo.attributes.position, col = new Float32Array(p.count * 3);
            for (let v = 0; v < p.count; v++) {
                const wx = x + p.getX(v), wz = z - p.getY(v);
                const k = 1 + 0.05 * Math.sin(wx * 0.021 + Math.sin(wz * 0.017) * 2) + 0.035 * Math.sin(wz * 0.029 + wx * 0.006) + 0.02 * Math.sin(wx * 0.11 + wz * 0.07);
                col[v * 3] = k; col[v * 3 + 1] = k; col[v * 3 + 2] = k;
            }
            geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
            mat.vertexColors = true;
        }
        m.rotation.x = -R2;
        m.position.set(x, y || 0.04, z);
        m.receiveShadow = true;
        return m;
    };

    W.build = function (scene) {
        const S = (m) => { scene.add(m); return m; };
        let sceneRef = scene;

        // ---------- ground: grass with large soft patches of different greens ----------
        const grassMat = new THREE.MeshStandardMaterial({ map: W.tex(grassC, 700), roughness: 1.0, metalness: 0, vertexColors: true });
        W.wet.push({ mat: grassMat, dry: 1.0, wet: 0.82 });
        const groundGeo = new THREE.PlaneGeometry(30000, 30000, 200, 200);
        {
            const pos = groundGeo.attributes.position, col = new Float32Array(pos.count * 3);
            const hash = (i, j) => { const s = Math.sin(i * 127.1 + j * 311.7) * 43758.5453; return s - Math.floor(s); };
            for (let v = 0; v < pos.count; v++) {
                const x = pos.getX(v), z = -pos.getY(v);
                const fi = Math.floor(x / 520), fj = Math.floor(z / 520);
                const h = hash(fi, fj), h2 = hash(fi + 7, fj + 3);
                const calm = (x > -700 && x < 1900 && z > -3200 && z < 800) ? 0.22 : 1;
                col[v * 3] = 1 + ((h - 0.5) * 0.36 + (h2 - 0.5) * 0.1) * calm;
                col[v * 3 + 1] = 1 + ((h2 - 0.5) * 0.24) * calm;
                col[v * 3 + 2] = 1 + ((h - 0.5) * 0.2) * calm;
            }
            groundGeo.setAttribute('color', new THREE.BufferAttribute(col, 3));
        }
        const ground = S(new THREE.Mesh(groundGeo, grassMat));
        ground.rotation.x = -R2;
        ground.receiveShadow = true;

        // ---------- materials ----------
        const cMaps = W.detailMaps(concreteH, 2.0), aMaps = W.detailMaps(asphaltH, 2.6);
        const concrete = new THREE.MeshStandardMaterial({ map: W.tex(concreteC, 1), normalMap: cMaps.normalMap, roughnessMap: cMaps.roughnessMap, normalScale: new THREE.Vector2(0.5, 0.5), roughness: 1.0, metalness: 0.0 });
        const asphalt = new THREE.MeshStandardMaterial({ map: W.tex(asphaltC, 1), normalMap: aMaps.normalMap, roughnessMap: aMaps.roughnessMap, normalScale: new THREE.Vector2(0.7, 0.7), roughness: 1.0, metalness: 0.0 });
        W.wet.push({ mat: concrete, dry: 0.95, wet: 0.38 }, { mat: asphalt, dry: 0.95, wet: 0.3 });
        // one tile of the concrete texture covers 10 m (slab joints every 5 m), of the asphalt 5 m
        const concreteAt = (w, d) => W.tiled(concrete, w / 10, d / 10), asphaltAt = (w, d) => W.tiled(asphalt, w / 5, d / 5);
        const M = W.M = {
            paint: new THREE.MeshStandardMaterial({ color: 0xe9e9e2, roughness: 0.75 }),
            yellow: new THREE.MeshStandardMaterial({ color: 0xe0b020, roughness: 0.75 }),
            red: new THREE.MeshStandardMaterial({ color: 0xc43a2a, roughness: 0.7 }),
            steel: new THREE.MeshStandardMaterial({ color: 0x9aa0a6, metalness: 0.8, roughness: 0.35 }),
            dark: new THREE.MeshStandardMaterial({ color: 0x3c4046, metalness: 0.6, roughness: 0.5 }),
            tyre: new THREE.MeshStandardMaterial({ color: 0x141414, roughness: 0.9 }),
            white: new THREE.MeshPhysicalMaterial({ color: 0xe9ecee, metalness: 0.5, roughness: 0.35, clearcoat: 0.8, clearcoatRoughness: 0.2 }),
            concreteBody: new THREE.MeshStandardMaterial({ map: W.tex(concreteC, 1, 1), color: 0xcfd0cb, roughness: 0.9 }),
            floor: (() => { const f = W.detailMaps(floorH, 3.0); return new THREE.MeshStandardMaterial({ map: W.tex(floorC, 1), normalMap: f.normalMap, roughnessMap: f.roughnessMap, normalScale: new THREE.Vector2(0.5, 0.5), roughness: 0.42, metalness: 0.0, envMapIntensity: 1.2 }); })(),
            paver: (() => { const f = W.detailMaps(paverC, 1.5); return new THREE.MeshStandardMaterial({ map: W.tex(paverC, 1), normalMap: f.normalMap, roughnessMap: f.roughnessMap, normalScale: new THREE.Vector2(0.8, 0.8), roughness: 1 }); })(),
            roof: (() => { const f = W.detailMaps(seamH, 3.0); return new THREE.MeshStandardMaterial({ map: W.tex(seamC, 1), normalMap: f.normalMap, roughnessMap: f.roughnessMap, normalScale: new THREE.Vector2(1.2, 1.2), roughness: 0.55, metalness: 0.6, side: THREE.DoubleSide }); })(),
            hazard: new THREE.MeshStandardMaterial({ map: W.tex(hazardC, 1), roughness: 0.8 }),
            wood: new THREE.MeshStandardMaterial({ map: W.tex(woodC, 1), roughness: 0.7 }),
            glass: new THREE.MeshPhysicalMaterial({ color: 0xbfd6e4, metalness: 0.0, roughness: 0.05, transparent: true, opacity: 0.32, envMapIntensity: 1.4, depthWrite: false }),
            glassDark: new THREE.MeshPhysicalMaterial({ color: 0x10161c, metalness: 0.6, roughness: 0.08 }),
            rubber: new THREE.MeshBasicMaterial({ color: 0x0c0d0e, transparent: true, opacity: 0.26, depthWrite: false })
        };
        M.concrete = (w, d) => concreteAt(w, d);
        M.asphalt = (w, d) => asphaltAt(w, d);
        const paint = (x, z, w, d, mat, y) => {
            const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d, tiles(w), tiles(d)), mat || M.paint);
            m.rotation.x = -R2;
            m.position.set(x, y || 0.09, z);
            m.receiveShadow = true;
            return S(m);
        };
        const flat = (x, z, w, d, mat, y) => {
            const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d, 2, 2), mat);
            m.rotation.x = -R2;
            m.position.set(x, y, z);
            m.receiveShadow = true;
            return S(m);
        };
        const box = (w, h, d, mat, x, y, z) => {
            const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
            m.position.set(x, y + h / 2, z);
            m.castShadow = true;
            m.receiveShadow = true;
            return m;
        };
        W.tool = { S, paint, flat, box };

        // ---------- runway: 3,000 m, threshold piano keys, aiming points, numbers ----------
        const RW = L.runway, zMid = (RW.north + RW.south) / 2, RWlen = RW.south - RW.north;
        S(slab(RW.x, zMid, RW.width, RWlen, asphaltAt(RW.width, RWlen)));
        for (const s of [-1, 1]) S(slab(RW.x + s * 30, zMid, 10, RWlen, asphaltAt(10, RWlen), 0.035));   // shoulders
        for (let z = RW.south - 70; z > RW.north + 60; z -= 60) paint(RW.x, z, 0.9, 30);                     // centre line
        paint(-23.5, zMid, 0.9, RWlen - 20); paint(23.5, zMid, 0.9, RWlen - 20);                            // edge lines
        const numberTex = (text) => {
            const c = W.canvas(256, 128), g = c.getContext('2d');
            g.fillStyle = '#e9e9e2';
            g.font = 'bold 112px Arial, sans-serif';
            g.textAlign = 'center'; g.textBaseline = 'middle';
            g.fillText(text, 128, 68);
            const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
        };
        const rubber = [];
        for (const [zE, inward, text] of [[RW.south, -1, '36'], [RW.north, 1, '18']]) {
            for (const s of [-1, 1]) {
                for (let i = 0; i < 6; i++) paint(4 + i * 3.6 * s, zE + inward * 21, 1.8, 24);               // threshold keys
                paint(11 * s, zE + inward * 400, 6, 45);                                                      // aiming point
                for (let k = 0; k < 3; k++) paint(8 * s, zE + inward * (150 + k * 150), 2.6, 22);              // touchdown bars
                for (let k = 0; k < 2; k++) paint(14 * s, zE + inward * (150 + k * 150), 2.6, 22);
                paint(20 * s, zE + inward * 150, 2.6, 22);
            }
            const m = new THREE.Mesh(new THREE.PlaneGeometry(16, 8), new THREE.MeshStandardMaterial({ map: numberTex(text), transparent: true, roughness: 0.8 }));
            m.rotation.set(-R2, 0, inward < 0 ? 0 : Math.PI);
            m.position.set(0, 0.1, zE + inward * 52);
            S(m);
            for (let k = 0; k < 26; k++) rubber.push([R(-12, 12), zE + inward * R(180, 700), R(1.4, 3.2), R(14, 40)]);
        }
        {   // tyre rubber laid down in the touchdown zones
            const c = W.canvas(64, 64), g = c.getContext('2d');
            const gr = g.createRadialGradient(32, 32, 4, 32, 32, 32);
            gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
            g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
            const alpha = new THREE.CanvasTexture(c);
            const im = W.inst(new THREE.PlaneGeometry(1, 1).rotateX(-R2), new THREE.MeshBasicMaterial({ color: 0x0c0d0e, transparent: true, opacity: 0.24, alphaMap: alpha, depthWrite: false }), rubber.length);
            rubber.forEach((r, i) => W.put(im, i, r[0], 0.085, r[1], r[2], 1, r[3]));
            S(im);
            W.finish(im, rubber.length, false);
        }

        // ---------- taxiways: a full-length parallel one and its links to the runway ----------
        const TX = L.taxi;
        S(slab(TX.x, zMid + 40, TX.width, RWlen - 160, asphaltAt(TX.width, RWlen - 160)));
        for (let z = RW.south - 40; z > RW.north + 80; z -= 18) paint(TX.x, z, 0.5, 9, M.yellow, 0.085);
        for (const z of [RW.south - 40, -203, -1000, -2000, RW.north + 40]) {
            const w = z === -203 ? 15 : TX.x + 12;
            S(slab((RW.x + TX.x) / 2, z, w, 18, asphaltAt(w, 18)));
            paint((RW.x + TX.x) / 2, z, w - 4, 0.5, M.yellow, 0.085);
        }
        for (const z of [-800, -1700, -2500]) {                                   // angled rapid exits
            const a = W.loft([[-9, 0], [9, 0]], W.curve([[RW.x, 0.04, z], [40, 0.04, z - 22], [TX.x, 0.04, z - 46]]), 14);
            const m = new THREE.Mesh(a, asphaltAt(20, 60));
            m.receiveShadow = true;
            S(m);
            paint(TX.x, z - 60, 0.5, 40, M.yellow, 0.085);
        }

        // ---------- apron ----------
        const AP = L.apron;
        S(slab((AP.x0 + AP.x1) / 2, (AP.z0 + AP.z1) / 2, AP.x1 - AP.x0, AP.z1 - AP.z0, concreteAt(AP.x1 - AP.x0, AP.z1 - AP.z0), 0.04, true));
        S(slab(86.5, -203, 27, 23, asphaltAt(27, 23)));
        S(slab(86.5, 280, 27, 23, asphaltAt(27, 23)));
        paint((100 + L.lane.x) / 2, -203, L.lane.x - 100, 0.45, M.yellow, 0.085);          // east-west service lane
        paint((100 + L.lane.x) / 2, 280, L.lane.x - 100, 0.45, M.yellow, 0.085);
        paint(L.lane.x, (L.lane.zNorth + L.lane.zSouth) / 2, 0.45, L.lane.zSouth - L.lane.zNorth, M.yellow, 0.085);
        for (const cx of L.hangar.xs) {                                                  // lead-out lines from the hangar doors
            paint(cx, (L.hangar.northDoor + L.lane.zNorth) / 2, 0.45, L.hangar.northDoor - L.lane.zNorth, M.yellow, 0.085);
            paint(cx, (L.hangar.southDoor + L.lane.zNorth) / 2, 0.45, L.lane.zNorth - L.hangar.southDoor, M.yellow, 0.085);
        }

        // ---------- runway, taxiway and approach lights ----------
        const lamp = {};
        const at = (kind, x, y, z) => { (lamp[kind] = lamp[kind] || []).push(x, y, z); };
        for (let z = RW.north + 10; z < RW.south; z += 60) { at('edge', -26.5, 0.35, z); at('edge', 26.5, 0.35, z); }
        for (let z = RW.north + 30, k = 0; z < RW.south; z += 30, k++) {
            const near = Math.min(z - RW.north, RW.south - z) < 900;
            at(near && k % 2 ? 'centreRed' : 'centre', 0, 0.15, z);
        }
        for (const [zE, inward] of [[RW.south, -1], [RW.north, 1]]) {
            for (let x = -24; x <= 24; x += 3) { at('threshold', x, 0.35, zE + inward * 1.5); at('end', x, 0.35, zE - inward * 1.5); }
            for (let d = 60; d <= 420; d += 30) for (const x of [-6, -3, 0, 3, 6]) at('approach', x, 1.2, zE - inward * d);
            for (let k = 0; k < 4; k++) at('papi', -42, 0.9, zE + inward * (420 + k * 9));
        }
        for (let z = RW.north + 40; z < RW.south - 40; z += 30) at('taxiCentre', TX.x, 0.12, z);
        for (let z = RW.north + 40; z < RW.south - 40; z += 60) { at('taxiEdge', TX.x - 12.5, 0.3, z); at('taxiEdge', TX.x + 12.5, 0.3, z); }
        const lampGeo = new THREE.SphereGeometry(0.24, 8, 6);
        for (const [kind, color, day, night] of [['edge', 0xfff1c8, 0.25, 6], ['centre', 0xfff1c8, 0.2, 6], ['centreRed', 0xff3020, 0.3, 6], ['threshold', 0x35ff70, 0.35, 6], ['end', 0xff2010, 0.35, 6],
            ['approach', 0xfff4dc, 0.4, 9], ['taxiCentre', 0x35ff70, 0.25, 5], ['taxiEdge', 0x3a6bff, 0.3, 6], ['papi', 0xfff4dc, 0.5, 8]]) {
            const a = lamp[kind];
            if (!a) continue;
            const im = W.inst(lampGeo, W.glowMat(color, day, night), a.length / 3);
            for (let i = 0; i < a.length; i += 3) W.put(im, i / 3, a[i], a[i + 1], a[i + 2], 1, 1, 1);
            S(im);
            W.finish(im, a.length / 3, false);
        }
        if (lamp.approach) {                                    // the approach bars stand on short posts
            const a = lamp.approach, im = W.inst(new THREE.CylinderGeometry(0.06, 0.08, 1, 5).translate(0, 0.5, 0), M.steel, a.length / 3);
            for (let i = 0; i < a.length; i += 3) W.put(im, i / 3, a[i], 0, a[i + 2], 1, 1, 1);
            S(im);
            W.finish(im, a.length / 3, false);
        }
        if (lamp.papi) {
            const a = lamp.papi, im = W.inst(new THREE.BoxGeometry(1.4, 0.7, 0.9), M.dark, a.length / 3);
            for (let i = 0; i < a.length; i += 3) W.put(im, i / 3, a[i], a[i + 1] - 0.2, a[i + 2], 1, 1, 1);
            S(im);
            W.finish(im, a.length / 3);
        }

        // ---------- the rest of the airport, then the final tidy-up ----------
        if (JS.Airport) JS.Airport.build(scene);
        if (JS.Grounds) JS.Grounds.build(scene);
        W.bake(scene);
        return sceneRef;
    };
})();

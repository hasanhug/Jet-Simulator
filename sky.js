/* sky.js — sun, moon and stars on a 24-hour clock, the weather, and the small
 * particles that hang in the air. The sun is a physical sky model (three.js Sky);
 * everything else takes its colour and strength from the sun's elevation.
 */
(function () {
    'use strict';
    const JS = (window.JS = window.JS || {});
    const W = (JS.World = JS.World || {});
    const clamp = THREE.MathUtils.clamp, lerp = THREE.MathUtils.lerp, D2R = Math.PI / 180;
    const C = (h) => new THREE.Color(h);

    const PAL = { // day / dusk / night colours
        fog: [C(0xc5d8ea), C(0xe0a982), C(0x070b14)],
        hemiSky: [C(0xbcd9ff), C(0xe0b08c), C(0x101a30)],
        hemiGround: [C(0x6b7a52), C(0x5a4636), C(0x05070a)],
        sunLow: C(0xff9a4a), sunHigh: C(0xfff4e2)
    };
    const mix3 = (arr, dayF, duskF) => arr[0].clone().multiplyScalar(dayF)
        .add(arr[1].clone().multiplyScalar(duskF)).add(arr[2].clone().multiplyScalar(Math.max(0, 1 - dayF - duskF)));

    class DayNight {
        constructor(scene, renderer) {
            this.scene = scene;
            this.renderer = renderer;
            this.hours = 15.3;        // start mid-afternoon
            this.speed = 1 / 180;     // game hours per real second: a day lasts 72 minutes (T skips 3 hours)
            this.raining = false;
            this.wet = 0;             // eased 0..1, read by ground materials
            this.night = 0;
            this.tune = { sun: 1, hemi: 1, exp: 1, ray: 1, turb: 1 };

            this.sky = new Sky();
            this.sky.scale.setScalar(450000);
            // The sky model is several times brighter than sunlit ground, which
            // washes the picture out. Bring it down to a believable level; the
            // environment map that lights every material is rendered from it too.
            this.sky.material.onBeforeCompile = (sh) => {
                sh.fragmentShader = sh.fragmentShader.replace('gl_FragColor = vec4( retColor, 1.0 );', 'gl_FragColor = vec4( retColor * 0.42, 1.0 );');
            };
            scene.add(this.sky);
            this.u = this.sky.material.uniforms;

            this.sun = new THREE.DirectionalLight(0xffffff, 2);
            this.sun.castShadow = true;
            const sh = this.sun.shadow;
            sh.mapSize.set(2048, 2048);
            sh.camera.near = 1;
            sh.camera.far = 1600;
            sh.bias = -0.0004;
            sh.normalBias = 0.5;
            scene.add(this.sun, this.sun.target);
            this.moon = new THREE.DirectionalLight(0x9db4ff, 0);
            this.moon.position.set(-300, 520, 240);
            scene.add(this.moon);
            this.hemi = new THREE.HemisphereLight(0xbcd9ff, 0x6b7a52, 0.7);
            scene.add(this.hemi);

            // stars on a dome
            const n = 2600, sp = new Float32Array(n * 3);
            for (let i = 0; i < n; i++) {
                const t = Math.random() * Math.PI * 2, p = Math.acos(1 - Math.random() * 0.98); // whole upper dome
                sp[i * 3] = 9000 * Math.sin(p) * Math.cos(t);
                sp[i * 3 + 1] = 9000 * Math.cos(p);
                sp[i * 3 + 2] = 9000 * Math.sin(p) * Math.sin(t);
            }
            const sg = new THREE.BufferGeometry();
            sg.setAttribute('position', new THREE.BufferAttribute(sp, 3));
            this.stars = new THREE.Points(sg, new THREE.PointsMaterial({ color: 0xdfe8ff, size: 22, sizeAttenuation: true, transparent: true, opacity: 0, fog: false, depthWrite: false }));
            scene.add(this.stars);

            // the environment map that PBR materials reflect is rendered from the sky itself
            this.pmrem = new THREE.PMREMGenerator(renderer);
            this.envScene = new THREE.Scene();
            this.envTarget = null;
            this.lastEnvHours = -99;

            this.makeParticles(scene);
            this.makeClouds(scene);
        }

        // Three decks of procedural, seamless cloud cover at different heights,
        // drifting with the wind. Each follows the viewer so the sky is never empty.
        makeClouds(scene) {
            const tex = (() => {
                const n = 512, c = document.createElement('canvas');
                c.width = c.height = n;
                const g = c.getContext('2d'), img = g.createImageData(n, n), d = img.data;
                const layers = [[4, 0.5], [8, 0.26], [16, 0.15], [32, 0.09]].map(([cells, a]) => ({ cells, a, grid: Float32Array.from({ length: cells * cells }, Math.random) }));
                const at = (o, i, j) => o.grid[((j % o.cells) + o.cells) % o.cells * o.cells + ((i % o.cells) + o.cells) % o.cells];
                const value = (o, u, v) => {
                    const x = u * o.cells, y = v * o.cells, x0 = Math.floor(x), y0 = Math.floor(y);
                    const fx = x - x0, fy = y - y0, sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
                    return (at(o, x0, y0) * (1 - sx) + at(o, x0 + 1, y0) * sx) * (1 - sy) + (at(o, x0, y0 + 1) * (1 - sx) + at(o, x0 + 1, y0 + 1) * sx) * sy;
                };
                for (let j = 0; j < n; j++) {
                    for (let i = 0; i < n; i++) {
                        const u = i / n, v = j / n;
                        let t = 0;
                        for (const o of layers) t += o.a * value(o, u, v);
                        // soft bodies with denser hearts: 0 below the cloud base, 1 in the middle
                        const k = Math.min(1, Math.max(0, (t - 0.47) / 0.2)), body = k * k * (3 - 2 * k);
                        const p = (j * n + i) * 4, shade = 200 + 55 * Math.min(1, Math.max(0, (t - 0.6) / 0.12));
                        d[p] = d[p + 1] = d[p + 2] = shade;
                        d[p + 3] = 255 * body;
                    }
                }
                g.putImageData(img, 0, 0);
                const t = new THREE.CanvasTexture(c);
                t.wrapS = t.wrapT = THREE.RepeatWrapping;
                return t;
            })();
            this.clouds = [[1700, 5, 0.9], [2500, 8, 0.75], [3600, 12, 0.6]].map(([height, repeat, cover], k) => {
                const map = tex.clone();
                map.needsUpdate = true;
                map.repeat.set(repeat, repeat);
                map.offset.set(k * 0.37, k * 0.61);
                // fades into the distance fog; drawn before other transparent
                // objects (lower render order) so it never veils something nearer
                const m = new THREE.Mesh(new THREE.PlaneGeometry(90000, 90000),
                    new THREE.MeshBasicMaterial({ map, transparent: true, opacity: cover, depthWrite: false, side: THREE.DoubleSide, color: 0xffffff }));
                m.rotation.x = -Math.PI / 2;
                m.position.y = height;
                m.renderOrder = -2;
                scene.add(m);
                return { mesh: m, map, cover, height, drift: 0.0016 + k * 0.0011 };
            });
        }

        makeParticles(scene) {
            const rainN = 2600, rp = new Float32Array(rainN * 3);
            for (let i = 0; i < rainN * 3; i++) rp[i] = (Math.random() - 0.5) * 70;
            const rg = new THREE.BufferGeometry();
            rg.setAttribute('position', new THREE.BufferAttribute(rp, 3));
            this.rain = new THREE.Points(rg, new THREE.PointsMaterial({ color: 0xb9cfe3, size: 0.17, transparent: true, opacity: 0.5, depthWrite: false }));
            this.rain.visible = false;
            this.rain.frustumCulled = false;
            scene.add(this.rain);

            // dust motes drifting close to the viewer, bright only in sunshine
            const dn = 240, dp = new Float32Array(dn * 3), dv = new Float32Array(dn * 3);
            for (let i = 0; i < dn; i++) {
                dp[i * 3] = (Math.random() - 0.5) * 16; dp[i * 3 + 1] = Math.random() * 5 + 0.2; dp[i * 3 + 2] = (Math.random() - 0.5) * 16;
                dv[i * 3] = (Math.random() - 0.5) * 0.25; dv[i * 3 + 1] = 0.03 + Math.random() * 0.06; dv[i * 3 + 2] = (Math.random() - 0.5) * 0.25;
            }
            const dg = new THREE.BufferGeometry();
            dg.setAttribute('position', new THREE.BufferAttribute(dp, 3));
            this.dustVel = dv;
            const dot = document.createElement('canvas');
            dot.width = dot.height = 32;
            const g = dot.getContext('2d');
            const gr = g.createRadialGradient(16, 16, 0, 16, 16, 16);
            gr.addColorStop(0, 'rgba(255,255,255,1)');
            gr.addColorStop(1, 'rgba(255,255,255,0)');
            g.fillStyle = gr;
            g.fillRect(0, 0, 32, 32);
            this.dust = new THREE.Points(dg, new THREE.PointsMaterial({
                map: new THREE.CanvasTexture(dot), color: 0xfff3d0, size: 0.06, transparent: true, opacity: 0,
                depthWrite: false, blending: THREE.AdditiveBlending
            }));
            this.dust.frustumCulled = false;
            this.dustCount = dn;
            scene.add(this.dust);
        }

        // focus: point the shadow camera and the particles are centred on; range: metres it must cover
        update(dt, focus, range) {
            this.hours = (this.hours + dt * this.speed) % 24;
            const h = this.hours;
            const t = (h - 6) / 12;                               // 0 sunrise .. 1 sunset
            const elev = 66 * Math.sin(Math.PI * t);              // degrees, negative at night
            const azim = 90 + 180 * t;
            const sunDir = new THREE.Vector3().setFromSphericalCoords(1, (90 - elev) * D2R, azim * D2R);
            this.u.sunPosition.value.copy(sunDir);

            // how much of each: night grows as the sun drops, day as it climbs, dusk is what is left
            const night = clamp(-elev / 9, 0, 1);
            const day = clamp((elev - 2) / 24, 0, 1) * (1 - night);
            const dusk = 1 - day - night;
            this.night = night;
            this.day = day;
            const overcast = this.raining ? 1 : 0;
            const tn = this.tune;                 // multipliers, all 1 unless adjusted for testing
            this.u.turbidity.value = lerp(lerp(2.6, 7, dusk), 14, overcast) * tn.turb;
            this.u.rayleigh.value = lerp(lerp(lerp(2.2, 2.8, dusk), 0.03, night), 0.4, overcast) * tn.ray;
            this.u.mieCoefficient.value = lerp(lerp(0.004, 0.022, dusk), 0.03, overcast);
            this.u.mieDirectionalG.value = 0.8;

            // key light follows the sun; a clouded sky cuts it down
            this.sun.intensity = 2.4 * Math.pow(clamp(elev / 10, 0, 1), 0.65) * (1 - 0.72 * overcast) * tn.sun;
            this.sun.color.copy(PAL.sunLow).lerp(PAL.sunHigh, clamp(elev / 35, 0, 1));
            // The sun always casts its shadow. Switching that off at night would make
            // the renderer rebuild every shader, twice a day; the picture pass simply
            // skips the shadow drawing while the sun is down (see index.html).
            const half = range;
            const sc = this.sun.shadow.camera;
            if (Math.abs(sc.right - half) > 1) {
                sc.left = -half; sc.right = half; sc.top = half; sc.bottom = -half;
                sc.updateProjectionMatrix();
            }
            // snap the shadow box to whole metres so edges do not shimmer
            const fx = Math.round(focus.x), fz = Math.round(focus.z);
            this.sun.position.set(fx + sunDir.x * 700, sunDir.y * 700, fz + sunDir.z * 700);
            this.sun.target.position.set(fx, 0, fz);
            // whether this frame has left the shadows behind: the box has moved on to
            // another metre, or the sun has moved by about a tenth of a degree
            const stamp = fx + '|' + fz + '|' + Math.round(sunDir.x * 500) + Math.round(sunDir.y * 500) + Math.round(sunDir.z * 500);
            this.shadowMoved = stamp !== this.shadowStamp;
            this.shadowStamp = stamp;

            this.moon.intensity = 0.55 * night;
            this.hemi.color.copy(mix3(PAL.hemiSky, day, dusk));
            this.hemi.groundColor.copy(mix3(PAL.hemiGround, day, dusk));
            this.hemi.intensity = (0.16 + 0.5 * day) * (1 - 0.3 * overcast) * tn.hemi;   // moonlit night stays readable
            this.stars.material.opacity = clamp((night - 0.25) / 0.6, 0, 1) * (1 - overcast);

            const fogC = mix3(PAL.fog, day * (1 - overcast), dusk);
            const f = this.scene.fog;
            if (f) {
                f.color.copy(fogC);
                f.near = lerp(lerp(2600, 700, night), 160, overcast);
                f.far = lerp(lerp(19000, 7000, night), 2600, overcast);
            }
            this.renderer.toneMappingExposure = (0.42 + 0.62 * night) * tn.exp;
            this.wet += ((this.raining ? 1 : 0) - this.wet) * Math.min(1, dt * 0.25);

            // reflect the current sky in every PBR material, a few times an hour
            if (Math.abs(h - this.lastEnvHours) > 0.25) {
                this.lastEnvHours = h;
                this.envScene.add(this.sky);
                const old = this.envTarget;
                this.envTarget = this.pmrem.fromScene(this.envScene);
                this.scene.environment = this.envTarget.texture;
                this.scene.add(this.sky);
                if (old) old.dispose();
            }

            // particles
            this.rain.visible = this.raining;
            this.dust.visible = !this.raining && this.dustAllowed !== false;
            if (this.raining) {
                const p = this.rain.geometry.attributes.position.array;
                for (let i = 0; i < p.length; i += 3) {
                    p[i + 1] -= 26 * dt;
                    if (p[i + 1] < -2) p[i + 1] += 34;
                }
                this.rain.geometry.attributes.position.needsUpdate = true;
                this.rain.position.set(focus.x, focus.y + 6, focus.z);
            } else {
                const p = this.dust.geometry.attributes.position.array;
                for (let i = 0; i < p.length; i += 3) {
                    p[i] += this.dustVel[i] * dt; p[i + 1] += this.dustVel[i + 1] * dt; p[i + 2] += this.dustVel[i + 2] * dt;
                    if (p[i + 1] > 5.5) p[i + 1] = 0.2;
                    if (p[i] > 8) p[i] -= 16; else if (p[i] < -8) p[i] += 16;
                    if (p[i + 2] > 8) p[i + 2] -= 16; else if (p[i + 2] < -8) p[i + 2] += 16;
                }
                this.dust.geometry.attributes.position.needsUpdate = true;
                this.dust.position.set(focus.x, focus.y, focus.z);
                this.dust.material.opacity = 0.2 * day * (1 - overcast);
            }

            // clouds: white in sunshine, warm at dusk, grey under rain, faint by moonlight
            const cc = new THREE.Color(0xffffff).multiplyScalar(0.1 + 0.9 * day + 0.06 * dusk)
                .lerp(PAL.sunLow, dusk * 0.45).lerp(new THREE.Color(0x6a7078), overcast * 0.85).lerp(new THREE.Color(0x2a3346), night * 0.9);
            const wind = 1 + this.wet * 2.5;
            for (const c of this.clouds) {
                c.map.offset.x += c.drift * dt * wind;
                c.map.offset.y += c.drift * 0.35 * dt * wind;
                c.mesh.position.x = focus.x;
                c.mesh.position.z = focus.z;
                c.mesh.material.color.copy(cc);
                c.mesh.material.opacity = c.cover * (0.55 + 0.45 * day) * (1 + 0.45 * overcast);
                c.mesh.visible = Math.abs(focus.y - c.height) > 60;      // not while flying through the deck
            }
        }

    }

    JS.DayNight = DayNight;
})();

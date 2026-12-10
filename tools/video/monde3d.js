"use strict";
/* Monde 3D des vidéos (styles « 3d » et « 3d-toon ») : Three.js (lib/three.min.js, licence MIT).
   Un personnage articulé qui porte le produit, 8 décors (rue, nuit, parc, neige, plage, défilé, studio, toits)
   tirés au hasard ou imposés, et les plans de caméra du montage d'anim.html (dont il utilise les globales). */
const M3D = (() => {
  const T = THREE, PI = Math.PI;
  const DECORS = ["rue", "nuit", "parc", "neige", "plage", "defile", "studio", "toits"];
  let R = null, S = null, CAM = null, soleil = null, hemi = null, ciel = null;
  let perso = null, carte3d = null, voile = null, cfg = null, anim = [], TOON = false, GRAD = null, contourMat = null;
  let CW = 0, CH = 0, VIGNETTE = null;                       // taille (px) de la texture de la carte produit, marges comprises
  let POP = false, BLOC = false, TRAME = false, SPOTS = null, FOCUS3 = null, persos = [];   // style « pop » (trame), plans à plusieurs personnages
  const MARGE = 80;
  const v3 = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z);

  /* ============================================================ matériaux, formes, textures */
  function mat(c, o = {}) {
    const base = { color: new T.Color(c), side: o.side ?? T.FrontSide, transparent: !!o.transparent, opacity: o.opacity ?? 1 };
    if (o.map) base.map = o.map;
    if (o.basic) return new T.MeshBasicMaterial({ ...base, fog: o.fog ?? true, depthWrite: o.depthWrite ?? true, toneMapped: o.toneMapped ?? true });
    const em = o.emissive ? { emissive: new T.Color(o.emissive), emissiveIntensity: o.emissiveInt ?? 1, emissiveMap: o.emissiveMap || null } : {};
    if (POP) { const m = new T.MeshToonMaterial({ ...base, ...em, gradientMap: TRAME && o.trame !== false ? null : GRAD }); return TRAME && o.trame !== false ? trame(m) : m; }
    if (TOON) return new T.MeshToonMaterial({ ...base, ...em, gradientMap: GRAD });
    if (o.tissu) return new T.MeshPhysicalMaterial({ ...base, roughness: .82, sheen: .6, sheenRoughness: .55, sheenColor: new T.Color("#ffffff").multiplyScalar(.22) });
    return new T.MeshStandardMaterial({ ...base, ...em, roughness: o.rough ?? .7, metalness: o.metal ?? 0 });
  }
  // trame : les ombres sont faites de points (comme une affiche imprimée), dont la taille suit la lumière
  const UPOP = { uLit: { value: new T.Color(1, 1, 1) }, uCell: { value: 13 }, uTeinte: { value: new T.Color(.5, .44, .74) } };
  function trame(m) {
    m.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, UPOP);
      sh.fragmentShader = sh.fragmentShader
        .replace("#include <gradientmap_pars_fragment>", "vec3 getGradientIrradiance(vec3 n, vec3 l) { return vec3(smoothstep(-.25, .45, dot(n, l))); }\nuniform vec3 uLit; uniform float uCell; uniform vec3 uTeinte;")
        .replace("vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + totalEmissiveRadiance;", `
          vec3 clair = reflectedLight.indirectDiffuse + diffuseColor.rgb * uLit + totalEmissiveRadiance;
          float la = dot(diffuseColor.rgb * uLit, vec3(.299, .587, .114)) + 1e-4;
          float om = 1. - clamp(dot(reflectedLight.directDiffuse, vec3(.299, .587, .114)) / la, 0., 1.);
          vec2 q = mat2(.8660254, .5, -.5, .8660254) * gl_FragCoord.xy / uCell;
          float d = length(fract(q) - .5), rad = .44 * sqrt(om), aa = .09;
          float pt = 1. - smoothstep(rad - aa, rad + aa, d);
          vec3 outgoingLight = mix(clair, clair * uTeinte, pt * smoothstep(.02, .12, om));`);
    };
    m.customProgramCacheKey = () => "trame";
    return m;
  }
  function sansTrame(f) { const t = TRAME; TRAME = false; try { return f(); } finally { TRAME = t; } }
  function mesh(geo, m, parent, x = 0, y = 0, z = 0, o = {}) {
    const me = new T.Mesh(geo, m);
    me.position.set(x, y, z);
    me.castShadow = o.ombre ?? true; me.receiveShadow = o.recoit ?? true;
    if (TOON && o.contour) { const c = new T.Mesh(geo, contourMat); c.castShadow = false; c.receiveShadow = false; me.add(c); }
    if (parent) parent.add(me);
    return me;
  }
  const boite = (w, h, d, m, p, x, y, z, o) => mesh(new T.BoxGeometry(w, h, d), m, p, x, y, z, o);
  const rboite = (w, h, d, r, m, p, x, y, z, o) => mesh(new T.RoundedBoxGeometry(w, h, d, 3, r), m, p, x, y, z, o);
  const cyl = (rt, rb, h, m, p, x, y, z, o = {}) => mesh(new T.CylinderGeometry(rt, rb, h, o.seg || 20, 1, !!o.ouvert), m, p, x, y, z, o);
  const boule = (r, m, p, x, y, z, o = {}) => mesh(new T.SphereGeometry(r, o.seg || 24, Math.round((o.seg || 24) * .66)), m, p, x, y, z, o);
  function capsule(r, len, m, p, o = {}) {        // segment de membre : l'articulation est en haut (0,0,0)
    const geo = new T.CapsuleGeometry(r, len, 6, 18); geo.translate(0, -len / 2, 0);
    return mesh(geo, m, p, 0, 0, 0, { contour: true, ...o });
  }
  function toile(w, h, f) {
    const c = document.createElement("canvas"); c.width = w; c.height = h;
    f(c.getContext("2d"), w, h);
    const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8;
    return t;
  }
  function repete(t, rx, ry) { t.wrapS = t.wrapT = T.RepeatWrapping; t.repeat.set(rx, ry); return t; }
  function bruitTex(col, force = .06, taille = 256, grain = 3, r = rng(9)) {
    return toile(taille, taille, (x, w, h) => {
      x.fillStyle = col; x.fillRect(0, 0, w, h);
      for (let i = 0; i < w * h / 6; i++) { x.fillStyle = r() < .5 ? `rgba(0,0,0,${r() * force})` : `rgba(255,255,255,${r() * force})`; x.fillRect(r() * w, r() * h, grain, grain); }
    });
  }
  let LUEUR = null;
  function lueur(col, taille, p, x, y, z, op = 1) {           // halo lumineux (sprite additif)
    if (!LUEUR) LUEUR = toile(128, 128, (x, w) => { const gr = x.createRadialGradient(64, 64, 0, 64, 64, 64); gr.addColorStop(0, "rgba(255,255,255,1)"); gr.addColorStop(.25, "rgba(255,255,255,.45)"); gr.addColorStop(1, "rgba(255,255,255,0)"); x.fillStyle = gr; x.fillRect(0, 0, w, w); });
    const s = new T.Sprite(new T.SpriteMaterial({ map: LUEUR, color: new T.Color(col), blending: T.AdditiveBlending, depthWrite: false, transparent: true, opacity: op, fog: false }));
    s.scale.set(taille, taille, 1); s.position.set(x, y, z); p.add(s); return s;
  }
  function flaque(col, rayon, p, x, z, op = .5) {             // tache de lumière au sol
    const m = new T.MeshBasicMaterial({ map: LUEUR, color: new T.Color(col), blending: T.AdditiveBlending, depthWrite: false, transparent: true, opacity: op });
    const me = new T.Mesh(new T.PlaneGeometry(rayon * 2, rayon * 2), m); me.rotation.x = -PI / 2; me.position.set(x, .012, z); p.add(me); return me;
  }
  function motifTex(col, motif, second) {
    if (!motif) return null;
    return repete(toile(64, 64, (x) => {
      x.fillStyle = col; x.fillRect(0, 0, 64, 64);
      if (motif === "carreaux") { x.fillStyle = "rgba(0,0,0,.28)"; x.fillRect(0, 22, 64, 20); x.fillRect(22, 0, 20, 64); x.fillStyle = "rgba(255,255,255,.2)"; x.fillRect(0, 52, 64, 4); x.fillRect(52, 0, 4, 64); }
      else { x.fillStyle = second || (lum(col) > .5 ? "#1f2a44" : "#f1eee6"); x.fillRect(0, 34, 64, 22); }
    }), 6, 7);
  }
  function texte2(x, txt, cx, cy, taille, col, fam = "Anton", maxW = 1e9) {
    x.font = `${taille}px ${fam}`; let s = taille;
    while (x.measureText(txt).width > maxW && s > 8) { s -= 2; x.font = `${s}px ${fam}`; }
    x.textAlign = "center"; x.textBaseline = "middle"; x.fillStyle = col; x.fillText(txt, cx, cy + s * .05);
  }

  /* ============================================================ ciel */
  function faitCiel(haut, milieu, bas) {
    const m = new T.ShaderMaterial({
      uniforms: { a: { value: new T.Color(haut) }, b: { value: new T.Color(milieu) }, c: { value: new T.Color(bas) } },
      side: T.BackSide, depthWrite: false, fog: false, toneMapped: false,
      vertexShader: "varying vec3 v; void main(){ v = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }",
      fragmentShader: "uniform vec3 a, b, c; varying vec3 v; void main(){ float y = v.y; vec3 k = y > 0. ? mix(b, a, pow(clamp(y * 1.7, 0., 1.), .75)) : mix(b, c, clamp(-y * 5., 0., 1.)); gl_FragColor = vec4(k, 1.); \n#include <colorspace_fragment>\n }",
    });
    ciel = new T.Mesh(new T.SphereGeometry(600, 32, 16), m); ciel.renderOrder = -10; ciel.frustumCulled = false;
    S.add(ciel);
  }
  function nuages(r, n, teinte = "#ffffff", op = 1) {
    const m = new T.MeshStandardMaterial({ color: teinte, roughness: 1, emissive: teinte, emissiveIntensity: .35, fog: false, transparent: op < 1, opacity: op });
    const grp = new T.Group();
    for (let i = 0; i < n; i++) {
      const c = new T.Group(), k = 4 + r() * 5;
      for (let j = 0; j < 5; j++) { const b = new T.Mesh(new T.SphereGeometry(1, 16, 10), m); b.position.set((j - 2) * 1.1 + r() * .4, (j === 2 ? .5 : 0) + r() * .3, r() * .4); b.scale.setScalar(.9 + (j === 2 ? .7 : r() * .5)); b.scale.y *= .75; c.add(b); }
      c.scale.setScalar(k); c.position.set(-160 + r() * 340, 45 + r() * 55, -230 - r() * 120); grp.add(c);
    }
    S.add(grp); anim.push(t => { grp.position.x = t * .8; });
  }
  function etoiles(r, n) {
    const pos = [];
    for (let i = 0; i < n; i++) { const a = r() * 2 * PI, h = .08 + r() * .9, d = 500; pos.push(Math.cos(a) * Math.sqrt(1 - h * h) * d, h * d, Math.sin(a) * Math.sqrt(1 - h * h) * d); }
    const geo = new T.BufferGeometry(); geo.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
    S.add(new T.Points(geo, new T.PointsMaterial({ color: "#ffffff", size: 2.2, sizeAttenuation: false, fog: false, transparent: true, opacity: .85 })));
  }
  function flocons(r, n, x0, x1, couleur = "#ffffff", taille = .045, vitesse = .7, forme = "rond") {
    const pos = new Float32Array(n * 3), base = [];
    for (let i = 0; i < n; i++) base.push([x0 + r() * (x1 - x0), r() * 6, -9 + r() * 15, r() * 6.28, .6 + r() * .8]);
    const geo = new T.BufferGeometry(); geo.setAttribute("position", new T.BufferAttribute(pos, 3));
    const tex = toile(32, 32, (x) => { x.fillStyle = "#fff"; x.beginPath(); if (forme === "rond") x.arc(16, 16, 14, 0, 7); else x.ellipse(16, 16, 15, 8, .6, 0, 7); x.fill(); });
    const pts = new T.Points(geo, new T.PointsMaterial({ color: couleur, size: taille, map: tex, transparent: true, alphaTest: .3, depthWrite: false }));
    pts.frustumCulled = false; S.add(pts);
    anim.push(t => {
      base.forEach(([x, y, z, ph, v], i) => {
        pos[i * 3] = x + Math.sin(t * 1.3 + ph) * .25; pos[i * 3 + 1] = (((y - t * vitesse * v) % 6) + 6) % 6; pos[i * 3 + 2] = z + Math.cos(t * 1.1 + ph) * .2;
      });
      geo.attributes.position.needsUpdate = true;
    });
  }

  /* ============================================================ éléments de décor */
  function ecarte(x, z = -2) {                  // pas de poteau ni de tronc juste derrière le personnage dans les plans fixes
    if (z < -7) return x;
    for (const k of SPOTS || [XF(), XF() + 4.2]) if (Math.abs(x - k) < 1.25) x = k + (x >= k ? 1.25 : -1.25);
    return x;
  }
  function arbre(p, x, z, s, feuilles, r) {
    if (p.isScene || p.parent === S) x = ecarte(x, z);
    const g = new T.Group(); g.position.set(x, 0, z); g.scale.setScalar(s); p.add(g);
    cyl(.09, .14, 1.6, mat("#6b4a33", { rough: .9 }), g, 0, .8, 0, { seg: 10 });
    const m = mat(feuilles, { rough: .85 });
    for (let i = 0; i < 4; i++) mesh(new T.IcosahedronGeometry(.62 + r() * .3, 2), m, g, (r() - .5) * .9, 1.9 + r() * .7 + (i === 0 ? .4 : 0), (r() - .5) * .6, { contour: true });
    return g;
  }
  function sapin(p, x, z, s, neige, guirlande, r) {
    x = ecarte(x, z);
    const g = new T.Group(); g.position.set(x, 0, z); g.scale.setScalar(s); p.add(g);
    cyl(.08, .11, .6, mat("#5a3d2a"), g, 0, .3, 0, { seg: 8 });
    const vert = mat("#1f5b3c", { rough: .9 }), blanc = mat("#f4f8ff", { rough: .8 });
    [[1.0, 1.3, .9], [.8, 1.1, 1.6], [.58, .95, 2.25]].forEach(([rad, h, y]) => {
      mesh(new T.ConeGeometry(rad, h, 12), vert, g, 0, y, 0, { contour: true });
      if (neige) mesh(new T.ConeGeometry(rad * .55, h * .5, 12), blanc, g, 0, y + h * .28, 0);
    });
    if (guirlande) {
      const cols = ["#ff4d4d", "#ffd24d", "#4dd2ff", "#ff7ad9", "#ffffff"];
      for (let i = 0; i < 26; i++) {
        const u = i / 26, a = u * 6.28 * 3.2 + r(), y = .5 + u * 2.3, rad = (1 - u * .78) * 1.0;
        const c = cols[i % cols.length];
        boule(.045, mat(c, { emissive: c, emissiveInt: 2.2 }), g, Math.cos(a) * rad, y, Math.sin(a) * rad, { ombre: false, seg: 8 });
      }
      boule(.13, mat("#ffd24d", { emissive: "#ffcc33", emissiveInt: 2 }), g, 0, 2.85, 0, { seg: 10 });
    }
    return g;
  }
  function lampadaire(p, x, z, allume, coul = "#22262c") {
    x = ecarte(x, z);
    const g = new T.Group(); g.position.set(x, 0, z); p.add(g);
    const m = mat(coul, { rough: .5, metal: .5 });
    cyl(.05, .07, 4.2, m, g, 0, 2.1, 0, { seg: 10 });
    cyl(.12, .14, .25, m, g, 0, .12, 0, { seg: 10 });
    boite(.05, .05, .5, m, g, 0, 4.15, .22);
    cyl(.05, .2, .22, m, g, 0, 4.05, .45, { seg: 12 });
    boule(.1, mat("#fff4d6", { emissive: "#ffd9a0", emissiveInt: allume ? 3 : .3 }), g, 0, 3.95, .45, { ombre: false, seg: 12 });
    if (allume) { lueur("#ffcf8a", 1.8, g, 0, 3.92, .45, .9); flaque("#ffb860", 2.2, g, 0, .45, .55); }
    return g;
  }
  function banc(p, x, z, rot = 0) {
    const g = new T.Group(); g.position.set(x, 0, z); g.rotation.y = rot; p.add(g);
    const bois = mat("#9a6a3f", { rough: .8 }), fer = mat("#2b2f36", { rough: .5, metal: .4 });
    for (let i = 0; i < 3; i++) boite(1.6, .04, .12, bois, g, 0, .45, -.14 + i * .14);
    for (let i = 0; i < 2; i++) boite(1.6, .1, .035, bois, g, 0, .62 + i * .14, -.24);
    for (const sx of [-.7, .7]) { boite(.05, .45, .4, fer, g, sx, .22, -.05); boite(.05, .5, .05, fer, g, sx, .7, -.24); }
    return g;
  }
  function velo(p, x, z, couleur) {
    const g = new T.Group(); g.position.set(x, 0, z); p.add(g);
    const pneu = mat("#1d1d1f", { rough: .7 }), cadre = mat(couleur, { rough: .35, metal: .3 });
    for (const sx of [-.52, .52]) { const t = mesh(new T.TorusGeometry(.32, .025, 8, 32), pneu, g, sx, .34, 0); t.castShadow = true; }
    const tube = (a, b) => { const d = b.clone().sub(a), m = mesh(new T.CylinderGeometry(.018, .018, d.length(), 8), cadre, g); m.position.copy(a).add(b).multiplyScalar(.5); m.quaternion.setFromUnitVectors(v3(0, 1, 0), d.normalize()); };
    const A = v3(-.52, .34, 0), B = v3(0, .36, 0), C = v3(-.12, .78, 0), Dd = v3(.38, .8, 0), E = v3(.52, .34, 0);
    tube(A, B); tube(B, C); tube(A, C); tube(C, Dd); tube(B, Dd); tube(Dd, E); tube(Dd, v3(.36, 1.0, 0));
    boite(.2, .04, .07, mat("#2a2420"), g, -.14, .82, 0); boite(.05, .03, .5, mat("#2a2420"), g, .36, 1.02, 0);
    g.rotation.y = .25;
    return g;
  }
  function jardiniere(p, x, z, r) {
    x = ecarte(x, z);
    const g = new T.Group(); g.position.set(x, 0, z); p.add(g);
    cyl(.42, .36, .5, mat("#8b8f96", { rough: .9 }), g, 0, .25, 0, { seg: 16 });
    cyl(.38, .38, .04, mat("#4a3426"), g, 0, .5, 0, { seg: 16 });
    arbre(g, 0, 0, .75, ["#3d8b47", "#4f9a3e", "#2f7a46"][Math.floor(r() * 3)], r);
    return g;
  }
  function pave(col, joint, taille = 512, n = 8, r = rng(4)) {
    return toile(taille, taille, (x, w) => {
      x.fillStyle = col; x.fillRect(0, 0, w, w);
      const c = w / n;
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { x.fillStyle = shade(col, (r() - .5) * .08); x.fillRect(i * c + 2, j * c + 2, c - 4, c - 4); }
      x.strokeStyle = joint; x.lineWidth = 3;
      for (let i = 0; i <= n; i++) { x.beginPath(); x.moveTo(i * c, 0); x.lineTo(i * c, w); x.stroke(); x.beginPath(); x.moveTo(0, i * c); x.lineTo(w, i * c); x.stroke(); }
    });
  }

  /* ------------------------------------------------------------ façades (rue de jour / de nuit) */
  const ENSEIGNES = ["MODE", "BOUTIQUE", "CAFÉ", "FRIPERIE", "SNEAKERS", "FLEURS", "BOULANGERIE", "LIBRAIRIE", "CONCEPT STORE", "OPTIQUE", "BIJOUX", "BISTROT", "PRÊT-À-PORTER", "VINTAGE"];
  function facade(p, x0, bw, bh, z, o, r) {
    const ppm = 56, w = Math.round(bw * ppm), h = Math.round(bh * ppm), nuit = o.nuit;
    const em = nuit ? document.createElement("canvas") : null;
    if (em) { em.width = w; em.height = h; }
    const ex = em && em.getContext("2d"); if (ex) { ex.fillStyle = "#000"; ex.fillRect(0, 0, w, h); }
    const enseigne = ENSEIGNES[Math.floor(r() * ENSEIGNES.length)];
    const map = toile(w, h, (x) => {
      x.fillStyle = o.col; x.fillRect(0, 0, w, h);
      for (let i = 0; i < w * h / 30; i++) { x.fillStyle = `rgba(${r() < .5 ? "0,0,0" : "255,255,255"},${r() * .05})`; x.fillRect(r() * w, r() * h, 3, 3); }
      const rdc = (o.boutique ? 4 : 3.4) * ppm, etage = 3 * ppm, cols = Math.max(2, Math.floor(bw / 1.35)), lx = w / cols;
      x.fillStyle = shade(o.col, -.1);
      for (let y = h - rdc; y > 0; y -= etage) x.fillRect(0, y - 6, w, 10);
      const volet = r() < .45 ? ["#3f6b5a", "#5a7fa0", "#8a3b3b", "#c9b48a"][Math.floor(r() * 4)] : null;
      for (let y = h - rdc - etage + .55 * ppm; y > .3 * ppm; y -= etage) for (let i = 0; i < cols; i++) {
        const fx = i * lx + lx / 2 - .42 * ppm, fw = .84 * ppm, fh = 1.5 * ppm, allume = nuit && r() < .42;
        x.fillStyle = o.cadre; x.fillRect(fx - 5, y - 5, fw + 10, fh + 10);
        if (nuit) { x.fillStyle = allume ? ["#ffd58a", "#ffc46b", "#ffe8b8"][Math.floor(r() * 3)] : "#1a2234"; x.fillRect(fx, y, fw, fh); if (allume) { ex.fillStyle = "#c89a5a"; ex.fillRect(fx, y, fw, fh); } }
        else { const gr = x.createLinearGradient(fx, y, fx + fw, y + fh); gr.addColorStop(0, "#cfe6f5"); gr.addColorStop(.5, "#88b4d2"); gr.addColorStop(1, "#5b86a6"); x.fillStyle = gr; x.fillRect(fx, y, fw, fh); x.fillStyle = "rgba(255,255,255,.35)"; x.beginPath(); x.moveTo(fx, y + fh * .6); x.lineTo(fx + fw * .55, y); x.lineTo(fx + fw * .8, y); x.lineTo(fx, y + fh * .9); x.fill(); }
        x.fillStyle = o.cadre; x.fillRect(fx + fw / 2 - 3, y, 6, fh); x.fillRect(fx, y + fh * .35, fw, 5);
        x.fillStyle = shade(o.col, -.22); x.fillRect(fx - 10, y + fh + 4, fw + 20, 9);
        if (volet) { x.fillStyle = volet; x.fillRect(fx - 5 - fw * .45, y - 5, fw * .42, fh + 10); x.fillRect(fx + fw + 9, y - 5, fw * .42, fh + 10); }
      }
      if (o.boutique) {
        const vy = h - 3.05 * ppm, vh = 2.8 * ppm, vx = .3 * ppm, vw = w - 1.9 * ppm;
        if (nuit) { x.fillStyle = "#ffe4b5"; x.fillRect(vx, vy, vw, vh); ex.fillStyle = "#d9b27a"; ex.fillRect(vx, vy, vw, vh); x.fillStyle = "rgba(120,70,40,.35)"; for (let i = 0; i < 5; i++) x.fillRect(vx + 20 + i * vw / 5, vy + vh * .3, vw / 9, vh * .7); }
        else { const gr = x.createLinearGradient(0, vy, 0, vy + vh); gr.addColorStop(0, "#3e5566"); gr.addColorStop(1, "#22303b"); x.fillStyle = gr; x.fillRect(vx, vy, vw, vh); x.fillStyle = "rgba(255,255,255,.18)"; for (let i = 0; i < 3; i++) { x.beginPath(); const sx = vx + (i * .33 + .1) * vw; x.moveTo(sx, vy + vh); x.lineTo(sx + vh * .5, vy); x.lineTo(sx + vh * .5 + 26, vy); x.lineTo(sx + 26, vy + vh); x.fill(); } }
        x.strokeStyle = o.cadre; x.lineWidth = 10; x.strokeRect(vx, vy, vw, vh);
        x.fillStyle = shade(o.store, -.35); x.fillRect(w - 1.35 * ppm, h - 2.6 * ppm, 1.05 * ppm, 2.6 * ppm);
        x.fillStyle = "#d8b25a"; x.fillRect(w - .5 * ppm, h - 1.4 * ppm, 8, 30);
        x.fillStyle = nuit ? "#141018" : o.store; x.fillRect(0, h - 3.75 * ppm, w, .62 * ppm);
        texte2(x, enseigne, w / 2, h - 3.44 * ppm, .44 * ppm, nuit ? o.neon : "#fff", o.police, w * .8);
        if (nuit) { ex.font = x.font; texte2(ex, enseigne, w / 2, h - 3.44 * ppm, .44 * ppm, "#fff", o.police, w * .8); }
      } else {
        x.fillStyle = shade(o.col, -.4); x.fillRect(w / 2 - .6 * ppm, h - 2.5 * ppm, 1.2 * ppm, 2.5 * ppm);
        x.fillStyle = shade(o.col, -.15); x.fillRect(w / 2 - .75 * ppm, h - 2.65 * ppm, 1.5 * ppm, .15 * ppm);
      }
    });
    const m = new T.MeshStandardMaterial({ map, roughness: .85, emissive: nuit ? "#ffffff" : "#000000", emissiveMap: em ? new T.CanvasTexture(em) : null, emissiveIntensity: nuit ? 1.6 : 0 });
    if (m.emissiveMap) m.emissiveMap.colorSpace = T.SRGBColorSpace;
    if (TOON) { m.dispose(); }
    const mm = TOON ? new T.MeshToonMaterial({ map, gradientMap: GRAD, emissive: nuit ? "#ffffff" : "#000000", emissiveMap: m.emissiveMap, emissiveIntensity: nuit ? 1.6 : 0 }) : m;
    const corps = boite(bw, bh, 4, mat(shade(o.col, -.12), { rough: .9 }), p, x0 + bw / 2, bh / 2, z - 2, { ombre: false });
    const face = mesh(new T.PlaneGeometry(bw, bh), mm, p, x0 + bw / 2, bh / 2, z + .005, { ombre: false });
    boite(bw + .3, .35, .3, mat(shade(o.col, -.2), { rough: .8 }), p, x0 + bw / 2, bh - .1, z + .1, { ombre: false });
    if (o.boutique) {
      const ws = bw - 1.6, stries = toile(256, 64, (x) => { const n = 8; for (let i = 0; i < n; i++) { x.fillStyle = i % 2 ? "#f6f2ea" : o.store; x.fillRect(i * 256 / n, 0, 256 / n, 64); } });
      const aw = mesh(new T.PlaneGeometry(ws, 1.0), TOON ? new T.MeshToonMaterial({ map: stries, gradientMap: GRAD, side: T.DoubleSide }) : new T.MeshStandardMaterial({ map: stries, roughness: .8, side: T.DoubleSide }), p, x0 + .3 + ws / 2 - .1, 2.95, z + .42);
      aw.rotation.x = -.95;
      if (nuit) { lueur(o.neon, 3.2, p, x0 + bw / 2, 3.44, z + .3, .55); flaque(o.neon, 1.6, p, x0 + bw / 2, z + 1.2, .25); }
    }
    return { corps, face };
  }
  function pignon(demi, haut, long) {           // toit à deux pans (faîte selon x)
    const f = new T.Shape(); f.moveTo(-demi, 0); f.lineTo(demi, 0); f.lineTo(0, haut); f.lineTo(-demi, 0);
    const geo = new T.ExtrudeGeometry(f, { depth: long, bevelEnabled: false }); geo.translate(0, 0, -long / 2); geo.rotateY(PI / 2);
    return geo;
  }
  function rangeeFacades(p, z, x0, x1, o, r) {
    let x = x0;
    while (x < x1) {
      const bw = 3.6 + r() * 2.2, bh = 7 + r() * 6;
      facade(p, x, bw, bh, z, { ...o, col: o.couleurs[Math.floor(r() * o.couleurs.length)], store: o.stores[Math.floor(r() * o.stores.length)], neon: o.neons ? o.neons[Math.floor(r() * o.neons.length)] : "#fff", boutique: r() < .7 }, r);
      x += bw + .04;
    }
  }
  function fenetresLoin(r, fond, allume, part = .33) {
    const base = toile(64, 128, (x) => { x.fillStyle = fond; x.fillRect(0, 0, 64, 128); for (let i = 0; i < 4; i++) for (let j = 0; j < 8; j++) if (r() < part) { x.fillStyle = allume; x.fillRect(6 + i * 15, 6 + j * 15, 8, 9); } });
    return (w, h) => { const t = repete(base.clone(), w / 6, h / 10); t.needsUpdate = true; return mat("#ffffff", { map: t, emissive: "#ffffff", emissiveInt: .7, emissiveMap: t }); };
  }
  function lointain(p, r, z0, z1, x0, x1, col, h0, h1, fenetres) {
    const m = mat(col, { rough: 1 });
    for (let x = x0; x < x1;) {
      const w = 4 + r() * 9, h = h0 + r() * (h1 - h0), z = z0 - r() * (z0 - z1);
      boite(w, h, 6, fenetres ? fenetres(w, h) : m, p, x + w / 2, h / 2, z, { ombre: false, recoit: false });
      x += w + r() * 3;
    }
  }

  /* ============================================================ les décors */
  const LISTE = {
    rue(p, r) {
      faitCiel("#3f9fe6", "#cdeaf8", "#cdeaf8"); nuages(r, 9);
      const trottoir = repete(pave("#d9d3c9", "#bdb4a6"), 14, 2.4);
      mesh(new T.PlaneGeometry(60, 5), mat("#ffffff", { map: trottoir, rough: .9 }), p, 4, 0, -.8, { ombre: false }).rotation.x = -PI / 2;
      boite(60, .14, .25, mat("#e8e4dc", { rough: .8 }), p, 4, .07, 1.75, { ombre: false });
      const route = mesh(new T.PlaneGeometry(60, 30), mat("#3d4048", { rough: .85, map: repete(bruitTex("#3d4048", .08), 20, 10) }), p, 4, -.01, 16.8, { ombre: false }); route.rotation.x = -PI / 2;
      for (let x = -26; x < 34; x += 4) boite(2, .01, .15, mat("#f4f4f0"), p, x, .0, 5.2, { ombre: false });
      rangeeFacades(p, -3.3, -16, 24, { couleurs: ["#f2dcc0", "#e9bfa0", "#d5dde0", "#f5e9cf", "#bcd6c9", "#e8c9c4", "#f0e2b6", "#c9d3e6"], stores: ["#d7263d", "#1f5b3f", "#22324f", "#d58a1d", "#5b3d8a", "#127c8a"], cadre: "#f6f3ee", police: "Anton" }, r);
      lointain(p, r, -18, -40, -40, 50, "#b9cbd8", 12, 32);
      for (let x = -14; x < 22; x += 6.5) lampadaire(p, x, -1.6, false);
      for (let x = -11; x < 22; x += 6.5) jardiniere(p, x + r() * 1.2, -2.2, r);
      banc(p, -4.6, -2.3); velo(p, 3.4, -2.55, ["#d7263d", "#127c8a", "#f2c230"][Math.floor(r() * 3)]); banc(p, 9.5, -2.3);
      return { soleil: ["#fff3e0", 2.6, v3(-3, 7, 6)], hemi: ["#d4ecff", "#b8a48a", 1.0], env: .4, brouillard: ["#cfe3ef", 30, 110], expo: 1 };
    },
    nuit(p, r) {
      faitCiel("#05081c", "#26215a", "#141230"); etoiles(r, 400);
      lueur("#dfe6ff", 30, S, -60, 95, -300, .9);
      const trottoir = repete(pave("#3a3d4a", "#2a2c36"), 14, 2.4);
      mesh(new T.PlaneGeometry(60, 5), mat("#ffffff", { map: trottoir, rough: .3, metal: .1 }), p, 4, 0, -.8, { ombre: false }).rotation.x = -PI / 2;
      boite(60, .14, .25, mat("#55586a", { rough: .5 }), p, 4, .07, 1.75, { ombre: false });
      mesh(new T.PlaneGeometry(60, 30), mat("#1b1d26", { rough: .25, metal: .2 }), p, 4, -.01, 16.8, { ombre: false }).rotation.x = -PI / 2;
      rangeeFacades(p, -3.3, -16, 24, { nuit: true, couleurs: ["#4a4258", "#3b4a5a", "#5a4448", "#3e4a46", "#514a3e"], stores: ["#2a1630"], neons: ["#ff3fa4", "#38e1ff", "#b45cff", "#ffd23f", "#4dff9a"], cadre: "#2b2a33", police: "Bangers" }, r);
      lointain(p, r, -18, -40, -40, 50, "#1d1d3a", 12, 34, fenetresLoin(r, "#17172e", "#ffcf7a", .35));
      for (let x = -14; x < 22; x += 6.5) lampadaire(p, x, -1.6, true);
      banc(p, -4.6, -2.3); velo(p, 3.4, -2.55, "#38e1ff");
      return { soleil: ["#9fb4ff", .9, v3(-4, 6, -3)], hemi: ["#4a5aa8", "#1a1410", .6], env: .18, brouillard: ["#1d1840", 22, 80], expo: 1.1,
               face: ["#ffd9b0", 1.5], perso: ["#ffb070", 18, v3(2.2, 2.5, 2.5)] };
    },
    parc(p, r) {
      const automne = r() < .5;
      faitCiel("#55aef0", "#d7eefb", "#d7eefb"); nuages(r, 8);
      const herbe = repete(bruitTex(automne ? "#7f9a45" : "#5fa548", .12, 256, 4, r), 30, 30);
      mesh(new T.PlaneGeometry(120, 120), mat("#ffffff", { map: herbe, rough: 1 }), p, 4, -.005, -20, { ombre: false }).rotation.x = -PI / 2;
      mesh(new T.PlaneGeometry(60, 2.4), mat("#ffffff", { map: repete(bruitTex("#d9c7a0", .14, 256, 3, r), 24, 1), rough: 1 }), p, 4, .004, 0, { ombre: false }).rotation.x = -PI / 2;
      const feuillages = automne ? ["#e0782c", "#d34f26", "#f0b030", "#c9612a", "#9a3b1e"] : ["#3d8b47", "#4f9a3e", "#2f7a46", "#6aa83c"];
      for (let i = 0; i < 26; i++) { const x = -14 + r() * 36, z = -2.6 - r() * 14; arbre(p, x, z, .9 + r() * .9, feuillages[Math.floor(r() * feuillages.length)], r); }
      for (let i = 0; i < 10; i++) mesh(new T.SphereGeometry(1, 16, 10), mat(automne ? "#8a7a3a" : "#3f8a3c", { rough: 1 }), p, -14 + i * 4 + r() * 2, .3, -2.2 - r() * .6, { contour: true }).scale.set(.9 + r() * .5, .55, .6);
      for (let i = 0; i < 40; i++) { const c = ["#ff5d8f", "#ffd23f", "#ffffff", "#b388ff", "#ff7b39"][Math.floor(r() * 5)]; boule(.07, mat(c), p, -14 + r() * 36, .2 + r() * .15, -1.7 - r() * .4, { seg: 8 }); }
      for (let x = -12; x < 22; x += 7) { lampadaire(p, x, -1.5, false, "#2f3a33"); banc(p, x + 3.2, -1.6); }
      for (let i = 0; i < 6; i++) mesh(new T.SphereGeometry(1, 24, 12), mat(automne ? "#a59a6a" : "#8fb59a", { rough: 1 }), p, -60 + i * 26, -4, -70 - r() * 30, { ombre: false }).scale.set(22 + r() * 10, 10 + r() * 6, 10);
      if (automne) flocons(r, 260, -12, 20, "#d9652a", .07, .45, "feuille");
      return { soleil: ["#fff1d6", 2.5, v3(-4, 7, 5)], hemi: ["#cfe8ff", "#6a8a4a", 1.0], env: .35, brouillard: ["#d7eefb", 35, 140], expo: 1 };
    },
    neige(p, r) {
      faitCiel("#2a3a72", "#e9b9b0", "#e9b9b0");
      const sol = repete(bruitTex("#eef3fb", .05, 256, 3, r), 30, 30);
      mesh(new T.PlaneGeometry(120, 120), mat("#ffffff", { map: sol, rough: .95 }), p, 4, -.005, -20, { ombre: false }).rotation.x = -PI / 2;
      mesh(new T.PlaneGeometry(60, 2.2), mat("#d5dde9", { rough: 1 }), p, 4, .004, 0, { ombre: false }).rotation.x = -PI / 2;
      for (let i = 0; i < 9; i++) {                    // chalets du marché de Noël
        const g = new T.Group(), x = -14 + i * 4.3 + r() * .6, coul = ["#8a4b2a", "#a35a32", "#6e3b24", "#b0683a"][Math.floor(r() * 4)];
        g.position.set(x, 0, -4.2 - r() * .6); p.add(g);
        boite(3.2, 2.2, 2.2, mat(coul, { rough: .85 }), g, 0, 1.1, 0);
        mesh(pignon(1.45, .95, 3.6), mat("#5a2f1e", { rough: .9 }), g, 0, 2.2, 0, { contour: true });
        mesh(pignon(1.4, .92, 3.4), mat("#f7faff", { rough: .9 }), g, 0, 2.27, 0);
        boite(2.6, 1.0, .05, mat("#ffcf86", { emissive: "#ffb85c", emissiveInt: 1.6 }), g, 0, 1.25, 1.11, { ombre: false });
        boite(2.9, .12, .5, mat("#7a4528"), g, 0, .82, 1.3);
        for (let k = 0; k < 9; k++) { const c = ["#ffd24d", "#ff6b6b", "#ffffff"][k % 3]; boule(.04, mat(c, { emissive: c, emissiveInt: 2.5 }), g, -1.5 + k * .375, 2.02 - Math.sin(k / 8 * PI) * .12, 1.15, { ombre: false, seg: 6 }); }
        lueur("#ffb85c", 3, g, 0, 1.3, 1.4, .35);
      }
      for (let i = 0; i < 12; i++) sapin(p, -15 + i * 3.4 + r() * 1.5, -2.2 - r() * .8 - (i % 2) * 6, .8 + r() * .6, true, r() < .55, r);
      for (let i = 0; i < 8; i++) { const c = ["#d7263d", "#127c8a", "#f2c230", "#5b3d8a"][i % 4], s = .25 + r() * .2, g = rboite(s, s, s, .02, mat(c, { rough: .5 }), p, -12 + r() * 30, s / 2, -1.6 - r() * .5, { contour: true }); g.rotation.y = r(); boite(s + .01, s + .01, .05, mat("#ffe9a8"), g, 0, 0, 0); }
      const bonhomme = new T.Group(); bonhomme.position.set(6.5, 0, -2.4); p.add(bonhomme);
      const bl = mat("#ffffff", { rough: .9 });
      boule(.42, bl, bonhomme, 0, .38, 0, { contour: true }); boule(.3, bl, bonhomme, 0, .95, 0, { contour: true }); boule(.21, bl, bonhomme, 0, 1.38, 0, { contour: true });
      mesh(new T.ConeGeometry(.04, .22, 10), mat("#f07a2a"), bonhomme, 0, 1.38, .26).rotation.x = PI / 2;
      for (const sx of [-.07, .07]) boule(.025, mat("#111"), bonhomme, sx, 1.45, .19, { seg: 8 });
      cyl(.16, .16, .22, mat("#222"), bonhomme, 0, 1.66, 0); cyl(.24, .24, .03, mat("#222"), bonhomme, 0, 1.56, 0);
      mesh(new T.TorusGeometry(.2, .05, 8, 20), mat("#d7263d", { tissu: true }), bonhomme, 0, 1.2, 0).rotation.x = PI / 2;
      lointain(p, r, -30, -60, -50, 60, "#9fa6c8", 3, 9);
      flocons(r, 1400, -14, 22);
      return { soleil: ["#ffd2b8", 1.7, v3(-6, 5, 5)], hemi: ["#b9c8ff", "#e8eef8", 1.1], env: .3, brouillard: ["#d9c4cc", 18, 70], expo: 1 };
    },
    plage(p, r) {
      faitCiel("#2f97f0", "#c8ecff", "#c8ecff"); nuages(r, 5);
      const sable = repete(bruitTex("#f0d9a8", .1, 256, 3, r), 30, 30);
      mesh(new T.PlaneGeometry(120, 26), mat("#ffffff", { map: sable, rough: 1 }), p, 4, -.005, 5, { ombre: false }).rotation.x = -PI / 2;
      cfg.y0 = .08;
      const planches = repete(toile(256, 64, (x, w, h) => { x.fillStyle = "#b88654"; x.fillRect(0, 0, w, h); for (let i = 0; i < 4; i++) { x.fillStyle = shade("#b88654", (i % 2 ? -.08 : .06)); x.fillRect(0, i * 16 + 1, w, 14); } x.fillStyle = "#7a5634"; for (let i = 0; i < 4; i++) x.fillRect(0, i * 16, w, 2); }), 30, 3);
      mesh(new T.BoxGeometry(60, .08, 2.2), mat("#ffffff", { map: planches, rough: .85 }), p, 4, .04, 0, { ombre: false });
      const vagues = repete(toile(256, 256, (x, w) => { x.fillStyle = "#1e9bc4"; x.fillRect(0, 0, w, w); x.strokeStyle = "rgba(255,255,255,.18)"; x.lineWidth = 3; for (let i = 0; i < 40; i++) { const y = r() * w, xx = r() * w; x.beginPath(); x.moveTo(xx, y); x.quadraticCurveTo(xx + 20, y - 6, xx + 40, y); x.stroke(); } }), 40, 20);
      const mer = mesh(new T.PlaneGeometry(800, 300), mat("#ffffff", { map: vagues, rough: .15, metal: .1 }), p, 0, -.02, -158, { ombre: false }); mer.rotation.x = -PI / 2;
      anim.push(t => { vagues.offset.set(t * .02, t * .015); });
      mesh(new T.PlaneGeometry(800, 1.2), mat("#ffffff", { rough: .6, transparent: true, opacity: .85 }), p, 0, -.01, -8.3, { ombre: false }).rotation.x = -PI / 2;
      for (let i = 0; i < 8; i++) {                    // cabines de plage
        const g = new T.Group(), x = -14 + i * 4.6 + r() * 1.2, c = ["#e63946", "#1d7fbf", "#2a9d8f", "#f4a261", "#8e5ab5"][Math.floor(r() * 5)];
        g.position.set(x, 0, -3.6 - r() * .4); p.add(g);
        const stries = toile(128, 128, (xx) => { for (let k = 0; k < 8; k++) { xx.fillStyle = k % 2 ? "#ffffff" : c; xx.fillRect(k * 16, 0, 16, 128); } });
        const m = TOON ? new T.MeshToonMaterial({ map: stries, gradientMap: GRAD }) : new T.MeshStandardMaterial({ map: stries, roughness: .8 });
        boite(1.5, 2.0, 1.5, m, g, 0, 1.05, 0, { contour: true });
        const toit = mesh(new T.ConeGeometry(1.25, .6, 4), mat(c, { rough: .7 }), g, 0, 2.35, 0, { contour: true }); toit.rotation.y = PI / 4;
        boite(.6, 1.4, .04, mat(shade(c, -.25)), g, 0, .8, .76);
      }
      for (let i = 0; i < 7; i++) {                    // palmiers
        const g = new T.Group(), z = -2.4 - r() * 3.5, x = ecarte(-13 + i * 5.6 + r() * 2, z); g.position.set(x, 0, z); p.add(g);
        const tronc = mat("#9b7a52", { rough: .9 }), pen = .25 + r() * .2; let pos = v3(0, 0, 0);
        for (let k = 0; k < 9; k++) { const a = pen * k / 9, dir = v3(Math.sin(a), Math.cos(a), 0), s = mesh(new T.CylinderGeometry(.11 - k * .006, .13 - k * .006, .58, 10), tronc, g); s.position.copy(pos).addScaledVector(dir, .275); s.rotation.z = -a; pos = pos.addScaledVector(dir, .55); }
        const fm = mat("#2f8f4e", { rough: .8, side: T.DoubleSide });
        for (let k = 0; k < 8; k++) { const f = mesh(new T.SphereGeometry(1, 12, 6), fm, g, pos.x, pos.y + .1, pos.z, { contour: true }); f.scale.set(1.25, .1, .3); f.rotation.set(0, k / 8 * 2 * PI, -.45); f.translateX(1.0); }
        boule(.11, mat("#6b4a2a"), g, pos.x + .1, pos.y - .05, pos.z + .1, { seg: 10 });
      }
      for (let i = 0; i < 6; i++) {                    // parasols
        const g = new T.Group(), z = -6 - r() * 1.5, x = ecarte(-12 + i * 6.5 + r() * 2, z); g.position.set(x, 0, z); p.add(g);
        cyl(.025, .025, 2.2, mat("#eeeeee"), g, 0, 1.1, 0, { seg: 8 });
        const c = ["#ff6b6b", "#ffd166", "#06d6a0", "#118ab2"][i % 4];
        const stries = toile(256, 16, (xx) => { for (let k = 0; k < 8; k++) { xx.fillStyle = k % 2 ? "#ffffff" : c; xx.fillRect(k * 32, 0, 32, 16); } });
        mesh(new T.ConeGeometry(1.2, .45, 16, 1, true), TOON ? new T.MeshToonMaterial({ map: stries, gradientMap: GRAD, side: T.DoubleSide }) : new T.MeshStandardMaterial({ map: stries, roughness: .7, side: T.DoubleSide }), g, 0, 2.15, 0);
        boite(.8, .02, 1.7, mat(["#ffffff", "#ffd166", "#ef476f"][i % 3]), g, .6, .01, .4, { ombre: false });
      }
      for (let i = 0; i < 4; i++) { const v = new T.Group(); v.position.set(-80 + i * 55 + r() * 20, 0, -120 - r() * 60); S.add(v); boite(4, .8, 1.2, mat("#ffffff"), v, 0, .4, 0, { ombre: false }); const voileM = mesh(new T.ConeGeometry(2.2, 7, 3), mat("#ffffff", { rough: .6 }), v, .4, 4.4, 0, { ombre: false }); voileM.scale.z = .1; }
      return { soleil: ["#fff6e0", 2.9, v3(-2, 8, 6)], hemi: ["#cdeeff", "#e8d4a8", 1.1], env: .45, brouillard: ["#c8ecff", 40, 260], expo: 1 };
    },
    defile(p, r) {
      faitCiel("#07060c", "#120d1e", "#07060c");
      mesh(new T.PlaneGeometry(120, 120), mat("#101016", { rough: .35, metal: .2 }), p, 4, 0, -10, { ombre: false }).rotation.x = -PI / 2;
      cfg.y0 = .32;
      const podium = rboite(60, .32, 2.4, .04, mat("#f2f2f5", { rough: .18 }), p, 4, .16, 0, { ombre: false });
      podium.castShadow = false;
      for (const z of [-1.24, 1.24]) { const c = ["#ff3fa4", "#38e1ff", "#ffffff"][Math.floor(r() * 3)]; boite(60, .025, .025, mat(c, { emissive: c, emissiveInt: 3 }), p, 4, .3, z, { ombre: false }); }
      const tissus = ["#2b2b33", "#3d2b3a", "#24303d", "#4a4a52", "#6b2b3a", "#2d3d33", "#c9b8a6"];
      for (let rg = 0; rg < 3; rg++) for (let x = -12; x < 22; x += .9) {     // le public assis
        if (r() < .12) continue;
        const g = new T.Group(); g.position.set(x + r() * .25, rg * .35, -2.4 - rg * 1.0); p.add(g);
        boite(.5, .45, .5, mat("#1a1a22"), g, 0, .22, -.05, { ombre: false });
        const c = tissus[Math.floor(r() * tissus.length)];
        mesh(new T.CapsuleGeometry(.17, .3, 4, 10), mat(c, { tissu: true }), g, 0, .78, 0, { ombre: false });
        boule(.13, mat(PEAUX[Math.floor(r() * PEAUX.length)], { rough: .6 }), g, 0, 1.18, .02, { ombre: false, seg: 14 });
        boule(.135, mat(CHEVEUX[Math.floor(r() * CHEVEUX.length)], { rough: .8 }), g, 0, 1.23, -.03, { ombre: false, seg: 12 }).scale.set(1, .8, 1);
        if (r() < .2) { const f = lueur("#ffffff", 1.4, g, .1, 1.2, .3, 0); const t0 = r() * 12, t1 = r() * 12; anim.push(t => { const u = Math.min(Math.abs(t - t0), Math.abs(t - t1)); f.material.opacity = u < .12 ? 1 - u / .12 : 0; }); }
      }
      const ecran = toile(1024, 256, (x, w, h) => { const gr = x.createLinearGradient(0, 0, w, 0); gr.addColorStop(0, "#2a0f3d"); gr.addColorStop(.5, "#5b1a63"); gr.addColorStop(1, "#1a2a5c"); x.fillStyle = gr; x.fillRect(0, 0, w, h); texte2(x, "DÉFILÉ  •  NOUVELLE COLLECTION  •  DÉFILÉ", w / 2, h / 2, 110, "#ffffff", "Anton", w * .95); });
      mesh(new T.PlaneGeometry(36, 9), new T.MeshBasicMaterial({ map: ecran, toneMapped: false }), p, 4, 6, -9, { ombre: false });
      for (let x = -14; x < 24; x += 3) boite(.08, 12, .08, mat("#ffffff", { emissive: "#c9b8ff", emissiveInt: 2.2 }), p, x, 6, -8.8, { ombre: false });
      const cone = new T.MeshBasicMaterial({ color: "#fff3d6", transparent: true, opacity: .07, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide, fog: false });
      for (let x = -12; x < 22; x += 4.5) { const c = mesh(new T.ConeGeometry(1.4, 7, 24, 1, true), cone, p, x, 3.6, 0, { ombre: false }); flaque("#fff3d6", 1.4, p, x, 0, .18).position.y = .33; }
      return { soleil: ["#fff3e0", 2.4, v3(-2, 7, 4)], hemi: ["#5b3d8a", "#120d1e", .5], env: .3, brouillard: ["#120d1e", 14, 40], expo: 1.05, face: ["#ffe6d0", 1.1] };
    },
    studio(p, r) {
      const fonds = [["#ffd9c7", "#ff8fa3"], ["#c9f2e1", "#3cc6a8"], ["#e2d6ff", "#8f6bff"], ["#d6ecff", "#3f8cff"], ["#fff1b8", "#ffb020"]], [fd, acc] = fonds[Math.floor(r() * fonds.length)];
      faitCiel(fd, fd, fd);
      const forme = new T.Shape(); forme.moveTo(30, -.1); forme.lineTo(-6, -.1);           // fond courbe (cyclo)
      for (let k = 0; k <= 16; k++) { const a = k / 16 * PI / 2; forme.lineTo(-6 - Math.sin(a) * 3, 2.9 - Math.cos(a) * 3); }
      forme.lineTo(-9, 30); forme.lineTo(-8.9, 30);
      for (let k = 16; k >= 0; k--) { const a = k / 16 * PI / 2; forme.lineTo(-6 - Math.sin(a) * 2.9, 2.9 - Math.cos(a) * 2.9); }
      forme.lineTo(30, 0);
      const cyclo = mesh(new T.ExtrudeGeometry(forme, { depth: 80, bevelEnabled: false, curveSegments: 4 }), mat(fd, { rough: .95 }), p, 44, 0, 0, { ombre: false });
      cyclo.rotation.y = -PI / 2;
      const pastels = [acc, "#ffffff", shade(acc, .45), "#ffd166", "#7ad7f0", "#ff9ecb"];
      const formes = [() => new T.SphereGeometry(.4, 32, 20), () => new T.TorusGeometry(.38, .14, 20, 40), () => new T.RoundedBoxGeometry(.6, .6, .6, 4, .1), () => new T.ConeGeometry(.4, .8, 32), () => new T.CylinderGeometry(.3, .3, .7, 32), () => new T.TorusKnotGeometry(.28, .09, 80, 12)];
      for (let i = 0; i < 16; i++) {
        const c = pastels[Math.floor(r() * pastels.length)], m = mesh(formes[Math.floor(r() * formes.length)](), mat(c, { rough: .25, metal: .05 }), p, ecarte(X0 - 2.5 + i / 16 * (XF() + 9 - X0) + r() * .8, -2), .45 + r() * 2.4, -1.8 - r() * 3, { contour: true });
        const s = .6 + r() * .9, ph = r() * 6, vy = .3 + r() * .4, y0 = m.position.y; m.scale.setScalar(s); m.rotation.set(r() * 3, r() * 3, 0);
        anim.push(t => { m.position.y = y0 + Math.sin(t * vy * 2 + ph) * .15; m.rotation.y = ph + t * vy; m.rotation.x = ph * .5 + t * vy * .6; });
      }
      const pct = new T.Group(); pct.position.set(XF() + 1.3, 2.2, -2.6); p.add(pct);           // un grand « % » qui tourne
      const mp = mat(acc, { rough: .2, metal: .1 });
      mesh(new T.TorusGeometry(.32, .12, 16, 32), mp, pct, -.42, .48, 0, { contour: true }); mesh(new T.TorusGeometry(.32, .12, 16, 32), mp, pct, .42, -.48, 0, { contour: true });
      rboite(.26, 1.9, .26, .1, mp, pct, 0, 0, 0, { contour: true }).rotation.z = -.55;
      anim.push(t => { pct.rotation.y = Math.sin(t * .9) * .6; pct.position.y = 2.2 + Math.sin(t * 1.3) * .12; });
      return { soleil: ["#ffffff", 2.3, v3(-3, 7, 6)], hemi: ["#ffffff", shade(fd, -.2), 1.1], env: .8, brouillard: null, expo: 1 };
    },
    toits(p, r) {
      faitCiel("#2b2d72", "#ff8a6a", "#ffcf8a");
      lueur("#ffd08a", 90, S, 40, 18, -320, 1); lueur("#ff9a6a", 220, S, 40, 10, -330, .5);
      const dalles = repete(pave("#b9aea4", "#9a8f86", 512, 6, r), 20, 6);
      mesh(new T.PlaneGeometry(60, 17.4), mat("#ffffff", { map: dalles, rough: .9 }), p, 4, 0, 5.3, { ombre: false }).rotation.x = -PI / 2;
      boite(60, 1.0, .35, mat("#a59486", { rough: .9 }), p, 4, .5, -3.2, { ombre: false });
      boite(60, .12, .5, mat("#8e7f73", { rough: .9 }), p, 4, 1.04, -3.2, { ombre: false });
      lointain(p, r, -30, -90, -120, 140, "#3b2f5c", 8, 60, fenetresLoin(r, "#2e2448", "#ffcf7a", .3));
      const cuve = new T.Group(); cuve.position.set(9.5, 0, -2.2); cuve.scale.setScalar(.7); p.add(cuve);       // château d'eau
      const bois = mat("#7a5a44", { rough: .9 });
      cyl(1.3, 1.3, 2.4, bois, cuve, 0, 4.2, 0); mesh(new T.ConeGeometry(1.45, .9, 20), mat("#4a3a30"), cuve, 0, 5.85, 0);
      for (const [sx, sz] of [[-.9, -.9], [.9, -.9], [-.9, .9], [.9, .9]]) cyl(.07, .07, 3, mat("#3a3a40", { metal: .5, rough: .5 }), cuve, sx, 1.5, sz, { seg: 8 });
      for (let x0 = -13; x0 < 22; x0 += 7) {              // guirlandes lumineuses
        const x = ecarte(x0, -2.6);
        cyl(.04, .05, 2.8, mat("#2b2b30"), p, x, 1.4, -2.6, { seg: 8 });
        for (let k = 1; k < 14; k++) { const u = k / 14, c = ["#ffe0a0", "#ffd080", "#fff2c8"][k % 3]; boule(.05, mat(c, { emissive: c, emissiveInt: 3 }), p, x + u * 7, 2.75 - Math.sin(u * PI) * .55, -2.6, { ombre: false, seg: 8 }); }
      }
      for (let i = 0; i < 5; i++) { const g = new T.Group(); g.position.set(ecarte(-11 + i * 7.5 + r() * 2), 0, -2.4); p.add(g); cyl(.3, .24, .55, mat("#c9673a", { rough: .9 }), g, 0, .27, 0, { seg: 14 }); arbre(g, 0, .0, .45, "#4f8a3e", r).position.y = .35; }
      for (let i = 0; i < 3; i++) { const a = new T.Group(); a.position.set(ecarte(-8 + i * 11), 1.1, -3.4); p.add(a); cyl(.02, .02, 2.2, mat("#55555c", { metal: .6, rough: .4 }), a, 0, 1.1, 0, { seg: 6 }); boite(.8, .02, .02, mat("#55555c"), a, 0, 1.9, 0); }
      return { soleil: ["#ffb27a", 2.2, v3(-5, 4, 6)], hemi: ["#8a7ad8", "#d8a080", 1.05], env: .35, brouillard: ["#d98a8a", 40, 170], expo: 1.05, contre: ["#ff9a5a", 2.5, v3(3, 4, -8)] };
    },
  };

  /* ============================================================ le personnage */
  const DIM = { cuisse: .36, tibia: .34, cheville: .085, epY: .43, bras: .25, avb: .23 };
  function profilTorse(f, k = 1, plus = 0, bas = 0) {
    const pts = f ? [[.168, 0], [.153, .09], [.138, .19], [.16, .31], [.17, .38], [.163, .44], [.122, .49], [.065, .52]]
                  : [[.167, 0], [.164, .1], [.161, .2], [.18, .31], [.188, .39], [.175, .45], [.13, .5], [.065, .525]];
    const out = pts.map(([rr, y]) => new T.Vector2(rr * k + plus, y));
    if (bas < 0) { out.unshift(new T.Vector2(pts[0][0] * k + plus + .01, bas * .5), new T.Vector2(pts[0][0] * k + plus + .045, bas)); }
    return out;
  }
  function rayonA(pts, y) { for (let i = 0; i < pts.length - 1; i++) if (y >= pts[i].y && y <= pts[i + 1].y) return lerp(pts[i].x, pts[i + 1].x, (y - pts[i].y) / (pts[i + 1].y - pts[i].y)); return pts[pts.length - 1].x; }
  function surTete(rt, ax, ay, k = 1) { return v3(rt * k * Math.sin(ax) * Math.cos(ay), rt * k * Math.sin(ay), rt * k * Math.cos(ax) * Math.cos(ay)); }

  function creePerso(p) {
    TRAME = POP && !BLOC;
    const f = p.genre === "f", rT = p.carica ? TETE_CAR.r * TETE_CAR.k : p.sig ? TETE_SIG.r : TOON ? .25 : .215, peau = mat(p.peau, { rough: .55 }), cheveux = mat(p.cheveux, { rough: .6 });
    const ZS = .74;                                   // le torse est ovale (moins profond que large)
    const L = p.carrure || 1, La = 1 + (L - 1) * .55;  // carrure : les caricatures sont trapues (torse, bras et jambes plus larges)
    const racine = new T.Group(), corps = new T.Group(); racine.add(corps); S.add(racine);
    racine.scale.setScalar(p.taille);
    const pp = { racine, corps, jambes: [], bras: [], rT, p };
    const tissu = (c, motif, second) => { const tx = motifTex(c, motif, second); return mat(tx ? "#ffffff" : c, { tissu: true, map: tx }); };
    const b = p.bas, nues = !!p.robe || b.sous === "jupe" || b.sous === "short";
    const mBas = tissu(b.col);
    // bassin
    const bassin = boule(.168 * L, p.robe ? tissu(p.robe.col, p.robe.motif) : mBas, corps, 0, 0, 0, { contour: true }); bassin.scale.set(1, .62, ZS);
    // jambes
    const largeur = ({ legging: .078, jogging: .097, cargo: .1, short: .1 }[b.sous] || .092) * L;
    for (const s of [1, -1]) {
      const cuisse = new T.Group(); cuisse.position.set(s * .092 * L, 0, 0); corps.add(cuisse);
      const genou = new T.Group(); genou.position.y = -DIM.cuisse; cuisse.add(genou);
      const cheville = new T.Group(); cheville.position.y = -DIM.tibia; genou.add(cheville);
      if (nues) { capsule(.074 * La, DIM.cuisse, peau, cuisse); capsule(.063 * La, DIM.tibia, peau, genou); }
      if (b.sous === "short" && !p.robe) capsule(largeur, DIM.cuisse * .55, mBas, cuisse);
      else if (!nues) {
        capsule(largeur, DIM.cuisse, mBas, cuisse);
        capsule(largeur * .88, DIM.tibia - .02, mBas, genou);
        if (b.sous === "jogging") { const r = mesh(new T.TorusGeometry(largeur * .78, .018, 8, 18), tissu(shade(b.col, -.12)), genou, 0, -DIM.tibia + .04, 0); r.rotation.x = PI / 2; }
        if (b.sous === "cargo") rboite(.03, .12, .1, .012, tissu(shade(b.col, -.1)), cuisse, s * (largeur + .005), -DIM.cuisse * .55, 0);
      }
      chaussure(p.chaussures, cheville, s, f, peau, La);
      pp.jambes.push({ cuisse, genou, cheville, s });
    }
    // torse
    const torse = new T.Group(); torse.position.y = .02; corps.add(torse); pp.torse = torse;
    const h = p.haut, ample = { pull: 1.05, sweat: 1.07, hoodie: 1.07, chemise: 1.01, maillot: 1.02, debardeur: .97 }[h.sous] || 1;
    const prof = profilTorse(f, (p.robe ? .98 : ample) * L);
    const mHaut = p.robe ? tissu(p.robe.col, p.robe.motif) : tissu(h.col, h.motif, h.second);
    const corpsTorse = mesh(new T.LatheGeometry(prof, 40), mHaut, torse, 0, 0, 0, { contour: true }); corpsTorse.scale.z = ZS;
    if (p.ventre && !p.veste) boule(.165 * L, mHaut, torse, 0, .17, .045, { seg: 28, contour: true }).scale.set(1.08, .9, .95 * p.ventre);   // bedaine de tonton
    const avant = y => rayonA(prof, y) * ZS;
    const fonce = c => tissu(shade(c, -.16));
    cyl(.056, .06, .1, peau, torse, 0, .55, 0, { seg: 16 });
    if (!p.robe) {
      if (["pull", "sweat", "hoodie"].includes(h.sous)) { const o = mesh(new T.TorusGeometry(prof[0].x - .005, .022, 10, 40), fonce(h.col), torse, 0, .025, 0); o.rotation.x = PI / 2; o.scale.y = ZS; }
      if (["tee", "pull", "sweat", "debardeur", "maillot"].includes(h.sous)) { const o = mesh(new T.TorusGeometry(.066, h.sous === "tee" ? .011 : .016, 8, 28), h.sous === "maillot" ? tissu(h.second || "#ffffff") : fonce(h.col), torse, 0, .515, 0); o.rotation.x = PI / 2; o.scale.y = ZS + .1; }
      if (h.sous === "polo" || h.sous === "chemise") {
        const col = cyl(.068, .09, .055, fonce(h.col), torse, 0, .52, 0, { ouvert: true, seg: 24 }); col.material.side = T.DoubleSide; col.scale.z = .85;
        rboite(.035, h.sous === "polo" ? .1 : .45, .01, .004, fonce(h.col), torse, 0, h.sous === "polo" ? .44 : .27, avant(h.sous === "polo" ? .44 : .3) + .003);
        const nb = h.sous === "polo" ? 2 : 5;
        for (let i = 0; i < nb; i++) { const y = .47 - i * (h.sous === "polo" ? .05 : .085); boule(.009, mat(shade(h.col, -.4), { rough: .3 }), torse, 0, y, avant(y) + .01, { seg: 8, ombre: false }); }
      }
      if (h.sous === "hoodie") {
        const geo = new T.TorusGeometry(.105, .055, 12, 24, PI * 1.25); geo.rotateZ(PI / 2 - PI * .625); geo.rotateX(PI / 2); geo.rotateY(PI);
        mesh(geo, fonce(h.col), torse, 0, .52, -.02, { contour: true });
        rboite(.2, .1, .03, .015, fonce(h.col), torse, 0, .16, avant(.16) + .005);
        for (const s of [-1, 1]) { const c = capsule(.007, .12, mat("#f2f2f2"), torse, { contour: false }); c.position.set(s * .035, .5, avant(.48) + .012); }
      }
    }
    // jupe ou robe
    if (p.robe || b.sous === "jupe") {
      const c = p.robe ? p.robe.col : b.col, long = p.robe ? -.5 : -.4, larg = (p.robe ? .31 : .27) * L;
      const jupe = mesh(new T.LatheGeometry([new T.Vector2(.152 * L, .06), new T.Vector2(.165 * L, -.05), new T.Vector2(larg * .85, long * .6), new T.Vector2(larg, long), new T.Vector2(larg - .01, long - .012)], 40), p.robe ? mHaut : tissu(c), corps, 0, 0, 0, { contour: true });
      jupe.material.side = T.DoubleSide; jupe.scale.z = .86; pp.jupe = jupe;
    }
    // veste
    const v = p.veste;
    if (v) {
      const sous = v.sous, ouverte = sous === "veste" || sous === "manteau", gonfle = sous === "doudoune";
      const pv = profilTorse(f, (gonfle ? 1.18 : 1.08) * L, .01, sous === "manteau" ? -.42 : -.05);
      if (sous === "polaire" || gonfle) pv.push(new T.Vector2(.075, .58), new T.Vector2(.07, .6));
      const gap = ouverte ? .62 : 0, mv = tissu(v.col);
      if (ouverte) mv.side = T.DoubleSide;
      const shell = mesh(new T.LatheGeometry(pv, 48, gap / 2, 2 * PI - gap), mv, torse, 0, 0, 0, { contour: true }); shell.scale.z = ZS + .04;
      const av = y => rayonA(pv, y) * (ZS + .04);
      if (gonfle) for (let i = 0; i < 5; i++) { const y = .02 + i * .11; const o = mesh(new T.TorusGeometry(rayonA(pv, y) - .004, .026, 10, 48), mv, torse, 0, y, 0); o.rotation.x = PI / 2; o.scale.y = ZS + .04; }
      if (!ouverte) { const pts = []; for (let y = pv[0].y + .02; y < .56; y += .04) pts.push(v3(0, y, av(y) + .004)); mesh(new T.TubeGeometry(new T.CatmullRomCurve3(pts), 24, .006, 6), mat(shade(v.col, -.35), { rough: .4, metal: .3 }), torse, 0, 0, 0, { ombre: false }); }
      if (sous === "blouson") { const o = mesh(new T.TorusGeometry(pv[0].x - .002, .026, 10, 40), fonce(v.col), torse, 0, pv[0].y + .02, 0); o.rotation.x = PI / 2; o.scale.y = ZS + .04; }
      if (ouverte) {
        for (const s of [-1, 1]) { const rev = rboite(.06 * L, .2, .012, .005, fonce(v.col), torse, s * .065 * L, .43, av(.43) + .006); rev.rotation.z = s * .38; rev.rotation.x = -.25; }
        if (sous === "manteau") for (let i = 0; i < 3; i++) boule(.012, mat(shade(v.col, -.45)), torse, .11, .3 - i * .12, av(.3 - i * .12) * .96, { seg: 8 });
      } else { const c = cyl(.078, .085, .07, mv, torse, 0, .54, 0, { ouvert: true, seg: 24 }); c.material.side = T.DoubleSide; c.scale.z = .85; }
      pp.veste = shell;
    }
    // bras
    const manche = v && !v.sansManches ? { col: v.col, long: "longues", sous: v.sous } : p.robe ? { col: p.robe.col, long: "courtes", sous: "tee", motif: p.robe.motif } : { col: h.col, long: h.manches, sous: h.sous, motif: h.motif, second: h.second };
    const mM = manche.col === (v && v.col) ? tissu(v.col) : tissu(manche.col, manche.motif, manche.second);
    const rm = (manche.sous === "doudoune" ? .094 : ["pull", "sweat", "hoodie", "blouson", "polaire"].includes(manche.sous) ? .074 : .07) * La;
    const gants = p.acc.gants && p.acc.gants.col;
    for (const s of [1, -1]) {
      const epaule = new T.Group(); epaule.position.set(s * (f ? .165 : .18) * L, DIM.epY, 0); torse.add(epaule);
      const coude = new T.Group(); coude.position.y = -DIM.bras; epaule.add(coude);
      const main = new T.Group(); main.position.y = -DIM.avb; coude.add(main);
      capsule(.055 * La, DIM.bras, peau, epaule); capsule(.05 * La, DIM.avb, peau, coude);
      boule(.062 * La, gants ? tissu(gants) : peau, main, 0, -.035, 0, { contour: true }).scale.set(.9, 1.1, .8);
      if (manche.long !== "aucune") {
        boule(rm + .004, mM, epaule, 0, 0, 0, { contour: true });
        if (manche.long === "courtes") capsule(rm + .004, DIM.bras * .42, mM, epaule);
        else {
          capsule(rm, DIM.bras, mM, epaule); capsule(rm - .006, DIM.avb * .78, mM, coude);
          if (["pull", "sweat", "hoodie", "blouson", "polaire", "doudoune"].includes(manche.sous)) { const o = mesh(new T.TorusGeometry(rm - .012, .014, 8, 18), fonce(manche.col), coude, 0, -DIM.avb * .8, 0); o.rotation.x = PI / 2; }
          if (manche.sous === "doudoune") for (const y of [-.09, -.18]) { const o = mesh(new T.TorusGeometry(rm - .006, .018, 8, 18), mM, epaule, 0, y, 0); o.rotation.x = PI / 2; }
        }
      }
      if (gants) { const o = mesh(new T.TorusGeometry(.05, .016, 8, 16), tissu(shade(gants, -.15)), coude, 0, -DIM.avb + .02, 0); o.rotation.x = PI / 2; }
      pp.bras.push({ epaule, coude, main, s });
    }
    // sacs
    if (p.acc.sac) {
      const c = p.acc.sac.col, pts = [];
      for (let k = 0; k < 48; k++) { const a = k / 48 * 2 * PI, q = v3(Math.cos(a) * .3, 0, Math.sin(a) * .155).applyAxisAngle(v3(0, 0, 1), 1.0); pts.push(q.add(v3(0, .27, 0))); }
      mesh(new T.TubeGeometry(new T.CatmullRomCurve3(pts, true), 64, .011, 6, true), mat(shade(c, -.25), { rough: .6 }), torse, 0, 0, 0, { ombre: false });
      const sac = rboite(.22, .17, .075, .03, mat(c, { rough: .55 }), torse, -.2, .0, .02, { contour: true }); sac.rotation.y = -.25;
      boite(.18, .012, .08, mat(shade(c, -.2)), sac, 0, .06, 0, { ombre: false });
    }
    if (p.acc.sacados) {
      const c = p.acc.sacados.col, m = mat(c, { rough: .7 });
      const sad = rboite(.27, .34, .14, .05, m, torse, 0, .25, -avant(.3) - .07, { contour: true });
      rboite(.18, .12, .05, .02, mat(shade(c, -.15)), sad, 0, -.08, -.08);
      for (const s of [-1, 1]) { const pts = []; for (let k = 0; k < 32; k++) { const a = k / 32 * 2 * PI; pts.push(v3(s * .095, .3 + Math.sin(a) * .19, Math.cos(a) * .15 - .01)); } mesh(new T.TubeGeometry(new T.CatmullRomCurve3(pts, true), 40, .014, 6, true), mat(shade(c, -.3)), torse, 0, 0, 0, { ombre: false }); }
    }
    // tête
    // cravate, collier de perles, chaîne en or (les caricatures)
    if (p.cravate) {
      const mC = mat(p.cravate, { tissu: true }), z = avant(.4) + .012;
      rboite(.05, .042, .032, .012, mC, torse, 0, .505, avant(.5) + .016, { contour: true }).rotation.x = -.25;
      const sh = new T.Shape(); sh.moveTo(-.02, 0); sh.lineTo(.02, 0); sh.lineTo(.036, -.28); sh.lineTo(0, -.325); sh.lineTo(-.036, -.28); sh.closePath();
      const lame = mesh(new T.ExtrudeGeometry(sh, { depth: .01, bevelEnabled: false }), mC, torse, 0, .49, z, { contour: true }); lame.rotation.x = -.1;
    }
    if (p.collier) { const mP = mat(p.collier, { rough: .2 }); for (let i = 0; i < 22; i++) { const a = i / 22 * 2 * PI; boule(.0135, mP, torse, Math.sin(a) * .088, .53 - .045 * (1 + Math.cos(a)) / 2, Math.cos(a) * .08 + .012, { seg: 10, ombre: false }); } }
    if (p.chaine) {
      const pts = []; for (let i = 0; i < 40; i++) { const a = i / 40 * 2 * PI; pts.push(v3(Math.sin(a) * .09, .535 - .09 * Math.pow((1 + Math.cos(a)) / 2, 2), Math.cos(a) * .082 + .01 + .03 * (1 + Math.cos(a)) / 2)); }
      const mO = mat("#ffc83a", { rough: .25, metal: .6 }); mesh(new T.TubeGeometry(new T.CatmullRomCurve3(pts, true), 60, .0065, 6, true), mO, torse, 0, 0, 0, { ombre: false });
      boule(.022, mO, torse, 0, .43, .135, { seg: 12, contour: true }).scale.set(1, 1.2, .4);
    }
    const tete = new T.Group(); tete.position.y = p.carica ? .575 + TETE_CAR.r * TETE_CAR.sc[1] * TETE_CAR.k * .84 : .575 + rT * (p.sig ? .86 : .92); torse.add(tete); pp.tete = tete;
    if (p.carica) { teteCarica(pp, p, tete, peau); accessoiresTete(pp, p, .3); }
    else if (p.sig) { teteSignature(pp, p, tete, peau); accessoiresTete(pp, p, .29); }
    else {
    boule(rT, peau, tete, 0, 0, 0, { seg: 40, contour: true }).scale.set(1, 1.04, .97);
    for (const s of [-1, 1]) boule(.036, peau, tete, s * rT * .97, -.01, 0, { seg: 14 }).scale.set(.55, 1, .85);
    boule(.022, mat(shade(p.peau, -.06), { rough: .5 }), tete, 0, -rT * .16, rT * .99, { seg: 14 });
    const yeux = [], sourcils = [], noir = mat("#15121a", { rough: .12 }), blanc = new T.MeshBasicMaterial({ color: "#ffffff" });
    const ty = TOON ? .042 : .031;
    for (const s of [-1, 1]) {
      const o = new T.Group(); o.position.copy(surTete(rT, s * .36, .06, .975)); o.rotation.set(-.06, s * .36, 0); tete.add(o);
      const e = boule(ty, noir, o, 0, 0, 0, { seg: 18, ombre: false }); e.scale.set(1, 1.3, .5);
      boule(ty * .32, blanc, o, -ty * .3, ty * .55, ty * .4, { seg: 8, ombre: false });
      yeux.push(o);
      const sc = capsule(.009, .045, mat(shade(p.cheveux, .05)), tete, { contour: false, ombre: false });
      sc.geometry.translate(0, .0225, 0); sc.rotation.z = PI / 2; sc.position.copy(surTete(rT, s * .36, .33, 1)); sourcils.push(sc);
    }
    const bouche = new T.Group(); bouche.position.copy(surTete(rT, 0, -.34, .985)); bouche.rotation.x = .34; tete.add(bouche);
    const sourire = mesh(new T.TorusGeometry(.04, .009, 8, 24, PI), mat("#5a2027", { rough: .4 }), bouche, 0, .012, 0, { ombre: false }); sourire.rotation.z = PI;
    const ouverte = boule(.042, mat("#4a1820", { rough: .5 }), bouche, 0, -.005, 0, { seg: 16, ombre: false }); ouverte.scale.set(.9, 1.15, .35);
    boule(.022, mat("#e0707a"), ouverte, 0, -.016, .012, { seg: 10, ombre: false }).scale.set(1.2, .6, 1);
    for (const s of [-1, 1]) { const j = boule(.034, new T.MeshBasicMaterial({ color: "#ff7a8a", transparent: true, opacity: .35 }), tete, 0, 0, 0, { seg: 12, ombre: false }); j.position.copy(surTete(rT, s * .58, -.2, .985)); j.rotation.y = s * .58; j.scale.set(1.2, .75, .25); }
    pp.visage = { yeux, sourcils, sourire, ouverte };
    coiffure(pp, p, cheveux, rT);
    accessoiresTete(pp, p, rT);
    }
    if (p.acc.echarpe) {
      const c = p.acc.echarpe.col, m = tissu(c, p.acc.echarpe.motif, p.acc.echarpe.second);
      const o = mesh(new T.TorusGeometry(.085, .042, 12, 28), m, torse, 0, .545, .0, { contour: true }); o.rotation.x = PI / 2; o.scale.set(1.05, .9, 1);
      const pan = rboite(.08, .27, .03, .014, m, torse, .055, .38, avant(.4) + .045, { contour: true }); pan.rotation.set(-.12, 0, .06);
      for (let i = 0; i < 4; i++) boite(.008, .03, .02, m, pan, -.03 + i * .02, -.15, 0, { ombre: false });
    }
    TRAME = false;
    return pp;
  }
  function chaussure(c, cheville, s, f, peau, k = 1) {
    const g = new T.Group(); g.position.y = -DIM.cheville; g.scale.set(k, 1, k); cheville.add(g);
    const semelle = mat(c.semelle || "#f3f2ee", { rough: .7 }), dessus = mat(c.col, { rough: .55, tissu: c.sous === "sneaker" });
    if (c.sous === "claquette") {
      boule(.05, peau, g, 0, .045, .05, { seg: 14 }).scale.set(1, .55, 2.2);
      rboite(.11, .03, .27, .012, semelle, g, 0, .015, .045, { contour: true });
      rboite(.115, .04, .08, .015, dessus, g, 0, .05, .06, { contour: true });
      return;
    }
    rboite(.132, .045, .31, .02, semelle, g, 0, .0225, .05, { contour: true });
    const corps = rboite(.122, .125, .15, .04, dessus, g, 0, .1, -.025, { contour: true });       // talon et cheville
    rboite(.12, .075, .2, .034, dessus, g, 0, .075, .095, { contour: true });                      // avant du pied
    if (c.sous !== "boot") cyl(.066, .07, .05, mat(shade(c.col, -.15), { rough: .6 }), g, 0, .16, -.03, { seg: 18 });
    if (c.sous === "boot") cyl(.062, .066, .16, dessus, g, 0, .15, -.01, { seg: 18 });
    if (c.sous === "mocc") rboite(.07, .012, .07, .005, mat(shade(c.col, -.25)), g, 0, .112, .095);
    if (c.sous === "sneaker") {
      for (let i = 0; i < 3; i++) { const l = boite(.07, .012, .016, mat(lum(c.col) > .5 ? shade(c.col, -.45) : "#f4f4f2"), g, 0, .148 - i * .022, .03 + i * .04, { ombre: false }); l.rotation.x = .5; }
      if (c.detail) for (const sx of [-1, 1]) { const d = boule(.06, mat(c.detail, { rough: .5 }), g, sx * .061, .08, .04, { seg: 14, ombre: false }); d.scale.set(.06, .38, 1.5); d.rotation.x = .25; }
    }
  }
  function coiffure(pp, p, m, rT) {
    const t = pp.tete, cache = p.acc.bonnet || p.acc.casquette || p.acc.bob;
    const calotte = (theta, rot) => { const c = mesh(new T.SphereGeometry(rT * 1.055, 36, 18, 0, 2 * PI, 0, theta), m, t, 0, .01, 0, { contour: true }); c.rotation.x = rot; return c; };
    if (p.coiffure === "court") { if (!cache) calotte(PI * .5, -.42); const f = boule(rT * .5, m, t, .03, rT * .72, rT * .55, { seg: 16 }); f.scale.set(1.5, .45, .8); f.rotation.z = -.2; f.visible = !cache; }
    else if (p.coiffure === "boucle") { if (!cache) for (const [ax, ay] of [[0, 1.2], [.7, .95], [-.7, .95], [1.35, .55], [-1.35, .55], [2.2, .55], [-2.2, .55], [PI, .5], [0, .75], [.4, .5], [-.4, .5], [2.8, .9], [-2.8, .9], [1.6, .2], [-1.6, .2], [PI, .1]]) { const q = surTete(rT, ax, ay, .98); boule(rT * .34, m, t, q.x, q.y, q.z, { seg: 14, contour: true }); } }
    else {
      if (!cache) calotte(PI * .52, -.36);
      if (p.coiffure === "carre") { const l = mesh(new T.LatheGeometry([new T.Vector2(rT * 1.06, .06), new T.Vector2(rT * 1.12, -.08), new T.Vector2(rT * 1.1, -.17), new T.Vector2(rT * .9, -.19)], 36, .85, 2 * PI - 1.7), m, t, 0, 0, 0, { contour: true }); l.material = m.clone(); l.material.side = T.DoubleSide; }
      else { const q = new T.Group(); q.position.set(0, rT * .35, -rT * .92); t.add(q); pp.queue = q; boule(.035, mat("#d94f6b"), q, 0, 0, 0, { seg: 10 }); const c = capsule(.055, .17, m, q); c.rotation.x = .35; c.position.y = -.02; }
    }
  }
  function accessoiresTete(pp, p, rT) {
    const t = pp.tete, a = p.acc, tissu = c => mat(c, { tissu: true });
    const dome = (rD, yb, m, g, sy = 1) => mesh(new T.SphereGeometry(rD, 40, 20, 0, 2 * PI, 0, Math.acos(yb / rD)), m, g, 0, 0, 0, { contour: true }).scale.set(1, sy, 1);
    if (a.bonnet) {
      const g = new T.Group(); g.rotation.x = -.24; t.add(g); const c = a.bonnet.col, rD = rT * 1.09, yb = rT * .3;
      dome(rD, yb, tissu(c), g, 1.12);
      const rb = Math.sqrt(rD * rD - yb * yb) + .012;
      cyl(rb, rb + .004, .1, tissu(shade(c, -.12)), g, 0, yb * 1.12 + .03, 0, { seg: 40, contour: true });
      boule(.065, tissu(a.bonnet.second && dist(a.bonnet.second, c) > 60 ? a.bonnet.second : shade(c, .3)), g, 0, rD * 1.12 + .04, 0, { seg: 16, contour: true });
    }
    if (a.casquette) {
      const g = new T.Group(); g.rotation.x = -.18; t.add(g); const c = a.casquette.col, rD = rT * 1.07, yb = rT * .28;
      dome(rD, yb, mat(c, { rough: .7 }), g);
      const vis = mesh(new T.CylinderGeometry(rT * .85, rT * .85, .014, 24, 1, false, -PI / 2, PI), mat(shade(c, -.15), { rough: .7 }), g, 0, yb + .005, rT * .62, { contour: true }); vis.scale.z = 1.35; vis.rotation.x = .1;
      boule(.02, mat(shade(c, -.2)), g, 0, rT * 1.07 + .01, 0, { seg: 8 });
    }
    if (a.bob) {
      const g = new T.Group(); g.rotation.x = -.15; t.add(g); const c = a.bob.col, rD = rT * 1.08, yb = rT * .3, rb = Math.sqrt(rD * rD - yb * yb);
      dome(rD, yb, tissu(c), g);
      const bord = cyl(rb, rb * 1.5, .08, tissu(shade(c, -.1)), g, 0, yb - .03, 0, { ouvert: true, seg: 40 }); bord.material.side = T.DoubleSide;
    }
    if (a.lunettes) {
      const c = shade(a.lunettes.col, -.3), mm = mat(c, { rough: .3 }), verre = mat("#1a1d26", { rough: .05, metal: .3 });
      for (const s of [-1, 1]) { const q = surTete(rT, s * .36, .06, 1.03); const o = mesh(new T.CylinderGeometry(.045, .045, .012, 24), verre, t, q.x, q.y, q.z, { ombre: false }); o.rotation.order = "YXZ"; o.rotation.set(PI / 2, s * .36, 0); const r2 = mesh(new T.TorusGeometry(.046, .008, 8, 24), mm, t, q.x, q.y, q.z + .004); r2.rotation.y = s * .36; }
      const q = surTete(rT, 0, .08, 1.05); boite(.05, .01, .01, mm, t, q.x, q.y, q.z);
      for (const s of [-1, 1]) { const q2 = surTete(rT, s * .75, .06, 1.03); const b = boite(.01, .01, rT * .9, mm, t, q2.x, q2.y, q2.z - rT * .35); b.rotation.y = s * .2; }
    }
  }

  /* ------------------------------------------------------------ le duo signature (« elle » et « lui ») */
  // tête en « super-ellipsoïde » : entre la boule et le cube, c'est ce qui les rend reconnaissables de loin
  const TETE_SIG = { r: .27, p: 2.6, sc: [1.04, .97, .9] };
  function dirSph(th, ph) { return v3(Math.sin(ph) * Math.sin(th), Math.cos(th), Math.cos(ph) * Math.sin(th)); }
  function surSuper(d, r, p, sc) {                // point (et normale) de la surface dans la direction d
    const t = r / Math.pow(Math.pow(Math.abs(d.x / sc[0]), p) + Math.pow(Math.abs(d.y / sc[1]), p) + Math.pow(Math.abs(d.z / sc[2]), p), 1 / p);
    const P = d.clone().multiplyScalar(t), u = [P.x / (r * sc[0]), P.y / (r * sc[1]), P.z / (r * sc[2])];
    const n = v3(...u.map((x, i) => Math.sign(x) * Math.pow(Math.abs(x), p - 1) / sc[i])).normalize();
    return { P, n };
  }
  // coque (crâne, cheveux) : nappe paramétrée, avec un bord inférieur thMax(ph) bien net (frange, nuque) et un rayon qui peut s'évaser
  function coque(r, p, sc, thMax, o = {}) {
    const ws = o.ws || 72, hs = o.hs || 28, ph0 = o.ph0 ?? -PI, ph1 = o.ph1 ?? PI, th0 = o.th0 || 0, evase = o.evase || (() => 1);
    const pos = [], nor = [], idx = [], uv = [];
    for (let j = 0; j <= hs; j++) for (let i = 0; i <= ws; i++) {
      const ph = lerp(ph0, ph1, i / ws), th = lerp(typeof th0 === "function" ? th0(ph) : th0, thMax(ph), j / hs);
      const { P, n } = surSuper(dirSph(Math.max(th, 1e-4), ph), r, p, sc), k = evase(th, ph);
      pos.push(P.x * k, P.y * k, P.z * k); nor.push(n.x, n.y, n.z); uv.push(i / ws, 1 - j / hs);
    }
    for (let j = 0; j < hs; j++) for (let i = 0; i < ws; i++) { const a = j * (ws + 1) + i, b = a + ws + 1; idx.push(a, b, a + 1, b, b + 1, a + 1); }
    const geo = new T.BufferGeometry(); geo.setAttribute("position", new T.Float32BufferAttribute(pos, 3)); geo.setAttribute("normal", new T.Float32BufferAttribute(nor, 3)); geo.setAttribute("uv", new T.Float32BufferAttribute(uv, 2)); geo.setIndex(idx);
    return geo;
  }
  const lisse = (a, b, x) => { const u = clamp((x - a) / (b - a)); return u * u * (3 - 2 * u); };
  function etiquette(parent, x, y, z, k = 1) {     // la petite étiquette de prix jaune, accrochée à un fil
    const g = new T.Group(); g.position.set(x, y, z); parent.add(g);
    cyl(.0018, .0018, .035 * k, mat("#2b1740", { trame: false }), g, 0, -.0175 * k, 0, { seg: 6, ombre: false });
    const sh = new T.Shape(), w = .026 * k, h = .05 * k, c = .012 * k;
    sh.moveTo(0, 0); sh.lineTo(w, -c); sh.lineTo(w, -h); sh.lineTo(-w, -h); sh.lineTo(-w, -c); sh.closePath();
    const trou = new T.Path(); trou.absarc(0, -c * .9, .0045 * k, 0, 2 * PI, true); sh.holes.push(trou);
    const geo = new T.ExtrudeGeometry(sh, { depth: .005 * k, bevelEnabled: false }); geo.translate(0, -.03 * k, -.0025 * k);
    mesh(geo, mat("#ffd60a", { rough: .4, trame: false }), g, 0, 0, 0, { ombre: false, contour: true });
    return g;
  }
  function teteSignature(pp, p, tete, peau) {
    const { r, p: ex, sc } = TETE_SIG, elle = p.sig === "elle";
    const cheveux = mat(p.cheveux, { rough: .5 }), encreS = "#2b1740";
    const sur = (ax, ay, k = 1) => { const q = surSuper(v3(Math.sin(ax) * Math.cos(ay), Math.sin(ay), Math.cos(ax) * Math.cos(ay)), r, ex, sc); return { P: q.P.multiplyScalar(k), n: q.n, q: new T.Quaternion().setFromUnitVectors(v3(0, 0, 1), q.n) }; };
    const pose = (o, s) => { o.position.copy(s.P); o.quaternion.copy(s.q); return o; };
    mesh(coque(r, ex, sc, () => PI, { ws: 64, hs: 40 }), peau, tete, 0, 0, 0, { contour: true });
    // yeux « malins » : grand blanc, iris sombre, paupière qui tombe à moitié
    const yeux = [], blanc = sansTrame(() => mat("#fbf8f2", { rough: .3 })), iris = sansTrame(() => mat("#24161f", { rough: .2 })), reflet = new T.MeshBasicMaterial({ color: "#ffffff" });
    const mPaup = mat(shade(p.peau, -.035), { rough: .5 }), mTrait = mat(encreS, { trame: false });
    for (const s of [-1, 1]) {
      const o = pose(new T.Group(), sur(s * .34, -.01, .985)); tete.add(o);
      const e = new T.Group(); e.scale.set(.064, .08, .04); o.add(e);
      mesh(new T.SphereGeometry(1, 28, 18), blanc, e, 0, 0, 0, { ombre: false });
      const regard = new T.Group(); e.add(regard);
      mesh(new T.SphereGeometry(.56, 20, 14), iris, regard, 0, 0, .78, { ombre: false }).scale.z = .45;
      mesh(new T.SphereGeometry(.17, 10, 8), reflet, e, -.22, .3, .99, { ombre: false });
      mesh(new T.SphereGeometry(.08, 8, 6), reflet, e, .2, -.18, 1.0, { ombre: false });
      const paup = new T.Group(); e.add(paup);
      const pm = mesh(new T.SphereGeometry(1.1, 28, 14, 0, 2 * PI, 0, PI / 2), mPaup, paup, 0, 0, 0, { ombre: false }); pm.material.side = T.DoubleSide;
      const tr = mesh(new T.TorusGeometry(1.1, .085, 6, 28, PI), mTrait, paup, 0, 0, 0, { ombre: false }); tr.rotation.x = PI / 2; tr.rotation.z = PI;
      if (elle) for (const k of [0, 1]) { const c = capsule(.05, .32, mTrait, paup, { contour: false, ombre: false }); c.position.set(s * (.82 + k * .14), 0, .55 - k * .3); c.rotation.set(0, 0, s * (2.2 + k * .35)); }
      const ferme = new T.Group(); o.add(ferme); ferme.visible = false;
      const arc = mesh(new T.TorusGeometry(.052, .0085, 8, 24, PI * .8), mTrait, ferme, 0, .012, .01, { ombre: false }); arc.rotation.z = PI * 1.1;
      if (elle) { const c = capsule(.006, .028, mTrait, ferme, { contour: false, ombre: false }); c.position.set(s * .05, -.004, .01); c.rotation.z = s * 2.3; }
      yeux.push({ o, e, regard, paup, ferme, s });
    }
    // sourcils de la couleur des cheveux (épais, très mobiles)
    const sourcils = [];
    for (const s of [-1, 1]) {
      const g2 = pose(new T.Group(), sur(s * .35, .27, 1.0)); tete.add(g2);
      const c = capsule(.016, .075, mat(p.cheveux, { trame: false }), g2, { contour: true, ombre: false }); c.geometry.translate(0, .0375, 0); c.rotation.z = PI / 2;
      sourcils.push({ g: g2, c, s, base: g2.position.clone() });
    }
    // nez, oreilles, joues, taches de rousseur
    pose(mesh(new T.SphereGeometry(elle ? .024 : .03, 14, 10), mat(shade(p.peau, -.05)), tete), sur(0, -.17, .995)).scale.set(1, .8, .7);
    for (const s of [-1, 1]) {
      const j = mesh(new T.SphereGeometry(.05, 12, 8), new T.MeshBasicMaterial({ color: "#ff5c8a", transparent: true, opacity: elle ? .4 : .3 }), tete, 0, 0, 0, { ombre: false });
      pose(j, sur(s * .6, -.17, 1.0)); j.scale.set(1, .6, .2);
      if (!elle) for (let k = 0; k < 5; k++) { const f2 = mesh(new T.SphereGeometry(.0095, 6, 4), mat(shade(p.peau, -.4), { trame: false }), tete, 0, 0, 0, { ombre: false }); pose(f2, sur(s * (.36 + (k % 3) * .09), -.1 - (k > 2 ? .07 : 0) + (k % 2) * .025, 1.003)); f2.scale.z = .3; }
      const or = mesh(new T.SphereGeometry(.05, 14, 10), peau, tete, 0, 0, 0, { contour: true }); pose(or, sur(s * 1.5, -.04, .97)); or.scale.set(.5, 1, .8);
    }
    // bouche : petit sourire en coin, grand sourire ouvert, « O »
    const b = pose(new T.Group(), sur(0, -.37, 1.0)); tete.add(b);
    const mLevre = mat("#3a1420", { trame: false });
    const coin = new T.Group(); b.add(coin);
    mesh(new T.TorusGeometry(.042, .0105, 8, 24, PI * .7), mLevre, coin, .014, .016, 0, { ombre: false }).rotation.z = PI * 1.2;
    const grand = new T.Group(); b.add(grand);
    mesh(new T.SphereGeometry(1, 24, 12, 0, 2 * PI, PI / 2, PI / 2), mat("#3a1420", { trame: false }), grand, 0, 0, 0, { ombre: false }).scale.set(.066, .055, .022);
    mesh(new T.SphereGeometry(1, 16, 8), sansTrame(() => mat("#ffffff")), grand, 0, -.008, .005, { ombre: false }).scale.set(.05, .011, .02);
    mesh(new T.SphereGeometry(1, 16, 8), mat("#e8607a", { trame: false }), grand, 0, -.038, .008, { ombre: false }).scale.set(.034, .014, .014);
    const rond = mesh(new T.SphereGeometry(1, 18, 12), mat("#3a1420", { trame: false }), b, 0, -.01, 0, { ombre: false }); rond.scale.set(.03, .038, .016);
    const plat = capsule(.008, .05, mLevre, b, { contour: false, ombre: false }); plat.rotation.z = PI / 2; plat.position.set(.025, .0, .004);
    pp.visage = { sig: true, yeux, sourcils, coin, grand, rond, plat, bouche: b };
    // cheveux
    const cache = p.acc.bonnet || p.acc.casquette || p.acc.bob;
    if (elle) {
      // carré rose à frange droite, et deux chignons sur le dessus
      const bord = ph => { const a = Math.abs(ph); return lerp(.35 * PI + .045 * Math.pow(Math.abs(Math.sin(ph * 4.2)), .6), lerp(.62 * PI, .68 * PI, lisse(1.9, 2.6, a)), lisse(.82, 1.02, a)); };
      const evase = (th, ph) => 1.07 + .16 * lisse(.4 * PI, .66 * PI, th) * lisse(.7, 1.2, Math.abs(ph)) + .03 * lisse(.2 * PI, .35 * PI, th);
      const geo = coque(r, ex, sc, bord, { ws: 96, hs: 30, th0: cache ? (ph => Math.min(bord(ph) - .05, .44 * PI)) : 0, evase });
      const m = mesh(geo, cheveux, tete, 0, 0, 0, { contour: true }); m.material = cheveux.clone(); m.material.side = T.DoubleSide;
      if (!cache) {
        const d = sur(0, 1.25, 1.0).P, chig = new T.Group(); chig.position.set(d.x, d.y + .02, d.z - .07); chig.rotation.x = -.42; tete.add(chig);
        const cg = boule(r * .56, cheveux, chig, 0, r * .52, 0, { seg: 36, contour: true }); cg.scale.set(1.08, .92, 1);
        const anneau = mesh(new T.TorusGeometry(r * .36, .02, 8, 30), mat("#ffd60a", { trame: false }), chig, 0, r * .08, 0, { contour: true }); anneau.rotation.x = PI / 2;
        boule(r * .2, cheveux, chig, r * .32, r * .78, -r * .1, { seg: 18, contour: true });
        pp.chignons = [chig];
      }
      for (const s of [-1, 1]) { const q = sur(s * 1.42, -.5, 1.0).P; pp.boucles = pp.boucles || []; pp.boucles.push(etiquette(tete, q.x * 1.08, q.y, q.z, 1.35)); }
    } else {
      // court sur les côtés, grosse vague bleue sur le dessus
      const bord = ph => { const a = Math.abs(ph); return lerp(.29 * PI + .07 * PI * lisse(-.2, .7, ph) * (1 - lisse(.7, 1.1, ph)), lerp(.44 * PI, .6 * PI, lisse(1.7, 2.6, a)), lisse(.6, 1.25, a)); };
      const geo = coque(r, ex, sc, bord, { ws: 80, hs: 24, th0: cache ? (ph => Math.min(bord(ph) - .05, .4 * PI)) : 0, evase: () => 1.05 });
      const m = mesh(geo, cheveux, tete, 0, 0, 0, { contour: true }); m.material = cheveux.clone(); m.material.side = T.DoubleSide;
      if (!cache) {
        // la vague : une grosse mèche qui roule vers l'avant et retombe sur le côté
        const vague = new T.Group(); vague.position.copy(sur(-.1, .8, 1.0).P); tete.add(vague);
        const b1 = boule(r * .62, cheveux, vague, 0, .02, -.06, { seg: 30, contour: true }); b1.scale.set(1.5, .62, 1.3); b1.rotation.set(-.12, 0, .12);
        const b2 = boule(r * .5, cheveux, vague, .04, .07, .1, { seg: 28, contour: true }); b2.scale.set(1.45, .62, 1.05); b2.rotation.set(-.32, 0, .2);
        const b3 = boule(r * .34, cheveux, vague, .13, .07, .24, { seg: 24, contour: true }); b3.scale.set(1.4, .7, 1); b3.rotation.set(-.5, 0, .5);
        pp.vague = vague;
      }
      // lunettes rondes jaunes (sauf si le produit, ce sont des lunettes)
      if (!p.acc.lunettes) {
        const mL = mat("#ffd60a", { rough: .35, trame: false }), pts = [];
        for (const y of yeux) {
          const c = mesh(new T.TorusGeometry(.086, .012, 10, 32), mL, y.o, 0, -.002, .046, { contour: true, ombre: false });
          pts.push(y.o.position.clone().add(v3(0, 0, .05).applyQuaternion(y.o.quaternion)));
          const s = y.s, a = sur(s * .78, .03, 1.0).P, bras = new T.Group(); tete.add(bras);
          const debut = y.o.position.clone().add(v3(s * .086, 0, .046).applyQuaternion(y.o.quaternion));
          const fin = sur(s * 1.45, .03, 1.02).P, long = debut.distanceTo(fin);
          const br = boite(.012, .012, long, mL, bras, 0, 0, 0, { ombre: false }); bras.position.copy(debut.clone().lerp(fin, .5)); bras.lookAt(tete.localToWorld(fin.clone()));
        }
        const pont = new T.CatmullRomCurve3([pts[0].clone().add(v3(.078, .01, 0)), v3(0, pts[0].y + .03, pts[0].z + .015), pts[1].clone().add(v3(-.078, .01, 0))]);
        mesh(new T.TubeGeometry(pont, 10, .011, 6), mL, tete, 0, 0, 0, { ombre: false });
      }
      const q = sur(-1.45, -.33, 1.0).P; pp.boucles = [etiquette(tete, q.x * 1.05, q.y, q.z, 1.35)];
    }
  }
  // expressions du duo : paupières, regard, sourcils et bouche
  const EXPR_SIG = {
    malin:   { paup: [.42, .42], incl: .12, sourc: [[.012, .16], [0, -.05]], bouche: "coin" },
    sourire: { paup: [.22, .22], incl: 0, sourc: [[.01, .05], [.01, -.05]], bouche: "grand" },
    joie:    { paup: [.5, .5], incl: -.1, sourc: [[.02, .1], [.02, -.1]], bouche: "grand" },
    wow:     { paup: [0, 0], incl: 0, sourc: [[.035, .02], [.035, -.02]], bouche: "rond" },
    choque:  { paup: [0, 0], incl: 0, sourc: [[.045, -.08], [.045, .08]], bouche: "rond", petit: true },
    clin:    { paup: [.3, 1], incl: .08, sourc: [[.018, .14], [-.006, -.1]], bouche: "coin" },
    parle:   { paup: [.25, .25], incl: 0, sourc: [[.012, .05], [.012, -.05]], bouche: "parle" },
    doute:   { paup: [.55, .5], incl: .2, sourc: [[-.004, .28], [.022, .1]], bouche: "plat" },
  };
  function expressionSig(pp, expr, t, o = {}) {
    const E = EXPR_SIG[expr] || EXPR_SIG.malin, V = pp.visage;
    const cligne = (t + (pp.p.sig === "elle" ? 1.3 : pp.p.carica ? (hash(pp.p.carica.nom || "") % 30) / 10 : 0)) % 3.4 < .1 && expr !== "clin";
    V.yeux.forEach((y, i) => {
      const k = cligne ? 1 : E.paup[i];
      y.e.visible = k < .85; y.ferme.visible = k >= .85;
      y.paup.rotation.set(lerp(-PI / 2 - .25, PI / 2 + .05, k), 0, -y.s * E.incl);
      const gx = o.regard ? o.regard[0] : 0, gy = o.regard ? o.regard[1] : 0;
      y.regard.rotation.set(-gy * .35, gx * .45, 0);
      const sp = E.petit ? .75 : 1; y.regard.scale.set(sp, sp, 1);
    });
    V.sourcils.forEach((sc, i) => { const [dy, rz] = E.sourc[i]; sc.g.position.copy(sc.base).add(v3(0, dy, 0)); sc.c.rotation.z = PI / 2 + rz * -sc.s + (sc.s < 0 ? PI : 0); });
    let bouche = E.bouche;
    if (bouche === "parle") bouche = Math.sin(t * 22) + Math.sin(t * 13.7) > .2 ? "rond" : "grand";
    V.coin.visible = bouche === "coin"; V.grand.visible = bouche === "grand"; V.rond.visible = bouche === "rond"; V.plat.visible = bouche === "plat";
    if (bouche === "rond") V.rond.scale.set(.03, E.petit ? .046 : .038, .016);
    if (pp.boucles) pp.boucles.forEach((e, i) => { e.rotation.z = .25 * Math.sin(t * 5.3 + i * 2); e.rotation.x = .15 * Math.sin(t * 4.1 + i); });
  }

  /* ------------------------------------------------------------ caricatures : grosse tête carrée, gros nez, style « figurine » */
  const TETE_CAR = { r: .27, p: 4.2, sc: [1, 1.1, .94], k: 1.45 };
  function texCheveux(col, graine) {               // cheveux peints : des mèches plus claires et plus foncées
    return repete(toile(256, 256, x => {
      const r = rng(graine); x.fillStyle = col; x.fillRect(0, 0, 256, 256);
      for (let i = 0; i < 150; i++) {
        const clair = r() < .5, x0 = r() * 256;
        x.strokeStyle = shade(col, clair ? .14 + r() * .14 : -.16 - r() * .14); x.globalAlpha = .3 + r() * .45; x.lineWidth = 1.5 + r() * 3.5;
        x.beginPath(); x.moveTo(x0, -10); x.bezierCurveTo(x0 + (r() - .5) * 34, 80, x0 + (r() - .5) * 34, 170, x0 + (r() - .5) * 24, 266); x.stroke();
      }
      x.globalAlpha = 1;
    }), 3, 1);
  }
  function arrondi(ch, x, y, w, h, r) { ch.moveTo(x + r, y); ch.lineTo(x + w - r, y); ch.quadraticCurveTo(x + w, y, x + w, y + r); ch.lineTo(x + w, y + h - r); ch.quadraticCurveTo(x + w, y + h, x + w - r, y + h); ch.lineTo(x + r, y + h); ch.quadraticCurveTo(x, y + h, x, y + h - r); ch.lineTo(x, y + r); ch.quadraticCurveTo(x, y, x + r, y); }
  function teteCarica(pp, p, tete, peau) {
    const { r, p: ex, sc, k } = TETE_CAR, c = p.carica, f = p.genre === "f";
    tete.scale.setScalar(k);
    // point de la face à (x, y) vu de devant (la face est presque plate)
    const fa = (x, y, kk = 1) => { const q = surSuper(v3(x, y, r * sc[2]).normalize(), r, ex, sc); return { P: q.P.multiplyScalar(kk), n: q.n, q: new T.Quaternion().setFromUnitVectors(v3(0, 0, 1), q.n) }; };
    const pose = (o, s) => { o.position.copy(s.P); o.quaternion.copy(s.q); tete.add(o); return o; };
    const encre = ST.encre || "#1c1416", mTrait = mat(encre), mPli = mat(shade(p.peau, -.3));
    const mCh = mat("#ffffff", { map: texCheveux(p.cheveux, hash(c.nom || "x")), side: T.DoubleSide }), mChU = mat(p.cheveux);
    mesh(coque(r, ex, sc, () => PI, { ws: 64, hs: 40 }), peau, tete, 0, 0, 0, { contour: true });
    const ey = c.yeuxY ?? .02, ecart = c.ecart ?? .09, eo = c.oeil ?? 1;
    // yeux : petit iris sombre et brillant, paupière lourde (l'air « malin » des caricatures)
    const yeux = [], blanc = mat("#fbf8f2"), iris = mat(c.iris || "#2a1a14"), reflet = new T.MeshBasicMaterial({ color: "#ffffff" }), mPaup = mat(shade(p.peau, -.04));
    for (const s of [-1, 1]) {
      const o = pose(new T.Group(), fa(s * ecart, ey, .985));
      const e = new T.Group(); e.scale.set(.046 * eo, .05 * eo, .03); o.add(e);
      mesh(new T.SphereGeometry(1, 24, 16), blanc, e, 0, 0, 0, { ombre: false });
      const regard = new T.Group(); e.add(regard);
      mesh(new T.SphereGeometry(.64, 18, 12), iris, regard, 0, 0, .76, { ombre: false }).scale.z = .45;
      mesh(new T.SphereGeometry(.19, 10, 8), reflet, regard, -.2, .24, 1.04, { ombre: false });
      const paup = new T.Group(); e.add(paup);
      const pm = mesh(new T.SphereGeometry(1.1, 24, 12, 0, 2 * PI, 0, PI / 2), mPaup, paup, 0, 0, 0, { ombre: false }); pm.material.side = T.DoubleSide;
      const tr = mesh(new T.TorusGeometry(1.1, .13, 6, 24, PI), mTrait, paup, 0, 0, 0, { ombre: false }); tr.rotation.x = PI / 2; tr.rotation.z = PI;
      if (f) for (const kk of [0, 1]) { const cc = capsule(.07, .38, mTrait, paup, { contour: false, ombre: false }); cc.position.set(s * (.85 + kk * .15), 0, .55 - kk * .3); cc.rotation.set(0, 0, s * (2.2 + kk * .35)); }
      if (c.age) { const pc = mesh(new T.TorusGeometry(1.05, .07, 5, 20, PI * .62), mPli, e, 0, -.18, .35, { ombre: false }); pc.rotation.z = PI * 1.19; }
      const ferme = new T.Group(); o.add(ferme); ferme.visible = false;
      mesh(new T.TorusGeometry(.042, .0075, 8, 24, PI * .8), mTrait, ferme, 0, .008, .012, { ombre: false }).rotation.z = PI * 1.1;
      yeux.push({ o, e, regard, paup, ferme, s });
    }
    // gros sourcils
    const sourcils = [], mS = mat(c.sourcils || shade(p.cheveux, -.3));
    for (const s of [-1, 1]) {
      const g2 = pose(new T.Group(), fa(s * (ecart + .006), ey + .072, 1.004));
      const cc = capsule(.02 * (c.sourcilsK || 1), .085, mS, g2, { contour: true, ombre: false }); cc.geometry.translate(0, .0425, 0); cc.rotation.z = PI / 2;
      sourcils.push({ g: g2, c: cc, s, base: g2.position.clone() });
    }
    // nez de caricature : arête + gros bout + ailes
    const mNez = mat(shade(p.peau, -.035)), nz = c.nez ?? 1;
    const arete = pose(new T.Group(), fa(0, ey - .005, 1.0));
    const ar = capsule(.02 * nz, .06 * nz, mNez, arete, { contour: true }); ar.rotation.x = -.42;
    const bout = pose(new T.Group(), fa(0, ey - .085 * nz, 1.0));
    boule(.043 * nz, mNez, bout, 0, 0, .03 * nz, { seg: 20, contour: true }).scale.set(1, .86, .9);
    for (const s of [-1, 1]) boule(.024 * nz, mNez, bout, s * .036 * nz, -.012 * nz, .008, { seg: 14, contour: true });
    // plis (de la joue à la bouche), rides du front, cernes : c'est ce qui donne le côté « caricature »
    const A = PI * .42;
    for (const s of [-1, 1]) { const g3 = pose(new T.Group(), fa(s * .085, ey - .15, 1.004)); const pl = mesh(new T.TorusGeometry(.06, .0036, 5, 16, A), mPli, g3, -s * .06, 0, 0, { ombre: false }); pl.rotation.z = s > 0 ? -A / 2 : PI - A / 2; }
    if ((c.age || 0) > 1) for (let i = 0; i < 2; i++) { const g4 = pose(new T.Group(), fa(0, ey + .13 + i * .03, 1.004)); mesh(new T.TorusGeometry(.3, .0034, 5, 24, .34), mPli, g4, 0, -.3, 0, { ombre: false }).rotation.z = PI / 2 - .17; }
    if (c.joues) for (const s of [-1, 1]) { const j = mesh(new T.SphereGeometry(.05, 12, 8), new T.MeshBasicMaterial({ color: c.joues, transparent: true, opacity: .32 }), tete, 0, 0, 0, { ombre: false }); pose(j, fa(s * .14, ey - .09, 1.002)); j.scale.set(1, .6, .2); }
    // oreilles en « C »
    for (const s of [-1, 1]) {
      const q = surSuper(v3(s, -.06, -.1).normalize(), r, ex, sc);
      const or = boule(.078, peau, tete, q.P.x * .97, q.P.y, q.P.z, { seg: 18, contour: true }); or.scale.set(.34, 1, .7); or.rotation.y = s * -.3;
      const cc = mesh(new T.TorusGeometry(.04, .0075, 5, 16, PI * 1.15), mPli, tete, q.P.x * .97 + s * .029, q.P.y + .004, q.P.z + .008, { ombre: false }); cc.rotation.set(0, s * (PI / 2 - .3), s > 0 ? PI * .3 : PI * -.45);
      if (c.boucles) { pp.boucles = pp.boucles || []; const g5 = new T.Group(); g5.position.set(q.P.x * 1.02, q.P.y - .07, q.P.z + .01); tete.add(g5); boule(.019, mat(c.boucles, { rough: .2 }), g5, 0, -.012, 0, { seg: 12, contour: true }); pp.boucles.push(g5); }
    }
    // bouche : sourire en coin, grand sourire, « O », trait
    const b = pose(new T.Group(), fa(0, ey - .195, 1.0)), mLevre = mat(c.levres || shade(p.peau, -.55)), ep = c.levres ? .012 : .0085;
    const coin = new T.Group(); b.add(coin);
    mesh(new T.TorusGeometry(.05, ep, 8, 24, PI * .62), mLevre, coin, .012, .024, 0, { ombre: false }).rotation.z = PI * 1.22;
    const grand = new T.Group(); b.add(grand);
    mesh(new T.SphereGeometry(1, 24, 12, 0, 2 * PI, PI / 2, PI / 2), mat("#3a1420"), grand, 0, 0, 0, { ombre: false }).scale.set(.072, .052, .022);
    mesh(new T.SphereGeometry(1, 16, 8), mat("#ffffff"), grand, 0, -.008, .006, { ombre: false }).scale.set(.058, .012, .02);
    mesh(new T.SphereGeometry(1, 16, 8), mat("#e8607a"), grand, 0, -.035, .008, { ombre: false }).scale.set(.034, .012, .012);
    if (c.levres) { const lv = mesh(new T.TorusGeometry(.07, .008, 6, 24, PI), mLevre, grand, 0, .002, .004, { ombre: false }); lv.rotation.z = PI; lv.scale.y = .74; }
    const rond = mesh(new T.SphereGeometry(1, 18, 12), mat("#3a1420"), b, 0, -.01, 0, { ombre: false }); rond.scale.set(.03, .038, .016);
    const plat = capsule(.0075, .055, mLevre, b, { contour: false, ombre: false }); plat.rotation.z = PI / 2; plat.position.set(.027, 0, .004);
    pp.visage = { sig: true, yeux, sourcils, coin, grand, rond, plat, bouche: b };
    if (c.moustache) for (const s of [-1, 1]) { const m2 = boule(.052, mCh, b, s * .04, .05, .016, { seg: 18, contour: true }); m2.scale.set(1.4, .6, .6); m2.rotation.z = s * -.38; }
    // cheveux
    const cache = p.acc.bonnet || p.acc.casquette || p.acc.bob, H = r * sc[1];
    const nappe = (bord, o = {}) => mesh(coque(r, ex, sc, bord, { ws: 96, hs: 30, th0: cache ? (ph => Math.min(bord(ph) - .05, .42 * PI)) : 0, ...o }), mCh, tete, 0, 0, 0, { contour: true });
    // un volume dont les mèches vont de l'avant vers l'arrière (pôles de la sphère sur z)
    const volume = (rad, x, y, z, lx, ly, lz, tilt = 0) => { const v = boule(rad, mChU, tete, x, y, z, { seg: 32, contour: true }); v.scale.set(lx, lz, ly); v.rotation.x = PI / 2 + tilt; return v; };
    if (c.coiffure === "arriere") {            // poivre et sel, plaqué en arrière avec du volume devant
      nappe(ph => { const a = Math.abs(ph); return lerp(.25 * PI, lerp(.46 * PI, .64 * PI, lisse(1.9, 2.7, a)), lisse(.55, 1.35, a)); }, { evase: th => 1.05 + .05 * (1 - lisse(0, .3 * PI, th)) });
      if (!cache) { volume(r * .8, 0, H * .86, -.03, 1.1, .5, 1.3, -.08); volume(r * .46, .02, H * .9, r * .5, 1.55, .72, .95, -.45); }
    } else if (c.coiffure === "brushing") {    // brushing gonflé, frange sur le côté
      const bord = ph => { const a = Math.abs(ph); return lerp(.3 * PI + .07 * PI * lisse(-.7, .6, ph), lerp(.6 * PI, .67 * PI, lisse(1.8, 2.6, a)), lisse(.5, 1.0, a)); };
      nappe(bord, { evase: (th, ph) => 1.1 + .32 * lisse(.3 * PI, .64 * PI, th) * lisse(.45, 1.1, Math.abs(ph)) + .1 * (1 - lisse(0, .32 * PI, th)) });
      if (!cache) {
        volume(r * .98, 0, H * .9, -.05, 1.32, .7, 1.3, -.05);
        volume(r * .55, -.09, H * .8, r * .6, 1.75, .7, .85, -.35);
        for (const s of [-1, 1]) volume(r * .5, s * r * 1.12, -H * .1, -r * .1, .7, 1.1, 1.3, 0);   // les côtés qui gonflent
      }
    } else if (c.coiffure === "couronne") {    // chauve sur le dessus, couronne autour
      nappe(ph => .57 * PI + .02 * PI * Math.sin(ph * 11), { ph0: .95, ph1: 2 * PI - .95, th0: ph => lerp(.4 * PI, .44 * PI, lisse(2.2, PI, Math.abs(ph - PI) < PI ? PI - Math.abs(ph - PI) : 0)), evase: (th) => 1.04 + .05 * lisse(.42 * PI, .55 * PI, th) });
      const l = mesh(new T.SphereGeometry(.06, 12, 8), new T.MeshBasicMaterial({ color: "#ffffff", transparent: true, opacity: .32 }), tete, 0, 0, 0, { ombre: false }); pose(l, fa(-.07, H * .92, 1.0)); l.scale.set(1.3, .5, .2); l.position.y = H * .97;
    } else if (c.coiffure === "chignon") {     // cheveux blancs ondulés et chignon
      nappe(ph => { const a = Math.abs(ph); return lerp(.29 * PI, lerp(.5 * PI, .6 * PI, lisse(1.8, 2.6, a)), lisse(.5, 1.1, a)); }, { evase: (th, ph) => 1.08 + .025 * Math.sin(ph * 9) * Math.sin(th * 8) + .05 * (1 - lisse(0, .3 * PI, th)) });
      if (!cache) { const cg = boule(r * .44, mChU, tete, 0, H * 1.0, -r * .42, { seg: 28, contour: true }); cg.scale.set(1.05, .85, 1); volume(r * .7, 0, H * .84, .02, 1.15, .42, 1.15, -.1); }
    }
    // lunettes (rectangulaires épaisses ou rondes fines)
    if (c.lunettes && !p.acc.lunettes) {
      const L = c.lunettes, mL = mat(L.col || "#15121a", { rough: .3 }), rond = L.forme === "rondes", w = rond ? .13 : .148, h = rond ? .13 : .1, epai = rond ? .009 : .017;
      const pts = [];
      for (const y of yeux) {
        const sh = new T.Shape(), tr = new T.Path();
        if (rond) { sh.absarc(0, 0, w / 2, 0, 2 * PI, false); tr.absarc(0, 0, w / 2 - epai, 0, 2 * PI, true); }
        else { arrondi(sh, -w / 2, -h / 2, w, h, .018); arrondi(tr, -w / 2 + epai, -h / 2 + epai, w - 2 * epai, h - 2 * epai, .008); }
        sh.holes.push(tr);
        const geo = new T.ExtrudeGeometry(sh, { depth: .014, bevelEnabled: false, curveSegments: 10 }); geo.translate(0, 0, -.007);
        mesh(geo, mL, y.o, y.s * .004, -.004, .05, { contour: true, ombre: false });
        pts.push(y.o.position.clone().add(v3(-y.s * w / 2, .01, .05).applyQuaternion(y.o.quaternion)));
        const debut = y.o.position.clone().add(v3(y.s * w / 2, .01, .045).applyQuaternion(y.o.quaternion));
        const q = surSuper(v3(y.s, .04, -.05).normalize(), r, ex, sc).P.multiplyScalar(1.02), long = debut.distanceTo(q), bras = new T.Group(); tete.add(bras);
        boite(.012, .014, long, mL, bras, 0, 0, 0, { ombre: false }); bras.position.copy(debut.clone().lerp(q, .5)); bras.lookAt(tete.localToWorld(q.clone()));
      }
      mesh(new T.TubeGeometry(new T.CatmullRomCurve3([pts[0], pts[0].clone().lerp(pts[1], .5).add(v3(0, .012, .01)), pts[1]]), 8, .008, 6), mL, tete, 0, 0, 0, { ombre: false });
    }
  }

  /* ------------------------------------------------------------ poses */
  function poseBras(b, nom, t, o = {}) {
    const s = b.s; let ex = 0, ez = .12, cx = -.18, cz = 0;
    if (nom === "repos") { ez = .12 + .02 * Math.sin(t * 2.4 + s); cx = -.2; }
    else if (nom === "hanche") { ex = .1; ez = .75; cx = -.2; cz = -1.75; }
    else if (nom === "hourra") { ex = -.2; ez = 2.55 + .1 * Math.sin(t * 16 + s); cz = .35 + .12 * Math.sin(t * 16 + s); cx = 0; }
    else if (nom === "salut") { ex = -.2; ez = 2.35; cx = 0; cz = .25 + .45 * Math.sin(t * 13); }
    else if (nom === "tenir") { ex = -.42; ez = .2; cx = -1.5; }
    else if (nom === "applaudit") { const k = Math.pow(Math.abs(Math.sin(t * PI * 2.6)), .6); ex = -1.15; ez = -.12 - .26 * k; cx = -1.05; }
    else if (nom === "surpris") { ex = -.95 + .06 * Math.sin(t * 9); ez = .55; cx = -1.75; }
    else if (nom === "pointe") { ex = -1.45; ez = .35 + (o.cote || 0); cx = -.06; }
    else if (nom === "croise") { ex = -.6; ez = -.42; cx = -1.85; }
    else if (nom === "ouverts") { ex = -.45; ez = 1.05 + .05 * Math.sin(t * 3 + s); cx = -.35; }
    else if (nom === "poing") { ex = -.25; ez = .3; cx = -2.25 + .25 * Math.sin(t * 14); }
    else if (nom === "lancer") {
      const q = o.lancer || 0;
      if (q < .5) { const u = eOut(q / .5); ex = lerp(0, 2.75, u); ez = lerp(.12, .3, u); cx = lerp(-.18, -1.45, u); }
      else { const u = eInOut(clamp((q - .5) / .3)); ex = lerp(2.75, -1.25, u); ez = lerp(.3, .15, u); cx = lerp(-1.45, -.12, u); }
    }
    if (o.mix != null) { const u = eInOut(o.mix); ex = lerp(0, ex, u); ez = lerp(.12, ez, u); cx = lerp(-.2, cx, u); cz = lerp(0, cz, u); }
    b.epaule.rotation.set(ex, 0, s * ez); b.coude.rotation.set(cx, 0, s * cz);
  }
  function expression(pp, expr, t, o) {
    if (pp.visage.sig) return expressionSig(pp, expr, t, o);
    const V = pp.visage, wow = expr === "wow";
    V.sourire.visible = !wow; V.ouverte.visible = wow;
    V.yeux.forEach((o, i) => { o.scale.set(1, expr === "clin" && i === 1 ? .12 : wow ? 1.18 : 1, 1); });
    const cligne = (t % 3.1) < .09 && expr !== "clin";
    if (cligne) V.yeux.forEach(o => o.scale.y = .1);
    V.sourcils.forEach((sc, i) => { const s = i ? 1 : -1; sc.position.y = pp.rT * Math.sin(wow ? .42 : .33); sc.rotation.z = PI / 2 + s * (wow ? .18 : .05); });
  }
  const V3 = 4 * (DIM.cuisse + DIM.tibia) * Math.sin(26 * D) / PERIODE;   // vitesse du sol = vitesse des pieds
  function poseMarche(pp, tw, t) {
    const phi = 2 * PI * tw / PERIODE + pp.p.phase;
    let ext = 0;
    pp.jambes.forEach((j, i) => {
      const psi = phi + i * PI, th = 26 * D * Math.sin(psi), k = (5 + 58 * Math.pow(Math.max(0, Math.cos(psi + PI / 4)), 1.5)) * D;
      j.cuisse.rotation.set(-th, 0, 0); j.genou.rotation.set(k, 0, 0); j.cheville.rotation.set(th - k, 0, 0);
      ext = Math.max(ext, DIM.cuisse * Math.cos(th) + DIM.tibia * Math.cos(th - k));
    });
    pp.corps.position.y = ext + DIM.cheville;
    pp.bras.forEach((b, i) => {
      const psi = phi + (i ? 0 : PI), a = 22 * D * Math.sin(psi), f = (16 + 28 * Math.max(0, Math.sin(psi))) * D;
      b.epaule.rotation.set(-a, 0, b.s * .1); b.coude.rotation.set(-f, 0, 0);
    });
    pp.torse.rotation.set(.05, .07 * Math.sin(phi), 0);
    pp.tete.rotation.set(-.03, -.07 * Math.sin(phi), 0);
    if (pp.jupe) pp.jupe.rotation.x = .06 * Math.sin(2 * phi);
    if (pp.queue) pp.queue.rotation.x = .25 + .15 * Math.sin(2 * phi);
  }
  function poseFace(pp, t, o = {}) {
    const fl = o.plie || 0;
    pp.jambes.forEach(j => { j.cuisse.rotation.set(-fl, 0, j.s * .045); j.genou.rotation.set(fl * 2, 0, 0); j.cheville.rotation.set(-fl, 0, -j.s * .045); });
    pp.corps.position.y = (DIM.cuisse + DIM.tibia) * Math.cos(.045) - (DIM.cuisse + DIM.tibia) * (1 - Math.cos(fl)) * .9 + DIM.cheville + .003;
    pp.bras.forEach(b => poseBras(b, b.s === 1 ? o.bras || "repos" : o.bras2 || "repos", t, b.s === 1 ? o : {}));
    pp.torse.rotation.set(0, 0, .02 * Math.sin(t * 2));
    pp.tete.rotation.set(o.teteX || 0, o.teteY || 0, o.teteZ ?? .04 * Math.sin(t * 2.3));
    if (pp.jupe) pp.jupe.rotation.x = 0;
    if (pp.queue) pp.queue.rotation.x = .25 + .1 * Math.sin(t * 5);
  }

  /* ============================================================ caméra, rendu */
  function vue(cible, haut, ecranY, dir, fov = 32, sx = 0, sy = 0) {
    CAM.fov = fov; CAM.near = .05; CAM.far = 1400;
    const d = haut / (2 * Math.tan(fov * D / 2));
    CAM.position.copy(cible).add(dir.clone().normalize().multiplyScalar(d));
    CAM.lookAt(cible);
    CAM.setViewOffset(W, H, -sx, H / 2 - ecranY - sy, W, H);
    CAM.updateProjectionMatrix(); CAM.updateMatrixWorld();
  }
  function rendre(t) {
    for (const f of anim) f(t);
    const c = FOCUS3 || perso.racine.position;
    soleil.target.position.set(c.x, cfg.y0, c.z); soleil.position.copy(soleil.target.position).add(cfg.soleil[2]);
    if (cfg.lumPerso) cfg.lumPerso.position.set(c.x + cfg.perso[2].x, cfg.perso[2].y, cfg.perso[2].z);
    if (cfg.lumFace) cfg.lumFace.position.copy(CAM.position).add(v3(-.5, .6, 0));
    cfg.lumContre.target.position.set(c.x, cfg.y0 + 1, 0); cfg.lumContre.position.copy(cfg.lumContre.target.position).add(cfg.contreDir);
    ciel.position.copy(CAM.position);
    R.render(S, CAM);
    g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.drawImage(R.domElement, 0, 0, W, H);
    if (!VIGNETTE) { VIGNETTE = document.createElement("canvas"); VIGNETTE.width = W; VIGNETTE.height = H; const x = VIGNETTE.getContext("2d"), gr = x.createRadialGradient(W / 2, H * .55, H * .3, W / 2, H * .55, H * .78); gr.addColorStop(0, "rgba(0,0,0,0)"); gr.addColorStop(1, "rgba(0,0,0,.32)"); x.fillStyle = gr; x.fillRect(0, 0, W, H); }
    g.drawImage(VIGNETTE, 0, 0); g.restore();
  }
  function ecran(pos) { const q = pos.clone().project(CAM); return { x: (q.x + 1) / 2 * W, y: (1 - q.y) / 2 * H }; }
  function carteEcran(px, py, s, prof, rotY = 0, rotZ = 0) {
    const v = new T.Vector3(px / W * 2 - 1, 1 - py / H * 2, .5).unproject(CAM).applyMatrix4(CAM.matrixWorldInverse);
    v.multiplyScalar(prof / -v.z);
    const k = 2 * prof * Math.tan(CAM.fov * D / 2) / H;
    carte3d.position.copy(v).applyMatrix4(CAM.matrixWorld);
    carte3d.quaternion.copy(CAM.quaternion).multiply(new T.Quaternion().setFromEuler(new T.Euler(0, rotY, rotZ)));
    carte3d.scale.set(CW * k * s, CH * k * s, 1); carte3d.visible = true;
  }
  function carteMonde(pos, hauteur, rotY = 0, rotZ = 0) {
    carte3d.position.copy(pos); carte3d.rotation.set(0, rotY, rotZ); carte3d.scale.set(hauteur * CW / CH, hauteur, 1); carte3d.visible = true;
  }
  function mainMonde(i = 0) { const b = perso.bras[i]; perso.racine.updateMatrixWorld(true); return b.main.localToWorld(v3(0, -.06, .02)); }

  /* ============================================================ montage */
  const X0 = -2.6;
  const xMarche = t => X0 + V3 * (tMarche(t) - TL.marche[0]);
  const XF = () => xMarche(DUREE);
  function place(x, rotY, saut = 0) { perso.racine.position.set(x, cfg.y0 + saut, 0); perso.racine.rotation.set(0, rotY, 0); }
  const pieds = () => ["chaussures", "bas", "ensemble", "robe"].includes(P.a.type);

  function accroche(lt, sx, sy) {
    const x = XF() + 4.2, z = eOut(prog(lt, 0, .45));
    place(x, -.12, .06 * Math.abs(Math.sin(lt * 7)) * (1 - prog(lt, .9, 1.4)));
    poseFace(perso, lt, { bras: "hourra", bras2: "hourra", expr: "wow", teteX: -.08 });
    expression(perso, "wow", lt);
    const dir = v3(Math.sin(lerp(.5, .18, z)), .14, 1);
    if (pieds()) vue(v3(x, cfg.y0 + .9, 0), lerp(2.5, 3.2, z), 1270, dir, 34, sx, sy);
    else vue(v3(x, cfg.y0 + 1.33, 0), lerp(1.12, 1.5, z), 1380, dir, 30, sx, sy);
    carte3d.visible = false; voile.material.uniforms.a.value = 0;
    rendre(lt);
  }
  function cadreMarche(t) {
    const x = perso.racine.position.x, y0 = cfg.y0;
    if (t < GROS_PLAN[0]) { const u = prog(t, TL.marche[0], GROS_PLAN[0]); return [v3(x + .25, y0 + .9, 0), lerp(3.0, 2.7, u), 1190, v3(lerp(.62, .42, u), .1, 1), 34]; }
    if (t < GROS_PLAN[1]) {
      const u = prog(t, GROS_PLAN[0], GROS_PLAN[1]), a = P.a, acc = a.acc || [];
      // haut, veste, robe, ensemble : le visage reste sous les rubans du nom (sinon ils lui barrent les yeux)
      let c = [.05, 1.2, 1.3, .52], dir = v3(.62, .04, 1);
      if (a.type === "chaussures") { c = [.22, .13, .78, .46]; dir = v3(1, .26, .42); }
      else if (a.type === "bas") c = [.05, .52, 1.3, .55];
      else if (a.type === "veste") c = [.05, 1.2, 1.35, .55];
      else if (a.type === "robe" || a.type === "ensemble") c = [.05, 1.0, 1.9, .55];
      else if (a.type === "accessoire") {
        if (acc.includes("sacados")) { c = [-.15, 1.05, 1.15, .55]; dir = v3(-.9, .15, 1); }
        else if (acc.includes("sac")) c = [0, .88, 1.1, .55];
        else if (acc.includes("gants")) c = [.1, .82, 1.05, .55];
        else if (acc.includes("echarpe") && !acc.includes("bonnet")) c = [.05, 1.32, .92, .55];
        else if (acc.includes("echarpe")) c = [.05, 1.47, 1.05, .5];
        else c = [.05, 1.62, .82, .5];
        if (TOON && c[1] > 1.3) c[1] += .08;
      }
      return [v3(x + c[0], y0 + c[1], 0), c[2] * lerp(1.12, 1, eOut(u)), H * c[3] + 120, dir, 30];
    }
    const u = eInOut(prog(t, GROS_PLAN[1], TL.action[0] + .2));
    return [v3(x + lerp(.35, .05, u), y0 + .95, 0), 2.6, 1180, v3(lerp(.55, .12, u), .1, 1), 34];
  }
  function marche(lt, t) {
    const x = xMarche(t);
    if (t < PIVOT) {
      place(x, PI / 2);
      poseMarche(perso, tMarche(t), t);
      const regard = eInOut(prog(t, 2.45, 2.75)) * (1 - eInOut(prog(t, 3.2, 3.5)));
      perso.tete.rotation.y += -.75 * regard;
      expression(perso, regard > .5 ? "clin" : "sourire", t);
      if (t > ARRET[0]) { const u = prog(t, ARRET[0], PIVOT); perso.jambes.forEach(j => { j.cuisse.rotation.x *= 1 - u; j.genou.rotation.x *= 1 - u; j.cheville.rotation.x *= 1 - u; }); perso.bras.forEach(b => { b.epaule.rotation.x *= 1 - u; b.coude.rotation.x = lerp(b.coude.rotation.x, -.2, u); }); perso.corps.position.y = lerp(perso.corps.position.y, (DIM.cuisse + DIM.tibia) + DIM.cheville, u); }
    } else {
      const u = prog(t, PIVOT, PIVOT + .3), saut = .09 * Math.sin(PI * prog(t, PIVOT + .02, PIVOT + .28));
      place(x, PI / 2 * (1 - eBack(u)), saut);
      poseFace(perso, t, { bras: "repos", bras2: "repos", plie: .12 * Math.sin(PI * prog(t, PIVOT + .25, PIVOT + .3)) });
      expression(perso, "clin", t);
    }
    const [c, h, ey, dir, fov] = cadreMarche(t);
    vue(c, h, ey, dir, fov);
    carte3d.visible = false; voile.material.uniforms.a.value = 0;
    rendre(t);
  }
  function action(lt, t) {
    const lancer = P.variante === "lancer", x = XF();
    place(x, 0);
    const [c0, h0, ey0, dir0, fov0] = cadreMarche(TL.action[0] + .2);
    let fond = 0;
    if (lancer) {
      const [sx, sy] = secousse(lt, .92, 28);
      poseFace(perso, t, { bras: "lancer", lancer: prog(lt, .05, .55), bras2: "hanche", plie: .1 * Math.sin(PI * prog(lt, .25, .6)) });
      expression(perso, lt < .45 ? "sourire" : "wow", t);
      vue(c0, lerp(h0, 2.45, eOut(prog(lt, 0, .6))), ey0, dir0, fov0, sx, sy);
      fond = .6 * eOut(prog(lt, .45, .95));
      const tr = .55, ti = .92;
      if (lt < tr) { const a = eBack(prog(lt, .02, .2)); if (a > 0) { const m = mainMonde(0); carteMonde(m.add(v3(0, .17 * a, .03)), .34 * a, 0, -.15); } else carte3d.visible = false; }
      else {
        const m0 = mainMonde(0).add(v3(0, .17, .03)), e0 = ecran(m0), d0 = m0.clone().applyMatrix4(CAM.matrixWorldInverse).z * -1;
        const k0 = 2 * d0 * Math.tan(CAM.fov * D / 2) / H, s0 = .34 / k0 / CH;
        const u = prog(lt, tr, ti), s = u < 1 ? lerp(s0, 1.18, u * u) : lerp(1.18, 1, eOut(prog(lt, ti, ti + .25)));
        carteEcran(lerp(e0.x, CARTE.x, eOut(u)), lerp(e0.y, CARTE.y, eOut(u)), s, lerp(d0, 1.2, eOut(u)), (1 - eOut(u)) * 3 * PI, (1 - eOut(u)) * -.5);
      }
      voile.material.uniforms.a.value = fond;
      rendre(t);
      if (lt >= ti) flash(.7 * (1 - prog(lt, ti, ti + .2)));
    } else {
      poseFace(perso, t, { bras: "tenir", mix: prog(lt, 0, .3), bras2: "hanche", expr: "sourire" });
      expression(perso, "sourire", t);
      const a = eBack(prog(lt, .1, .3)), hc = .42;
      poseFace(perso, t, { bras: "tenir", mix: 1, bras2: "hanche" });
      const mFin = mainMonde(0), cFin = mFin.clone().add(v3(0, hc * .5 * .82, .02));
      poseFace(perso, t, { bras: "tenir", mix: prog(lt, 0, .3), bras2: "hanche" });
      const m = mainMonde(0);
      if (a > 0) carteMonde(m.add(v3(0, hc * .5 * .82 * a, .02)), hc * a, 0, lerp(-.1, 0, prog(lt, .4, 1.2))); else carte3d.visible = false;
      const u = eInOut(prog(lt, .35, 1.25)), fovF = 30, dF = hc * H / (2 * Math.tan(fovF * D / 2) * CH);
      const pos0 = c0.clone().add(dir0.clone().normalize().multiplyScalar(h0 / (2 * Math.tan(fov0 * D / 2))));
      const posF = cFin.clone().add(v3(0, 0, dF)), cible = c0.clone().lerp(cFin, u);
      CAM.fov = lerp(fov0, fovF, u); CAM.position.copy(pos0.lerp(posF, u)); CAM.lookAt(cible);
      CAM.setViewOffset(W, H, 0, lerp(H / 2 - ey0, H / 2 - CARTE.y, u), W, H); CAM.updateProjectionMatrix(); CAM.updateMatrixWorld();
      fond = .6 * eOut(prog(lt, 1.0, 1.4));
      voile.material.uniforms.a.value = fond;
      rendre(t);
      if (lt > .1 && lt < .7 && carte3d.visible) { const e = ecran(carte3d.position); etincelles(e.x, e.y, 300 * a, lt - .1); }
    }
  }
  function fin(lt, t) {
    const x = XF();
    place(x, -.1, .05 * Math.abs(Math.sin(lt * 6)));
    poseFace(perso, t, { bras: "salut", bras2: "repos" });
    expression(perso, "sourire", t);
    const u = eOut(prog(lt, 0, 2));
    vue(v3(x, cfg.y0 + .9, 0), lerp(3.4, 3.1, u), 1270, v3(lerp(-.5, -.25, u), .16, 1), 36);
    carte3d.visible = false; voile.material.uniforms.a.value = 0;
    rendre(t);
    const gr = g.createLinearGradient(0, 0, 0, 900); gr.addColorStop(0, "rgba(10,8,25,.78)"); gr.addColorStop(.7, "rgba(10,8,25,.45)"); gr.addColorStop(1, "rgba(10,8,25,0)");
    g.fillStyle = gr; g.fillRect(0, 0, W, 900);
  }

  /* ============================================================ préparation */
  let ENV = null;
  function prepareRendu() {
    BLOC = !!ST.bloc; POP = !!ST.pop || BLOC; TOON = !!ST.toon || POP;   // bloc : caricatures, ombrage doux et gros contours
    if (!R) {
      const o = window.M3D_OPTS || {}, k = o.echelle || 1;
      const c = document.createElement("canvas"); c.width = Math.round(W * k); c.height = Math.round(H * k);
      R = new T.WebGLRenderer({ canvas: c, antialias: o.aa ?? true, preserveDrawingBuffer: true, powerPreference: "high-performance" });
      R.setPixelRatio(1); R.setSize(c.width, c.height, false);
      R.shadowMap.enabled = true; R.shadowMap.type = T.PCFShadowMap;
      R.outputColorSpace = T.SRGBColorSpace;
      UPOP.uCell.value = 13 * k;
    }
    R.toneMapping = TOON ? T.NoToneMapping : T.NeutralToneMapping;
    const pal = BLOC ? [118, 150, 196, 236, 255] : POP ? [150, 205, 255] : [120, 190, 255];
    GRAD = new T.DataTexture(new Uint8Array(pal.flatMap(v => [v, v, v, 255])), pal.length, 1, T.RGBAFormat);
    GRAD.minFilter = GRAD.magFilter = BLOC ? T.LinearFilter : T.NearestFilter; GRAD.needsUpdate = true;
    contourMat = new T.ShaderMaterial({
      uniforms: { e: { value: BLOC ? .0036 : POP ? .0026 : .0021 }, c: { value: new T.Color(ST.encre || "#17151c") } }, side: T.BackSide,
      vertexShader: "uniform float e; void main(){ vec4 p = modelViewMatrix * vec4(position, 1.); vec3 n = normalize(normalMatrix * normal); p.xyz += n * e * max(-p.z, .3); gl_Position = projectionMatrix * p; }",
      fragmentShader: "uniform vec3 c; void main(){ gl_FragColor = vec4(c, 1.); \n#include <colorspace_fragment>\n }",
    });
    if (!ENV) ENV = new T.PMREMGenerator(R).fromScene(new T.RoomEnvironment(), .04).texture;
  }
  function libere() {                            // vide la scène précédente (on en reconstruit une par produit)
    if (!S) return;
    S.traverse(o => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) [].concat(o.material).forEach(m => { if (m === contourMat) return; for (const k in m) if (m[k] && m[k].isTexture && m[k] !== GRAD) m[k].dispose(); m.dispose(); });
    });
    if (soleil && soleil.shadow && soleil.shadow.map) soleil.shadow.map.dispose();
  }
  function monte(nom, defs, graine, spots) {
    libere();
    S = new T.Scene(); anim = []; SPOTS = spots || null; FOCUS3 = null;
    CAM = new T.PerspectiveCamera(32, W / H, .05, 1400); S.add(CAM);
    S.environment = ENV;
    const r = rng(graine);
    cfg = { nom, y0: 0 };
    const monde = new T.Group(); S.add(monde);
    Object.assign(cfg, LISTE[nom](monde, r));
    S.environmentIntensity = cfg.env;
    if (cfg.brouillard) S.fog = new T.Fog(cfg.brouillard[0], cfg.brouillard[1], cfg.brouillard[2]);
    R.toneMappingExposure = cfg.expo || 1;
    // style pop : les personnages restent lisibles même la nuit (on garde l'ambiance par le ciel et les lumières)
    // et gardent leurs vraies couleurs (peau, cheveux) : on rapproche les lumières du blanc
    const blanchi = (c, k) => POP ? new T.Color(c).lerp(new T.Color("#fff6ee"), k) : c;
    hemi = new T.HemisphereLight(blanchi(cfg.hemi[0], .6), cfg.hemi[1], POP ? Math.max(cfg.hemi[2] * 1.15, 1.0) : cfg.hemi[2] * (TOON ? 1.2 : 1)); S.add(hemi);
    soleil = new T.DirectionalLight(blanchi(cfg.soleil[0], .55), POP ? Math.max(cfg.soleil[1], 2.0) : cfg.soleil[1] * (TOON ? 1.1 : 1)); soleil.castShadow = true;
    soleil.shadow.mapSize.setScalar((window.M3D_OPTS || {}).ombre || 2048); soleil.shadow.bias = -.0004; soleil.shadow.normalBias = .02; soleil.shadow.radius = 3;
    Object.assign(soleil.shadow.camera, { left: -3.5, right: 3.5, top: 3.5, bottom: -1.5, near: .5, far: 30 });
    S.add(soleil); S.add(soleil.target);
    UPOP.uLit.value.copy(soleil.color).multiplyScalar(soleil.intensity / PI);
    if (cfg.face) { cfg.lumFace = new T.DirectionalLight(cfg.face[0], cfg.face[1]); S.add(cfg.lumFace); cfg.lumFace.target.position.set(0, 1, 0); }
    if (cfg.perso) { cfg.lumPerso = new T.PointLight(cfg.perso[0], cfg.perso[1], 9, 1.6); S.add(cfg.lumPerso); }
    const contre = cfg.contre || ["#ffffff", cfg.nom === "nuit" || cfg.nom === "defile" ? 2.2 : 1.4, v3(2, 5, -6)];
    cfg.lumContre = new T.DirectionalLight(contre[0], contre[1] * (TOON ? .6 : 1)); cfg.contreDir = contre[2]; S.add(cfg.lumContre); S.add(cfg.lumContre.target);
    persos = defs.map(d => creePerso(d)); perso = persos[0];
    return nom;
  }
  // la carte produit (même dessin que la carte 2D, pour un raccord parfait)
  function faitCarte(img) {
    CW = CARTE.w + 2 * MARGE; CH = CARTE.h + 2 * MARGE;
    g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, W, H);
    carte(img, W / 2, H / 2, CARTE.w, CARTE.h, 0);
    const tc = document.createElement("canvas"); tc.width = CW; tc.height = CH;
    tc.getContext("2d").drawImage(cv, W / 2 - CW / 2, H / 2 - CH / 2, CW, CH, 0, 0, CW, CH);
    g.clearRect(0, 0, W, H); g.restore();
    const tex = new T.CanvasTexture(tc); tex.colorSpace = T.SRGBColorSpace; tex.anisotropy = 8;
    carte3d = new T.Mesh(new T.PlaneGeometry(1, 1), new T.MeshBasicMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false, toneMapped: false, side: T.DoubleSide, fog: false }));
    carte3d.renderOrder = 20; carte3d.frustumCulled = false; carte3d.visible = false; S.add(carte3d);
    voile = new T.Mesh(new T.PlaneGeometry(2, 2), new T.ShaderMaterial({ uniforms: { a: { value: 0 } }, transparent: true, depthTest: false, depthWrite: false,
      vertexShader: "void main(){ gl_Position = vec4(position.xy, 0., 1.); }", fragmentShader: "uniform float a; void main(){ gl_FragColor = vec4(.04, .04, .08, a); }" }));
    voile.renderOrder = 10; voile.frustumCulled = false; S.add(voile);
  }
  function init(nomDecor) {
    prepareRendu();
    const nom = DECORS.includes(nomDecor) ? nomDecor : DECORS[hash((P.d.titre || "") + (P.d.jour || "")) % DECORS.length];
    monte(nom, [P.persos[0]], hash((P.d.titre || "") + nom));
    faitCarte(P.img);
    return nom;
  }
  // boîte à outils pour d'autres montages (compil.js)
  const kit = {
    T, v3, prepareRendu, monte, faitCarte, creePerso, poseFace, poseMarche, poseBras, expression, vue, rendre, ecran, carteEcran, carteMonde,
    DIM, V3, cfg: () => cfg, persos: () => persos, cam: () => CAM, scene: () => S, carte3d: () => carte3d, voile: () => voile, CW: () => CW, CH: () => CH,
    focus: v => { FOCUS3 = v; }, mainMonde: (pp, i = 0) => { const b = pp.bras[i]; pp.racine.updateMatrixWorld(true); return b.main.localToWorld(v3(0, -.06, .02)); },
  };
  return { init, accroche, marche, action, fin, DECORS, decor: () => cfg && cfg.nom, kit };
})();

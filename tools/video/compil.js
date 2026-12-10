"use strict";
/* Vidéo « compil » (style signature) : les promos du jour dans une seule vidéo d'au moins une minute,
   présentées par le duo (elle : carré rose et chignon, étiquettes jaunes aux oreilles ; lui : vague bleue et lunettes jaunes).
   Accroche → pour chaque promo, de la n°5 à la n°1 (la plus grosse remise à la fin) : le rideau de la cabine d'essayage
   s'ouvre, l'un défile avec le produit, l'autre réagit, gros plan, « c'est combien ? », il lance la vraie photo, le prix
   et l'économie, puis « à moi ! » et le rideau se referme. Barre de progression et compteur d'économies jusqu'à la fin.
   Utilise les globales d'anim.html (g, P, ST, prix, ruban, texte…) et la boîte à outils 3D de monde3d.js (M3D.kit). */
const COMPIL = (() => {
  const K = M3D.kit, v3 = K.v3, PI = Math.PI;
  const ACC = 4.4, FIN = 5.0, SEG0 = 14.1, XP = 1.15, XD = .8;   // XD : écart du duo dans l'accroche et la fin
  // temps forts d'une promo (en secondes, pour une promo de 10,6 s)
  // chaque bulle reste au moins 1,6 s à l'écran (le temps de la lire)
  const B0 = { reac: 2.0, gp: 4.0, quest: 5.0, act: 8.4, prix: 9.35, lien: 11.95 };
  let SEG = SEG0, B = B0, N = 0, PS = [], DUREE_C = 0, CUES_C = [], scene = null, R = null, INFO = null;
  // marionnettes : des personnalités fournies en images (MARIO, marionnette.js) à la place du duo 3D
  let MARIO_ON = false, CAST = null;
  const XM = 1.3, HW = 1.8;                         // écart et hauteur (m) des marionnettes dans le décor

  /* ------------------------------------------------------------ le duo */
  const DUO = {
    elle: { genre: "f", sig: "elle", peau: "#93583a", cheveux: "#ff3f8e", taille: .97, phase: 0, voix: 1.55,
            haut: { sous: "tee", col: "#f6f1e7", manches: "courtes", motif: "" }, bas: { sous: "jean", col: "#8fb4dc" },
            chaussures: { sous: "sneaker", col: "#f7f5f0", semelle: "#ffffff", detail: "#ff3f8e" } },
    lui:  { genre: "h", sig: "lui", peau: "#f2c4a2", cheveux: "#3f5cff", taille: 1.02, phase: 1.7, voix: 1,
            haut: { sous: "sweat", col: "#ffd60a", manches: "longues", motif: "" }, bas: { sous: "cargo", col: "#2b2d3a" },
            chaussures: { sous: "sneaker", col: "#f7f5f0", semelle: "#ffffff", detail: "#3f5cff" } },
  };
  const autre = q => (q === "elle" ? "lui" : "elle");
  const voix = q => MARIO_ON ? (CAST[q] ? CAST[q].voix : 1) : DUO[q].voix;
  function tenue(qui) {
    const b = DUO[qui];
    return { ...b, coiffure: "", veste: null, robe: null, acc: {}, haut: { ...b.haut }, bas: { ...b.bas }, chaussures: { ...b.chaussures } };
  }
  function habille(qui, S0) {                       // la tenue signature, avec le produit à la place de la pièce correspondante
    const p = tenue(qui), a = S0.a, col = vif(S0.col, .16), second = S0.second, prod = { col, second, motif: a.motif };
    if (a.type === "haut" || a.type === "ensemble")
      p.haut = { sous: a.type === "ensemble" ? "sweat" : a.sous, col, second, manches: a.type === "ensemble" ? "longues" : a.manches, motif: a.motif };
    if (a.type === "bas" || a.type === "ensemble") p.bas = { sous: a.type === "ensemble" ? "jogging" : a.sous, col };
    if (a.type === "veste") p.veste = { sous: a.sous, col, second, sansManches: a.sansManches };
    if (a.type === "robe") p.robe = { col, motif: a.motif };
    if (a.type === "chaussures") p.chaussures = { sous: a.sous, col, semelle: a.sous === "mocc" ? "#c9a46b" : lum(col) > .6 ? "#e6e3dd" : "#f3f2ee",
                                                  detail: second && dist(second, col) > 60 ? second : shade(col, lum(col) > .35 ? -.22 : .28) };
    if (a.type === "accessoire") for (const k of a.acc) p.acc[k] = prod;
    // la pièce qu'on garde ne doit pas se confondre avec le produit
    if (a.type !== "haut" && a.type !== "ensemble" && a.type !== "robe" && dist(p.haut.col, col) < 95)
      p.haut = { ...p.haut, col: plusLoin(col, ["#f6f1e7", "#2b2d33", "#ffd60a", "#8fb4dc"]), motif: "" };
    if (a.type !== "bas" && a.type !== "ensemble" && dist(p.bas.col, col) < 95) p.bas = { ...p.bas, col: plusLoin(col, ["#2b2d3a", "#8fb4dc", "#d8c9b3"]) };
    return p;
  }

  /* ------------------------------------------------------------ textes (tirés au sort chaque jour) */
  const T_REAC = {
    elle: ["WOW, TROP BELLE !", "LA CLASSE !", "ÇA TE VA TROP BIEN", "OH LA LA…", "QUEL STYLE !", "MOI AUSSI J'EN VEUX !"],
    lui:  ["WOW, TROP BEAU !", "LA CLASSE !", "ÇA TE VA TROP BIEN", "OH LA LA…", "QUEL STYLE !", "MOI AUSSI J'EN VEUX !"],
  };
  const T_QUEST = ["C'EST COMBIEN ?", "ÇA COÛTE COMBIEN ?", "T'AS PAYÉ COMBIEN ?", "C'EST CHER ?", "ET LE PRIX ?", "ÇA VAUT COMBIEN ?"];
  const T_REP = ["DEVINE…", "ACCROCHE-TOI…", "TIENS-TOI BIEN…", "TU VAS PAS ME CROIRE…", "PRESQUE RIEN…", "PRIX CASSÉ…"];
  const T_LIEN = ["À MOI !", "BOUGE, C'EST MON TOUR !", "ATTENDS, J'AI MIEUX !", "REGARDE ÇA…", "ET ÇA, ALORS ?"];
  const GESTES = [["applaudit", "applaudit"], ["surpris", "surpris"], ["pointe", "hanche"]];
  const T_REAC_M = ["OH LA LA…", "LA CLASSE !", "QUEL STYLE !", "MOI AUSSI J'EN VEUX !", "TROP STYLÉ !", "JE VEUX LE MÊME !"];
  const T_ENCORE = ["ET C'EST PAS FINI !", "ATTENDS LA SUITE…", "J'EN AI UNE AUTRE !"];
  const ACCROCHES = [
    m => [[`${m.n}`, "PROMOS"], ["DE", "FOU", "!"]],
    m => [["STOP", "!"], [`-${m.max}%`, "SUR"], [m.marque]],
    m => [["TU", "PAYES"], ["TROP", "CHER", "?"]],
    m => [["LES", `${m.n}`, "MEILLEURES"], ["PROMOS", "DU", "JOUR"]],
  ];
  const choix = (r, l) => l[Math.floor(r() * l.length)];
  const repliques = q => (MARIO_ON && CAST[q] && CAST[q].repliques) || [];
  // tirage sans répétition dans une même vidéo (une phrase ne revient pas tant qu'il en reste d'autres)
  const tirage = r => { const vus = new Set(); return l => { const libres = l.filter(x => !vus.has(x)); const x = choix(r, libres.length ? libres : l); vus.add(x); return x; }; };

  /* ------------------------------------------------------------ préparation */
  function preparer(d, imgs, mario) {
    R = rng(hash((d.jour || "") + "compil"));
    MARIO_ON = !!(mario && mario.length);
    if (MARIO_ON) {                                // la femme (s'il y en a une) prend la place « elle », l'autre la place « lui »
      const a = mario.find(m => m.genre === "f") || mario[0], b = mario.find(m => m !== a) || null;
      const v = m => m.voix || (m.genre === "f" ? 1.5 : 1);
      CAST = { elle: { ...a, voix: v(a), phase: 0 }, lui: b ? { ...b, voix: v(b), phase: 1.7 } : null };
    } else CAST = null;
    // chaque promo : analyse (type, couleur…) avec le même code que les vidéos simples
    let liste = d.promos.map((x, i) => { prepare({ ...x, jour: d.jour, style: d.style }, imgs[i]); return { ...P, ordre: i }; });
    // compte à rebours : la plus grosse remise en dernier (n°1)
    liste.sort((a, b) => a.remise - b.remise || b.ordre - a.ordre);
    N = liste.length;
    SEG = Math.max(SEG0, (61 - ACC - FIN) / N);
    B = Object.fromEntries(Object.entries(B0).map(([k, x]) => [k, x * SEG / SEG0]));
    B.prix = SEG - (SEG0 - B0.prix);  B.lien = SEG - (SEG0 - B0.lien);   // le prix garde sa durée
    const decors = M3D.DECORS.filter(x => x !== "studio");
    const depart = hash(d.jour || "") % decors.length;
    let dernier = R() < .5 ? "lui" : "elle", total = 0;
    const tire = tirage(R);
    PS = liste.map((S0, k) => {
      const gnr = S0.a.genres, qui = MARIO_ON ? (CAST.lui ? autre(dernier) : "elle")
        : gnr[0] === "f" && gnr[1] === "f" ? "elle" : gnr[0] === "h" && gnr[1] === "h" ? "lui" : autre(dernier);
      dernier = qui;
      const eco = S0.d.ancien_prix && S0.d.prix ? S0.d.ancien_prix - S0.d.prix : S0.remise && S0.d.prix ? S0.d.prix * S0.remise / (100 - S0.remise) : 0;
      total += eco;
      return {
        ...S0, k, qui, eco, total,
        decor: decors[(depart + k * 3) % decors.length],
        graine: hash((S0.d.titre || "") + k),
        mouv: ["tour", "defile", "saut"][(k + hash(d.jour || "")) % 3],
        variante: k % 2 ? "montrer" : "lancer",
        // la réaction vient du partenaire (seul : de la personnalité elle-même), une fois sur deux avec ses répliques
        reac: MARIO_ON ? (k % 2 && repliques(CAST.lui ? autre(qui) : qui).length ? tire(repliques(CAST.lui ? autre(qui) : qui)) : tire(T_REAC_M)) : tire(T_REAC[qui]), reacGeste: tire(GESTES),
        quest: tire(T_QUEST), rep: tire(T_REP),
        fond: ["#ff2d6f", "#7b3cff", "#ff7a1a", "#00a6a6", "#e0245e", "#3f5cff"][k % 6],
      };
    });
    PS.forEach((S0, k) => {
      const suivant = PS[k + 1];
      S0.lien = !suivant ? "À DEMAIN !" : k === N - 2 ? "ET MAINTENANT… LA N°1 !"
        : MARIO_ON && k % 2 === 0 && repliques(suivant.qui).length ? tire(repliques(suivant.qui)) : suivant.qui === S0.qui ? tire(T_ENCORE) : tire(T_LIEN);
      S0.parleLien = !suivant ? S0.qui : suivant.qui;
    });
    // essayage (marionnettes) : la personnalité porte le vêtement si la photo le montre seul sur fond uni
    for (const S0 of PS) S0.essai = MARIO_ON && S0.d.photo === "produit" && (S0.d.photo_seul == null || S0.d.photo_seul >= .7)
      ? MARIO.vetement(S0.img, S0.a.type) : null;
    const top = PS[N - 1];
    INFO = { n: N, max: top.remise, marque: top.marque || top.nom.toUpperCase(), total };
    INFO.lignes = ACCROCHES[hash(d.jour || "") % ACCROCHES.length](INFO);
    DUREE_C = ACC + N * SEG + FIN;
    CUES_C = sons();
    scene = null;
    return { n: N, duree: DUREE_C, decors: PS.map(s => s.decor), porteurs: PS.map(s => s.qui), total, essayages: PS.filter(s => s.essai).length };
  }

  /* ------------------------------------------------------------ scènes 3D */
  function monteDuo() {
    if (scene === "duo") return;
    K.monte("studio", [tenue("elle"), tenue("lui")], 77, [0, XD]); K.faitCarte(null); scene = "duo";
  }
  function monteSegment(k) {
    if (scene === k) return;
    const S0 = PS[k];
    K.monte(S0.decor, [habille(S0.qui, S0), tenue(autre(S0.qui))], S0.graine, [0, XP]);
    K.faitCarte(S0.img); scene = k;
  }
  const y0 = () => K.cfg().y0;
  function place(pp, x, z, ry, saut = 0) { pp.racine.position.set(x, y0() + saut, z); pp.racine.rotation.set(0, ry, 0); }
  function regarde(pp, x, z) {                     // tourne la tête vers un point (sans dépasser ce qu'un cou permet)
    const p = pp.racine.position, a = Math.atan2(x - p.x, z - p.z) - pp.racine.rotation.y;
    pp.tete.rotation.y = clamp(Math.atan2(Math.sin(a), Math.cos(a)), -.85, .85);
  }
  function teteEcran(pp) { pp.racine.updateMatrixWorld(true); return K.ecran(pp.tete.localToWorld(v3(0, .34, 0))); }
  function cache3d() { K.carte3d().visible = false; K.voile().material.uniforms.a.value = 0; }
  function poseMannequin(pp, t, du) {               // la pose « j'ai trouvé la promo » : main sur la hanche, sourire en coin
    K.poseFace(pp, t, { bras: "hanche", bras2: du < .3 ? "repos" : "repos", teteZ: .1 + .03 * Math.sin(t * 2), plie: 0 });
    K.expression(pp, du < .25 ? "joie" : "malin", t);
  }
  function entree(pp, mouv, u, t) {
    if (mouv === "tour") {                         // tour sur soi-même avec un petit saut
      const q = prog(u, .2, 1.1);
      place(pp, 0, 0, 2 * PI * eInOut(q), .14 * Math.sin(PI * q));
      if (u < 1.1) { K.poseFace(pp, t, { bras: "ouverts", bras2: "ouverts", plie: .12 * Math.sin(PI * q) }); K.expression(pp, "joie", t); }
      else poseMannequin(pp, t, u - 1.1);
    } else if (mouv === "defile") {                // arrive en défilant vers la caméra
      const d = 1.6, dur = d / K.V3;
      if (u < dur) { place(pp, 0, -d + K.V3 * u, 0); K.poseMarche(pp, u, t); K.expression(pp, "malin", t); }
      else { place(pp, 0, 0, 0, .04 * Math.sin(PI * prog(u, dur, dur + .25))); poseMannequin(pp, t, u - dur); }
    } else {                                       // saute de joie
      const q1 = prog(u, .12, .38), q2 = prog(u, .38, .95), q3 = prog(u, .95, 1.15);
      place(pp, 0, 0, 0, .45 * Math.sin(PI * q2));
      const plie = u < .38 ? .34 * Math.sin(PI / 2 * q1) : u > .95 ? .32 * Math.sin(PI * q3) : 0;
      if (u < 1.15) { K.poseFace(pp, t, { bras: q2 > 0 && q2 < 1 ? "hourra" : "repos", bras2: q2 > 0 && q2 < 1 ? "hourra" : "repos", plie }); K.expression(pp, q2 > 0 ? "wow" : "malin", t); }
      else poseMannequin(pp, t, u - 1.15);
    }
  }
  function grosPlan(a) {                            // cadrage du gros plan selon le produit
    const acc = a.acc || [];
    let c = [0, 1.15, 1.5, .55], dir = v3(.38, .05, 1);
    if (a.type === "chaussures") { c = [0, .16, .9, .52]; dir = v3(.55, .5, 1); }
    else if (a.type === "bas") c = [0, .6, 1.45, .56];
    else if (a.type === "veste") c = [0, 1.12, 1.6, .56];
    else if (a.type === "robe" || a.type === "ensemble") c = [0, 1.05, 2.05, .55];
    else if (a.type === "accessoire") {
      if (acc.includes("sacados")) { c = [0, 1.15, 1.35, .55]; dir = v3(-1.4, .15, -.4); }
      else if (acc.includes("sac")) c = [0, .95, 1.3, .55];
      else if (acc.includes("gants")) c = [0, .9, 1.25, .55];
      else if (acc.includes("echarpe") && !acc.includes("bonnet")) c = [0, 1.45, 1.05, .55];
      else c = [0, 1.62, 1.05, .52];
    }
    return { c, dir };
  }

  /* ------------------------------------------------------------ bulles, rubans, compteur, rideau */
  function bulle(txt, pp, debut, fin, t, cote = 1, ymin = 230) {
    const p = prog(t, debut, debut + .16), q = prog(t, fin - .1, fin);
    if (p <= 0 || q >= 1) return;
    const e = !pp ? { x: W + 80, y: 760 } : pp.racine ? teteEcran(pp) : pp, s = eBack(p) * (1 - eIn(q));
    police(62, "Bangers"); const lignes = coupe(txt, 560, 2), lh = 70;
    const w = Math.max(...lignes.map(l => g.measureText(l).width)) + 76, h = lignes.length * lh + 46;
    const bx = clamp(e.x + cote * 150, w / 2 + 40, W - w / 2 - 40), by = clamp(e.y - 200, h / 2 + ymin, H - 300);
    g.save(); g.translate(bx, by); g.scale(s, s); g.rotate(cote * -2 * D);
    const tx = clamp(e.x - bx, -w / 2 + 50, w / 2 - 50), ty = h / 2;
    const forme = new Path2D(); forme.roundRect(-w / 2, -h / 2, w, h, 42);
    const queue = new Path2D(); queue.moveTo(tx - 30, ty - 4); queue.lineTo(tx + (e.x - bx - tx) * .35 + cote * -10, ty + 70); queue.lineTo(tx + 26, ty - 4); queue.closePath();
    g.lineJoin = "round"; g.lineWidth = 14; g.strokeStyle = ST.encre; g.stroke(forme); g.stroke(queue);
    g.fillStyle = "#fff"; g.fill(forme); g.fill(queue);
    lignes.forEach((l, i) => texte(l, 0, (i - (lignes.length - 1) / 2) * lh, 62, ST.encre, { fam: "Bangers", exact: true }));
    g.restore();
  }
  function etiquette2d(x, y, txt, p, taille = 1) {  // l'étiquette jaune (le symbole du compte) avec un texte
    if (p <= 0) return;
    police(58 * taille, "Bangers"); const w = g.measureText(txt).width + 110 * taille, h = 84 * taille;
    g.save(); g.translate(x, y); g.rotate(-4 * D); g.scale(eBack(p), eBack(p));
    const f = new Path2D(); f.moveTo(0, 0); f.lineTo(34 * taille, -h / 2); f.lineTo(w, -h / 2); f.lineTo(w, h / 2); f.lineTo(34 * taille, h / 2); f.closePath();
    g.lineJoin = "round"; g.lineWidth = 10; g.strokeStyle = ST.encre; g.stroke(f); g.fillStyle = ST.jaune; g.fill(f);
    g.beginPath(); g.arc(30 * taille, 0, 9 * taille, 0, 7); g.fillStyle = ST.encre; g.fill();
    texte(txt, 34 * taille + (w - 34 * taille) / 2, 0, 58 * taille, ST.encre, { fam: "Bangers", exact: true });
    g.restore();
  }
  function hud(t) {                                 // barre de progression + économies cumulées
    if (t < ACC - .05 || t >= ACC + N * SEG) return;
    let tot = 0, bond = 0;
    for (const S0 of PS) { const tc = ACC + S0.k * SEG + B.prix + 2.35; if (t >= tc) { tot = S0.total; bond = Math.max(0, 1 - (t - tc) * 4); } }
    police(40, "Bangers"); const txt = `ÉCO : ${euros(Math.round(tot))}`, wc = Math.max(g.measureText(txt).width + 50, 190);
    const x0 = 60, larg = W - 120 - wc - 24, esp = 10, l = (larg - esp * (N - 1)) / N, y = 186;
    for (let i = 0; i < N; i++) {
      const a = ACC + i * SEG, f = clamp((t - a) / SEG), x = x0 + i * (l + esp);
      rrF(x, y - 9, l, 18, 9, "rgba(20,10,35,.35)");
      if (f > 0) rrF(x, y - 9, Math.max(18, l * f), 18, 9, i === N - 1 ? ST.accent : ST.jaune);
    }
    // compteur d'économies : il monte à chaque prix
    g.save(); g.translate(W - 60 - wc / 2, y); g.scale(1 + .25 * bond, 1 + .25 * bond);
    rrF(-wc / 2, -30, wc, 60, 30, ST.encre); texte(txt, 0, 0, 40, bond > 0 ? ST.jaune : "#fff", { fam: "Bangers", exact: true });
    g.restore();
  }
  function rideau(t) {                              // le rideau de la cabine d'essayage entre deux promos
    for (let i = 0; i <= N; i++) {
      const tc = ACC + i * SEG;
      if (t < tc - .42 || t > tc + .45) continue;
      const c = t < tc ? eInOut(prog(t, tc - .42, tc)) : 1 - eInOut(prog(t, tc, tc + .45));
      const demi = W / 2 * c + 8;
      for (const cote of [-1, 1]) {
        g.save();
        if (cote > 0) { g.translate(W, 0); g.scale(-1, 1); }
        const gr = g.createLinearGradient(0, 0, 140, 0);
        gr.addColorStop(0, "#a30d42"); gr.addColorStop(.35, "#ff4f86"); gr.addColorStop(.55, "#ff4f86"); gr.addColorStop(1, "#a30d42");
        g.fillStyle = gr; g.beginPath(); g.moveTo(0, 0); g.lineTo(demi, 0);
        for (let y = 0; y <= H; y += 60) g.lineTo(demi + 14 * Math.sin(y / 90 + t * 9), y);
        g.lineTo(0, H); g.closePath();
        g.save(); g.clip(); g.translate(-demi % 140, 0); g.fillRect(-140, 0, W + 280, H); g.restore();
        g.lineWidth = 9; g.strokeStyle = ST.encre; g.stroke();
        g.restore();
      }
      rrF(-20, 0, W + 40, 56, 0, ST.encre);
      for (let x = 30; x < W; x += 80) { g.beginPath(); g.arc(x, 34, 16, 0, 7); g.lineWidth = 7; g.strokeStyle = ST.jaune; g.stroke(); }
      const ps = prog(t, tc - .12, tc + .02) * (1 - prog(t, tc + .12, tc + .3));
      if (ps > 0) etiquette2d(W / 2 - 230, H / 2, i < N ? `N°${N - i}` : "MERCI !", ps, 2.1);
    }
  }

  /* ------------------------------------------------------------ accroche */
  function accroche(t) {
    const [sx, sy] = secousse(t, .12, 26);
    let E;
    if (MARIO_ON) E = accrocheMario(t, sx, sy);
    else {
    monteDuo(); cache3d();
    const [E0, L] = K.persos(); E = E0;
    place(E, 0, 0, .3, .05 * Math.abs(Math.sin(t * 7)) * (1 - prog(t, 1.0, 1.4))); place(L, XD, 0, -.3, .05 * Math.abs(Math.sin(t * 7 + 1)) * (1 - prog(t, 1.0, 1.4)));
    if (t < 1.2) { K.poseFace(E, t, { bras: "hourra", bras2: "hourra" }); K.poseFace(L, t, { bras: "hourra", bras2: "hourra" }); K.expression(E, "wow", t); K.expression(L, "wow", t); }
    else if (t < 2.3) { K.poseFace(E, t, { bras: "applaudit", bras2: "applaudit" }); K.poseFace(L, t, { bras: "poing", bras2: "repos" }); K.expression(E, "joie", t); K.expression(L, "joie", t); }
    else { K.poseFace(E, t, { bras: "repos", bras2: "pointe", cote: -.2 }); K.poseFace(L, t, { bras: "surpris", bras2: "surpris" }); K.expression(E, "parle", t); K.expression(L, "choque", t); }
    const z = eOut(prog(t, 0, .5));
    K.focus(v3(XD / 2, 0, 0));
    K.vue(v3(XD / 2, y0() + 1.15, 0), lerp(2.45, 2.85, z), 1560, v3(lerp(.25, .05, z), .1, 1), 32, sx, sy);
    K.rendre(t);
    }
    // le titre, mot à mot
    const lignes = INFO.lignes; let k = 0;
    lignes.forEach((mots, li) => {
      const txt = mots.join(" "), size = ajuste(txt, 960, 165, "Bangers");
      const esp = g.measureText(" ").width, larg = mots.map(w => g.measureText(w).width), tot = larg.reduce((a, b) => a + b, 0) + esp * (mots.length - 1);
      let x = W / 2 - tot / 2;
      mots.forEach((w, wi) => {
        const ti = k * .13, p = k ? prog(t, ti, ti + .13) : 1; k++;
        if (p > 0) {
          const sc = 1 + .7 * (1 - eOut(p));
          g.save(); g.translate(x + larg[wi] / 2 + sx * .3, 330 + li * 165 + sy * .3); g.scale(sc, sc); g.globalAlpha = clamp(p * 2);
          texte(w, 0, 0, size, li === lignes.length - 1 ? ST.jaune : "#fff", { contour: 22, encre: ST.encre, exact: true, fam: "Bangers" });
          g.restore();
        }
        x += larg[wi] + esp;
      });
    });
    // les photos des promos qui arrivent en éventail, la n°1 cachée
    PS.forEach((S0, i) => {
      const ti = 1.15 + i * .12, p = prog(t, ti, ti + .22);
      if (p <= 0) return;
      const a = (i - (N - 1) / 2) * .17, rx = W / 2 + (i - (N - 1) / 2) * 175, ry = 1450 + Math.abs(i - (N - 1) / 2) * 26;
      g.save(); g.translate(rx, lerp(H + 300, ry, eOut(p))); g.rotate(a); g.scale(.9, .9);
      if (i === N - 1) { const s = 1 + .08 * Math.sin(t * 12); g.scale(s, s); rrF(-125, -125, 250, 250, 26, ST.encre); texte("?", 0, 8, 190, ST.jaune, { fam: "Bangers", exact: true }); g.lineWidth = 8; g.strokeStyle = "#fff"; g.beginPath(); g.roundRect(-125, -125, 250, 250, 26); g.stroke(); }
      else carte(S0.img, 0, 0, 250, 250, 0);
      g.restore();
    });
    const pc = prog(t, 1.95, 2.2);
    if (pc > 0) ruban(`LA N°1 EST À -${INFO.max}% !`, 90, 655, 76, ST.encre, ST.jaune, pc, -3, 900);
    bulle("RESTE JUSQU'À LA FIN !", E, 2.3, ACC - .35, t, 1, 760);
  }

  /* ------------------------------------------------------------ une promo */
  function segment(k, u, t) {
    const S0 = PS[k];
    P = S0;
    if (u >= B.prix && u < B.lien) return prixSeg(S0, u - B.prix, t);
    if (MARIO_ON) return segmentMario(k, u, t);
    monteSegment(k); cache3d();
    const [Wp, Pa] = K.persos();
    place(Wp, 0, 0, 0); place(Pa, XP, -.15, -.4);
    K.poseFace(Pa, t, { bras: "croise", bras2: "croise" }); K.expression(Pa, "malin", t, { regard: [-.4, 0] }); regarde(Pa, 0, .3);
    let cam = null;
    if (u < B.reac) {
      entree(Wp, S0.mouv, u, t);
      const z = eOut(prog(u, 0, B.reac));
      cam = [v3(0, y0() + .95, 0), lerp(3.05, 2.6, z), 1170, v3(lerp(.3, .12, z), .12, 1), 32];
    } else if (u < B.gp) {
      poseMannequin(Wp, t, 1);
      const lt = u - B.reac;
      K.poseFace(Pa, t, { bras: S0.reacGeste[0], bras2: S0.reacGeste[1], cote: .1 }); regarde(Pa, 0, .3);
      K.expression(Pa, lt < .75 ? "parle" : S0.reacGeste[0] === "surpris" ? "wow" : "joie", t, { regard: [-.4, 0] });
      cam = [v3(XP - .08, y0() + 1.3, -.15), lerp(1.75, 1.6, eOut(prog(lt, 0, 1.3))), 1080, v3(-.25, .05, 1), 30];
    } else if (u < B.quest) {
      const lt = u - B.gp;
      place(Wp, 0, 0, .45 * Math.sin(lt * 2.4));
      K.poseFace(Wp, t, { bras: "hanche", bras2: "repos", teteZ: .08 }); K.expression(Wp, "malin", t);
      const { c, dir } = grosPlan(S0.a);
      cam = [v3(c[0], y0() + c[1], 0), c[2] * lerp(1.15, 1, eOut(prog(lt, 0, 1.3))), H * c[3] + 120, dir, 30];
    } else if (u < B.act) {
      const lt = u - B.quest, m = (B.act - B.quest) * .5;
      K.poseFace(Wp, t, { bras: lt < m ? "hanche" : "hanche", bras2: "repos" });
      K.expression(Wp, lt < m ? "malin" : lt < m + .95 ? "parle" : "clin", t, { regard: [.4, 0] }); regarde(Wp, XP, 0);
      K.poseFace(Pa, t, { bras: "repos", bras2: "pointe", cote: .1 }); regarde(Pa, 0, .3);
      K.expression(Pa, lt < Math.min(m, 1.1) ? "parle" : "doute", t, { regard: [-.4, 0] });
      const zz = eInOut(prog(lt, m - .1, m + .2));
      cam = [v3(lerp(XP / 2, .25, zz), y0() + lerp(1.05, 1.25, zz), 0), lerp(2.75, 1.9, zz), 1150, v3(lerp(0, .12, zz), .08, 1), 32];
    } else if (u < B.prix) {
      return actionSeg(S0, Wp, Pa, u - B.act, t);
    } else {
      // le lien avec la promo suivante : celui qui va la porter s'avance vers la caméra
      const lt = u - B.lien, qui = S0.parleLien === S0.qui ? Wp : Pa, autreP = qui === Wp ? Pa : Wp;
      const av = eOut(prog(lt, 0, .45));
      place(qui, qui.racine.position.x, qui.racine.position.z + .55 * av, qui === Wp ? .1 : -.1);
      K.poseFace(qui, t, { bras: k === N - 1 ? "salut" : "poing", bras2: "repos" }); K.expression(qui, lt < .5 ? "parle" : "malin", t);
      K.poseFace(autreP, t, { bras: "applaudit", bras2: "applaudit" }); K.expression(autreP, "joie", t); regarde(autreP, qui.racine.position.x, 1);
      const x = qui.racine.position.x;
      cam = [v3(lerp(XP / 2, x, av), y0() + lerp(1.05, 1.3, av), 0), lerp(2.75, 1.85, av), 1150, v3(0, .08, 1), 32];
    }
    K.focus(v3(cam[0].x, 0, 0));
    K.vue(...cam);
    K.rendre(t);
    // textes par-dessus
    if (u < B.reac - .05 || (u >= B.gp && u < B.quest - .05)) {
      const p = u < B.reac ? prog(u, .45, .75) : prog(u, B.gp, B.gp + .25), p2 = u < B.reac ? prog(u, .6, .9) : prog(u, B.gp + .1, B.gp + .35);
      ruban(S0.nom.toUpperCase(), 64, 330, 80, "#fff", ST.encre, p, -3, 860);
      if (S0.marque) ruban(S0.marque, 64, 440, 58, ST.jaune, ST.encre, p2, -3, 700);
    }
    const [Wq, Pq] = K.persos();
    bulle(S0.reac, Pq, B.reac + .05, B.gp - .05, u, -1, 300);
    const m = (B.act - B.quest) * .5;
    bulle(S0.quest, Pq, B.quest + .02, B.quest + m + .05, u, -1, 300);
    bulle(S0.rep, Wq, B.quest + m, B.act - .02, u, 1, 300);
    if (u >= B.lien) bulle(S0.lien, S0.parleLien === S0.qui ? Wq : Pq, B.lien + .05, SEG - .3, u, S0.parleLien === S0.qui ? 1 : -1, 300);
    if (Math.abs(u - B.gp) < .07 || Math.abs(u - B.reac) < .06) flash(.35 * (1 - Math.min(Math.abs(u - B.gp), Math.abs(u - B.reac)) / .07));
  }
  function actionSeg(S0, Wp, Pa, lt, t) {
    const lancer = S0.variante === "lancer", dur = B.prix - B.act;
    const c0 = v3(.15, y0() + 1.1, 0), h0 = 2.3, ey0 = 1150, dir0 = v3(.12, .08, 1), fov0 = 32;
    K.poseFace(Pa, t, { bras: "surpris", bras2: "surpris" }); K.expression(Pa, "wow", t); regarde(Pa, 0, .5);
    const C3 = K.carte3d(), CAM = K.cam(), CH = K.CH();
    if (lancer) {
      const tr = dur * .45, ti = dur * .8, [sx, sy] = secousse(lt, ti, 28);
      K.poseFace(Wp, t, { bras: "lancer", lancer: prog(lt, .03, tr / .5 * .5 + .03), bras2: "hanche", plie: .1 * Math.sin(PI * prog(lt, .2, .55)) });
      K.expression(Wp, lt < tr ? "malin" : "joie", t);
      K.focus(v3(0, 0, 0));
      K.vue(c0, lerp(h0, 2.6, eOut(prog(lt, 0, .5))), ey0, dir0, fov0, sx, sy);
      if (lt < tr) { const a = eBack(prog(lt, .02, .18)); if (a > 0) { const m = K.mainMonde(Wp); K.carteMonde(m.add(v3(0, .17 * a, .03)), .34 * a, 0, -.15); } }
      else {
        const m0 = K.mainMonde(Wp).add(v3(0, .17, .03)), e0 = K.ecran(m0), d0 = m0.clone().applyMatrix4(CAM.matrixWorldInverse).z * -1;
        const k0 = 2 * d0 * Math.tan(CAM.fov * D / 2) / H, s0 = .34 / k0 / CH;
        const u = prog(lt, tr, ti), s = u < 1 ? lerp(s0, 1.18, u * u) : lerp(1.18, 1, eOut(prog(lt, ti, ti + .2)));
        K.carteEcran(lerp(e0.x, CARTE.x, eOut(u)), lerp(e0.y, CARTE.y, eOut(u)), s, lerp(d0, 1.2, eOut(u)), (1 - eOut(u)) * 3 * PI, (1 - eOut(u)) * -.5);
      }
      K.voile().material.uniforms.a.value = .6 * eOut(prog(lt, tr, ti));
      K.rendre(t);
      if (lt >= ti) flash(.7 * (1 - prog(lt, ti, ti + .15)));
    } else {
      const hc = .42, fovF = 30;
      K.poseFace(Wp, t, { bras: "tenir", mix: 1, bras2: "hanche" });
      const mFin = K.mainMonde(Wp), cFin = mFin.clone().add(v3(0, hc * .5 * .82, .02));
      K.poseFace(Wp, t, { bras: "tenir", mix: prog(lt, 0, .25), bras2: "hanche" }); K.expression(Wp, "sourire", t);
      const a = eBack(prog(lt, .06, .24)), m = K.mainMonde(Wp);
      if (a > 0) K.carteMonde(m.add(v3(0, hc * .5 * .82 * a, .02)), hc * a, 0, lerp(-.1, 0, prog(lt, .3, dur)));
      const u = eInOut(prog(lt, .22, dur - .05)), dF = hc * H / (2 * Math.tan(fovF * D / 2) * CH);
      const pos0 = c0.clone().add(dir0.clone().normalize().multiplyScalar(h0 / (2 * Math.tan(fov0 * D / 2))));
      const posF = cFin.clone().add(v3(0, 0, dF)), cible = c0.clone().lerp(cFin, u);
      K.focus(v3(0, 0, 0));
      CAM.fov = lerp(fov0, fovF, u); CAM.position.copy(pos0.lerp(posF, u)); CAM.lookAt(cible);
      CAM.setViewOffset(W, H, 0, lerp(H / 2 - ey0, H / 2 - CARTE.y, u), W, H); CAM.updateProjectionMatrix(); CAM.updateMatrixWorld();
      K.voile().material.uniforms.a.value = .6 * eOut(prog(lt, dur - .3, dur));
      K.rendre(t);
      if (lt > .06 && lt < .6 && C3.visible) { const e = K.ecran(C3.position); etincelles(e.x, e.y, 300 * a, lt - .06); }
    }
  }
  function prixSeg(S0, lt, t) {
    prix(lt);
    // l'économie de cette promo, qui file ensuite dans le compteur
    const p1 = prog(lt, 1.55, 1.75), p2 = eInOut(prog(lt, 2.05, 2.35));
    if (p1 > 0 && p2 < 1 && S0.eco > .5) {
      const y = S0.d.code ? 1590 : 1490, x = lerp(W / 2, W - 160, p2), yy = lerp(y, 186, p2), s = eBack(p1) * lerp(1, .45, p2);
      g.save(); g.translate(x, yy); g.scale(s, s); g.rotate(-3 * D);
      police(64, "Bangers"); const txt = `${euros(Math.round(S0.eco))} D'ÉCONOMIE !`, w = g.measureText(txt).width + 80;
      rrF(-w / 2, -50, w, 100, 50, ST.jaune); g.lineWidth = 8; g.strokeStyle = ST.encre; g.beginPath(); g.roundRect(-w / 2, -50, w, 100, 50); g.stroke();
      texte(txt, 0, 0, 64, ST.encre, { fam: "Bangers", exact: true });
      g.restore();
    }
  }

  /* ------------------------------------------------------------ fin */
  function fin(lt, t) {
    if (MARIO_ON) finMario(lt, t); else {
    monteDuo(); cache3d();
    const [E, L] = K.persos();
    place(E, 0, 0, .25, .05 * Math.abs(Math.sin(lt * 6))); place(L, XD, 0, -.25, .05 * Math.abs(Math.sin(lt * 6 + 1.2)));
    K.poseFace(E, t, { bras: "salut", bras2: "repos" }); K.poseFace(L, t, { bras: "repos", bras2: "salut" });
    K.expression(E, "joie", t); K.expression(L, lt > 2.2 ? "clin" : "joie", t);
    const u = eOut(prog(lt, 0, 2.5));
    K.focus(v3(XD / 2, 0, 0));
    K.vue(v3(XD / 2, y0() + 1.0, 0), lerp(3.0, 2.75, u), 1580, v3(lerp(-.25, -.08, u), .1, 1), 32);
    K.rendre(t);
    }
    const p1 = eBack(prog(lt, .25, .6));
    g.save(); g.translate(540, 360); g.scale(p1, p1); texte("ABONNE-TOI", 0, 0, 175, "#fff", { contour: 22, encre: ST.encre, fam: "Bangers" }); g.restore();
    g.save(); g.globalAlpha = prog(lt, .45, .75); texte("DES PROMOS MODE CHAQUE JOUR", 540, 500, 70, ST.jaune, { contour: 14, encre: ST.encre, fam: "Bangers" }); g.restore();
    const pt = prog(lt, .8, 1.1);
    if (pt > 0) {
      const v = Math.round(lerp(0, INFO.total, eOut(prog(lt, .8, 1.8))));
      g.save(); g.translate(540, 640); g.scale(eBack(pt), eBack(pt)); police(64, "Bangers");
      const txt = `TOTAL : ${euros(v)} ÉCONOMISÉS`, w = g.measureText(txt).width + 90;
      rrF(-w / 2, -52, w, 104, 52, ST.encre); texte(txt, 0, 0, 64, ST.jaune, { fam: "Bangers", exact: true }); g.restore();
    }
    g.save(); g.globalAlpha = prog(lt, 1.3, 1.6); texte("TOUS LES LIENS EN BIO", 540, 770, 54, "#fff", { contour: 12, encre: ST.encre, fam: "Bangers" }); g.restore();
    if (P && P.jour) {                             // la mention des prix, sur un fond clair pour rester lisible sur le décor
      const txt = `Prix relevés le ${P.jour}. Ils peuvent changer à tout moment.`;
      g.save(); police(28, "Inter", 600); const lw = g.measureText(txt).width + 40;
      g.globalAlpha = .82; g.fillStyle = "#fff"; g.beginPath(); g.roundRect(540 - lw / 2, 850 - 27, lw, 46, 23); g.fill();
      g.globalAlpha = .9; g.fillStyle = ST.encre; g.textAlign = "center"; g.textBaseline = "alphabetic"; g.fillText(txt, 540, 850 + 6); g.restore();
    }
  }

  /* ------------------------------------------------------------ marionnettes (personnalités en images) */
  function fondDecor(nom, graine, cle) {           // le décor 3D seul : les personnages sont dessinés par-dessus en 2D
    if (scene === cle) return;
    K.monte(nom, [], graine, [0, XM]); K.faitCarte(null); cache3d(); scene = cle;
  }
  function marionnette(qui, x, z, o) {             // dessine une personnalité debout en (x, z) ; renvoie le haut de sa tête
    const C = CAST[qui]; if (!C) return null;
    const t = o.t, ph = C.phase, hw = HW * (C.taille || 1);
    const a = K.ecran(v3(x, y0(), z)), b = K.ecran(v3(x, y0() + hw, z)), hp = a.y - b.y;
    const q = { x: a.x, y: a.y - (o.saut || 0) * hp / hw, h: hp, flip: o.flip ?? 1, ombre: 1 - Math.min(.6, o.saut || 0), expr: "base" };
    q.sy = 1 + .012 * Math.sin(t * 3 + ph); q.sx = 1 - .008 * Math.sin(t * 3 + ph);
    q.rot = .018 * Math.sin(t * 1.3 + ph) + (o.rot || 0); q.tete = .035 * Math.sin(t * 1.7 + ph) + (o.tete || 0); q.teteY = 0;
    if (o.ecrase) { q.sy *= 1 - o.ecrase; q.sx *= 1 + o.ecrase * .8; }
    if (o.parle) {                                 // elle parle : bouche ouverte/fermée et tête qui hoche
      q.expr = Math.sin(t * 22 + ph) + Math.sin(t * 13.7) > .2 ? "bouche" : "base";
      q.tete += .05 * Math.sin(t * 9 + ph); q.teteY = -.006 * hp * Math.abs(Math.sin(t * 11 + ph));
    } else if (o.expr) q.expr = o.expr;
    else if ((t + ph) % 3.3 < .1) q.expr = "yeux";
    if (o.joie) { const j = Math.abs(Math.sin(t * 9 + ph)); q.y -= j * .045 * hp; q.sy *= 1 + .03 * j; }
    if (o.secoue) q.x += Math.sin(t * 61) * o.secoue * hp * .012;
    if (o.habit) q.habit = o.habit;
    const essai = MARIO.dessine(g, C.pup, q);
    return { ...MARIO.haut(C.pup, q), essai };
  }
  function entreeMario(mouv, u) {                  // l'entrée du porteur : glisse, saute ou tourne sur lui-même
    if (mouv === "defile") { const q = eOut(prog(u, .1, .9)); return { x: lerp(-2.6, 0, q), rot: -.14 * (1 - q) * Math.sin(u * 14), saut: .08 * Math.abs(Math.sin(u * 14)) * (1 - q) }; }
    if (mouv === "saut") { const q = prog(u, .05, .75), atterrit = prog(u, .75, 1.05); return { saut: q < 1 ? 1.6 * (1 - q * q) : 0, ecrase: atterrit > 0 && atterrit < 1 ? .16 * Math.sin(PI * atterrit) : 0, expr: q < 1 ? "surpris" : undefined }; }
    const q = prog(u, .15, 1.0);                   // tour
    return { flip: Math.cos(2 * PI * eInOut(q)) || .01, saut: .12 * Math.sin(PI * q), joie: q >= 1 && u < 1.4 };
  }
  function carteTenue(S0, x, z, cote, p, t, taille) {  // la photo du produit, brandie à côté de la personnalité
    if (p <= 0) return null;
    const px = x + cote * .66, py = y0() + .95, c = K.ecran(v3(px, py, z + .15)), b = K.ecran(v3(px, py + taille, z + .15));
    const w = (c.y - b.y) * eBack(p);
    carte(S0.img, c.x, c.y, w, w, -5 * cote + 3 * Math.sin(t * 2.3));
    return { x: c.x, y: c.y, w };
  }
  function voile2d(a) { if (a > 0) { g.fillStyle = `rgba(16,8,24,${a})`; g.fillRect(0, 0, W, H); } }
  function accrocheMario(t, sx, sy) {
    fondDecor("studio", 77, "duoM");
    // les deux côte à côte, en pied, les pieds en bas de l'écran (seul : au milieu)
    const z = eOut(prog(t, 0, .5)), cx = XM / 2, solo = !CAST.lui, ec = solo ? 0 : .4, haut = lerp(2.75, 3.05, z);
    K.focus(v3(cx, 0, 0)); K.vue(v3(cx, y0() + .9, 0), haut, 1885 - .9 * H / haut, v3(lerp(.18, .04, z), .1, 1), 32, sx, sy);
    K.rendre(t);
    const saut = k => .1 * Math.abs(Math.sin(t * 7 + k)) * (1 - prog(t, 1.0, 1.4));
    const aL = marionnette("lui", cx + ec, -.1, { t, saut: saut(1), expr: t < 1.2 || t >= 2.3 ? "surpris" : undefined, joie: t >= 1.2 && t < 2.3 });
    const aE = marionnette("elle", cx - ec, 0, { t, saut: saut(0), expr: t < 1.2 ? "surpris" : undefined, joie: t >= 1.2 && t < 2.3, parle: t >= 2.3 && t < ACC - .4 });
    // les noms au-dessus des têtes, le temps que les photos arrivent
    const pn = prog(t, .25, .45) * (1 - prog(t, 1.0, 1.15));
    for (const [qui, a] of [["elle", aE], ["lui", aL]]) if (a && CAST[qui] && CAST[qui].nom) {
      police(58 * .9, "Bangers"); const lw = g.measureText(CAST[qui].nom.toUpperCase()).width + 99;
      etiquette2d(Math.max(20, Math.min(W - 20 - lw, a.x - lw / 2)), a.y - 55, CAST[qui].nom.toUpperCase(), pn, .9);
    }
    return aE;
  }
  function segmentMario(k, u, t) {
    const S0 = PS[k], solo = !CAST.lui, porte = S0.qui, autreQ = autre(porte);
    fondDecor(S0.decor, S0.graine, "m" + k);
    // le porteur au centre, l'autre à droite un peu en retrait ; chacun parle à son tour
    const m = (B.act - B.quest) * .5, xw = 0, xa = XM, xc = solo ? .3 : XM / 2;   // xc : le centre des plans larges
    let cam, oW = { t }, oA = { t, rot: -.04 }, cote = 1, pCarte = prog(u, .55, .85), tCarte = .5;
    if (u < B.reac) {
      Object.assign(oW, entreeMario(S0.mouv, u));
      const zz = eOut(prog(u, 0, B.reac));
      cam = [v3(.35, y0() + .95, 0), lerp(3.2, 2.85, zz), 1170, v3(lerp(.3, .12, zz), .12, 1), 32];
    } else if (u < B.gp) {
      const lt = u - B.reac;                        // la réaction (seul : la personnalité réagit elle-même)
      const r = { t, parle: lt < .75, expr: lt >= .75 ? (S0.reacGeste[0] === "surpris" ? "surpris" : undefined) : undefined, joie: lt >= .75 && S0.reacGeste[0] !== "surpris", secoue: S0.reacGeste[0] === "surpris" && lt < 1 ? 1 : 0 };
      if (solo) oW = r; else oA = { ...r, rot: -.04 };
      cam = solo ? [v3(xw + .05, y0() + 1.25, 0), lerp(2.0, 1.85, eOut(prog(lt, 0, 1.3))), 1080, v3(.25, .05, 1), 30]
        : [v3(xa - .05, y0() + 1.25, -.1), lerp(2.0, 1.85, eOut(prog(lt, 0, 1.3))), 1080, v3(-.25, .05, 1), 30];
    } else if (u < B.quest) {
      const lt = u - B.gp;                          // gros plan : la personnalité et le produit (ou le vêtement qu'elle porte)
      oW = { t, tete: .05 * Math.sin(lt * 3) }; tCarte = lerp(.5, .62, eOut(prog(lt, 0, .4)));
      const ty = S0.essai ? { chaussures: .32, bas: .62 }[S0.essai.type] ?? 1.05 : 1.1, cx2 = S0.essai ? .05 : .33;
      const zoom = !S0.essai ? 1 : ty < .5 ? .8 : ty > 1 ? 1.12 : 1;   // vêtement porté : on garde la tête dans le cadre
      cam = [v3(cx2, y0() + ty, 0), lerp(2.0, 1.75, eOut(prog(lt, 0, 1.3))) * zoom, 1150, v3(.2, .05, 1), 30];
    } else if (u < B.act) {
      const lt = u - B.quest, zz = eInOut(prog(lt, m - .1, m + .2));
      oA = { t, parle: lt < Math.min(m, 1.1) }; oW = { t, parle: lt >= m && lt < m + 1.0, expr: lt >= m + 1.0 ? "base" : undefined };
      cam = [v3(lerp(xc, .3, zz), y0() + lerp(1.0, 1.15, zz), 0), lerp(3.0, 2.1, zz), 1150, v3(lerp(0, .12, zz), .08, 1), 32];
    } else if (u < B.prix) {
      const lt = u - B.act;
      oW = { t, joie: true }; oA = { t, expr: "surpris", secoue: lt < .4 ? 1 : 0 };
      cam = [v3(.35, y0() + 1.0, 0), 2.6, 1150, v3(.12, .08, 1), 32];
    } else {
      const lt = u - B.lien, av = eOut(prog(lt, 0, .45));     // le suivant s'avance vers nous
      const qui = S0.parleLien;
      if (qui === porte) oW = { t, parle: lt < .7, joie: lt >= .7 }; else oA = { t, parle: lt < .7, joie: lt >= .7 };
      oW.z = qui === porte ? .6 * av : 0; oA.z = qui !== porte ? .6 * av : 0;
      const x = qui === porte ? xw : xa;
      cam = [v3(lerp(xc, x, av), y0() + lerp(1.0, 1.2, av), 0), lerp(3.0, 2.2, av), 1150, v3(0, .08, 1), 32];
      pCarte = 1 - prog(lt, 0, .25);
    }
    const R0 = .95;                                // l'essayage : le vêtement apparaît sur elle à la fin de son entrée
    if (S0.essai) oW.habit = { V: S0.essai, p: prog(u, R0, R0 + .3) };
    K.focus(v3(cam[0].x, 0, 0)); K.vue(...cam); K.rendre(t);
    let aA = null, aW;
    if (!solo) aA = marionnette(autreQ, xa, -.15 + (oA.z || 0), oA);
    aW = marionnette(porte, xw + (oW.x || 0), oW.z || 0, oW);
    const tenue = S0.essai ? aW.essai : carteTenue(S0, xw + (oW.x || 0), oW.z || 0, cote, u < B.act ? pCarte : 1, t, tCarte);
    if (S0.essai && aW.essai && u >= R0 && u < R0 + .6) {
      etincelles(aW.essai.x, aW.essai.y, aW.essai.w * .55, u - R0);
      flash(.3 * (1 - prog(u, R0, R0 + .12)));
    }
    if (u >= B.act && u < B.prix) {               // la vraie photo vient remplir l'écran
      const lt = u - B.act, dur = B.prix - B.act, q = eInOut(prog(lt, .1, dur * .8)), lancer = S0.variante === "lancer";
      const d0 = tenue || { x: W / 2, y: H / 2, w: 300 };
      voile2d(.6 * eOut(prog(lt, 0, dur * .6)));
      carte(S0.img, lerp(d0.x, CARTE.x, q), lerp(d0.y, CARTE.y, q) - (lancer ? 320 * Math.sin(PI * q) : 0), lerp(d0.w, CARTE.w, q), lerp(d0.w, CARTE.h, q), lancer ? (1 - q) * 720 : (1 - q) * -8);
      if (!lancer && lt < .6) etincelles(d0.x, d0.y, 300, lt);
      if (lt > dur * .8) flash(.6 * (1 - prog(lt, dur * .8, dur * .8 + .15)));
    }
    // textes par-dessus
    if (u < B.reac - .05 || (u >= B.gp && u < B.quest - .05)) {
      const p = u < B.reac ? prog(u, .45, .75) : prog(u, B.gp, B.gp + .25), p2 = u < B.reac ? prog(u, .6, .9) : prog(u, B.gp + .1, B.gp + .35);
      ruban(S0.nom.toUpperCase(), 64, 330, 80, "#fff", ST.encre, p, -3, 860);
      if (S0.marque) ruban(S0.marque, 64, 440, 58, ST.jaune, ST.encre, p2, -3, 700);
    }
    bulle(S0.reac, solo ? aW : aA, B.reac + .05, B.gp - .05, u, solo ? 1 : -1, 300);
    bulle(S0.quest, aA, B.quest + .02, B.quest + m + .05, u, -1, 300);
    bulle(S0.rep, aW, B.quest + m, B.act - .02, u, 1, 300);
    if (u >= B.lien) bulle(S0.lien, S0.parleLien === porte ? aW : aA, B.lien + .05, SEG - .3, u, S0.parleLien === porte ? 1 : -1, 300);
    if (Math.abs(u - B.gp) < .07 || Math.abs(u - B.reac) < .06) flash(.35 * (1 - Math.min(Math.abs(u - B.gp), Math.abs(u - B.reac)) / .07));
  }
  function finMario(lt, t) {
    fondDecor("studio", 77, "duoM");
    // plus petits qu'au début : les textes de fin occupent le haut de l'écran
    const u = eOut(prog(lt, 0, 2.5)), cx = XM / 2, ec = CAST.lui ? .42 : 0, haut = lerp(3.95, 3.65, u);
    K.focus(v3(cx, 0, 0)); K.vue(v3(cx, y0() + .9, 0), haut, 1895 - .9 * H / haut, v3(lerp(-.2, -.06, u), .1, 1), 32);
    K.rendre(t);
    marionnette("lui", cx + ec, -.1, { t, joie: true });
    marionnette("elle", cx - ec, 0, { t, joie: lt < 2.2, expr: lt >= 2.2 ? "base" : undefined });
  }

  /* ------------------------------------------------------------ image n° t */
  function draw(t) {
    g.setTransform(1, 0, 0, 1, 0, 0); NUM = 0; BOIL = Math.floor(t * 8);
    if (t < ACC) accroche(t);
    else if (t < ACC + N * SEG) { const k = Math.floor((t - ACC) / SEG); segment(k, t - ACC - k * SEG, t); }
    else { P = PS[N - 1]; fin(t - ACC - N * SEG, t); }
    hud(t);
    rideau(t);
  }

  /* ------------------------------------------------------------ son */
  function sons() {
    const c = [];
    let k = 0; INFO.lignes.forEach(mots => mots.forEach(() => { c.push([k * .13, "pop", .4, 700 + k * 60]); k++; }));
    c.push([.0, "boom", .9], [.02, "caisseLegere", .16]);
    PS.forEach((_, i) => c.push([1.15 + i * .12, "pop", .35, 500 + i * 90]));
    c.push([1.95, "swish", .3], [2.32, "voix", .16, .9, voix("elle")]);
    for (let i = 0; i <= N; i++) {
      const tc = ACC + i * SEG;
      c.push([tc - .42, "rideau", .38], [tc, "boom", .55], [tc + .02, "pop", .35, 880], [tc + .05, "rideau", .3]);
    }
    PS.forEach((S0, k) => {
      const a = ACC + k * SEG, q = voix(S0.qui), qa = voix(autre(S0.qui)), m = (B.act - B.quest) * .5;
      if (S0.essai) c.push([a + .93, "etincelle", .15], [a + .96, "pop", .35, 1250]);
      if (S0.mouv === "tour") c.push([a + .2, "whoosh", .4, .7, 300, 2600], [a + 1.05, "boing", .25]);
      else if (S0.mouv === "saut") c.push([a + .38, "montee", .12, .5], [a + 1.0, "boom", .5]);
      else for (let tt = a + .3; tt < a + 1.4; tt += .45) c.push([tt, "pas", .22]);
      c.push([a + .45, "swish", .25], [a + .6, "pop", .3, 640]);
      c.push([a + B.reac, "whoosh", .3, .25], [a + B.reac + .07, "voix", .17, .7, MARIO_ON && !CAST.lui ? q : qa]);
      if (S0.reacGeste[0] === "applaudit") for (let tt = a + B.reac + .1; tt < a + B.gp - .1; tt += .19) c.push([tt, "clap", .22]);
      c.push([a + B.gp - .05, "whoosh", .35, .3], [a + B.gp + .05, "etincelle", .1]);
      c.push([a + B.quest + .03, "voix", .17, m - .1, qa], [a + B.quest + m + .02, "voix", .17, m - .15, q], [a + B.act - .25, "ding", .12]);
      const ac = a + B.act, dur = B.prix - B.act;
      if (S0.variante === "lancer") c.push([ac + .05, "etincelle", .1], [ac + dur * .45, "whoosh", .55, .4, 200, 3500], [ac + dur * .8, "boom", 1], [ac + dur * .8 + .01, "pop", .3, 300]);
      else c.push([ac + .08, "etincelle", .14], [ac + .3, "montee", .14, .6]);
      const pr = a + B.prix;
      c.push([pr + .15, "pop", .45, 900], [pr + .65, "swish", .3]);
      for (let tt = pr + .85; tt < pr + 1.5; tt += .07) c.push([tt, "tic", .1]);
      c.push([pr + 1.5, "caisse", .32]);
      if (S0.d.code) c.push([pr + 1.72, "ding", .2]);
      if (S0.eco > .5) c.push([pr + 1.58, "piece", .25], [pr + 2.1, "whoosh", .2, .3, 800, 5000], [pr + 2.35, "piece", .3]);
      c.push([a + B.lien, "whoosh", .3, .25], [a + B.lien + .07, "voix", .17, .7, S0.parleLien === S0.qui ? q : qa]);
    });
    const f = ACC + N * SEG;
    c.push([f + .25, "pop", .45, 650], [f + .5, "etincelle", .12], [f + .85, "montee", .12, .9]);
    for (let tt = f + .85; tt < f + 1.75; tt += .06) c.push([tt, "tic", .08]);
    c.push([f + 1.8, "caisse", .3]);
    return c;
  }
  // nouveaux bruitages : la voix « bla-bla » du duo, applaudissements, rideau, pièce
  Object.assign(SONS, {
    voix(c, o, t, v = .16, dur = .6, h = 1) {
      const r = rng(Math.floor(t * 1000) + 7);
      for (let s = 0; s < dur - .04; s += .075 + r() * .03) {
        const f = (170 + r() * 90) * h, tt = t + s, o1 = osc(c, "square", tt, .065, f, f * (.85 + r() * .3));
        relie(o1, filtre(c, "bandpass", 900 + r() * 900, 1.2), env(c, tt, .006, .06, v), o);
      }
    },
    clap(c, o, t, v = .22) { relie(bruit(c, t, .06), filtre(c, "bandpass", 1600, .9), env(c, t, .001, .05, v), o); relie(bruit(c, t + .012, .05), filtre(c, "highpass", 2500), env(c, t + .012, .001, .04, v * .6), o); },
    rideau(c, o, t, v = .35) {
      SONS.whoosh(c, o, t, v, .4, 250, 1800);
      const r = rng(Math.floor(t * 100));
      for (let i = 0; i < 6; i++) relie(osc(c, "sine", t + i * .05, .12, 2800 + r() * 1800), env(c, t + i * .05, .002, .1, v * .18), o);
    },
    piece(c, o, t, v = .25) { relie(osc(c, "sine", t, .08, 1976), env(c, t, .002, .08, v), o); relie(osc(c, "sine", t + .07, .5, 2637), env(c, t + .07, .002, .45, v), o); },
  });

  return { mario: () => MARIO_ON, preparer, draw, duree: () => DUREE_C, cues: () => CUES_C, info: () => INFO, PS: () => PS };
})();

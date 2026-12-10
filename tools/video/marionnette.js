"use strict";
/* Marionnettes 2D : une personnalité fournie en image (déjà dessinée dans le bon style), animée sans 3D.
   À partir d'une image en pied sur fond uni (ou transparent) : on enlève le fond, on coupe la tête au niveau du cou,
   puis on anime (rebonds, tête qui hoche quand elle parle, entrées, surprise, clignements).
   Deux façons de fournir les images :
     - 4 images identiques sauf le visage : base (bouche fermée), bouche (ouverte), yeux (fermés), surpris ;
       seule « base » est obligatoire ;
     - une seule « planche » en grille 2×2 (en haut : base, bouche ; en bas : yeux, surpris), découpée ici. */
const MARIO = (() => {
  const MAXH = 1500;                               // hauteur de travail maximale d'un personnage (px)
  const toile = (w, h) => { const c = document.createElement("canvas"); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };
  const ctx = c => c.getContext("2d", { willReadFrequently: true });
  function versToile(img, k = 1) { const c = toile(img.naturalWidth * k, img.naturalHeight * k), x = ctx(c); x.imageSmoothingQuality = "high"; x.drawImage(img, 0, 0, c.width, c.height); return c; }

  // enlève le fond uni (ou en léger dégradé) relié aux bords, puis les trous de la couleur du fond (entre bras et corps)
  function detoure(c, trous = true) {
    const x = ctx(c), w = c.width, h = c.height, im = x.getImageData(0, 0, w, h), d = im.data, n = w * h;
    let transp = 0, nb = 0;
    for (let i = 0; i < w; i += 3) for (const y of [0, h - 1]) { nb++; if (d[(y * w + i) * 4 + 3] < 30) transp++; }
    if (transp > nb * .5) return c;              // déjà détourée
    const R = [], G = [], B = [];
    const echant = (i, j) => { const o = (j * w + i) * 4; R.push(d[o]); G.push(d[o + 1]); B.push(d[o + 2]); };
    for (let i = 0; i < w; i += 2) { echant(i, 0); echant(i, h - 1); }
    for (let j = 0; j < h; j += 2) { echant(0, j); echant(w - 1, j); }
    const med = a => a.sort((p, q) => p - q)[a.length >> 1], fond = [med(R), med(G), med(B)];
    const dist = (o, c3) => Math.abs(d[o] - c3[0]) + Math.abs(d[o + 1] - c3[1]) + Math.abs(d[o + 2] - c3[2]);
    const dpx = (a, b) => Math.abs(d[a] - d[b]) + Math.abs(d[a + 1] - d[b + 1]) + Math.abs(d[a + 2] - d[b + 2]);
    const vu = new Uint8Array(n), pile = new Int32Array(n); let sp = 0;
    const pousse = p => { if (!vu[p] && dist(p * 4, fond) < 110) { vu[p] = 1; pile[sp++] = p; } };
    for (let i = 0; i < w; i++) { pousse(i); pousse((h - 1) * w + i); }
    for (let j = 0; j < h; j++) { pousse(j * w); pousse(j * w + w - 1); }
    while (sp) {                                   // remplissage : on avance tant que la couleur change doucement
      const p = pile[--sp], px = p % w, py = (p - px) / w;
      for (const q of [px > 0 ? p - 1 : -1, px < w - 1 ? p + 1 : -1, py > 0 ? p - w : -1, py < h - 1 ? p + w : -1]) {
        if (q < 0 || vu[q]) continue;
        if (dpx(p * 4, q * 4) < 22 && dist(q * 4, fond) < 110) { vu[q] = 1; pile[sp++] = q; }
      }
    }
    // trous fermés presque exactement de la couleur du fond (assez grands)
    const vu2 = new Uint8Array(n);
    if (trous) for (let p0 = 0; p0 < n; p0++) {
      if (vu[p0] || vu2[p0] || dist(p0 * 4, fond) >= 14) continue;
      const zone = [p0]; vu2[p0] = 1;
      for (let k = 0; k < zone.length; k++) {
        const p = zone[k], px = p % w, py = (p - px) / w;
        for (const q of [px > 0 ? p - 1 : -1, px < w - 1 ? p + 1 : -1, py > 0 ? p - w : -1, py < h - 1 ? p + w : -1])
          if (q >= 0 && !vu[q] && !vu2[q] && dist(q * 4, fond) < 14) { vu2[q] = 1; zone.push(q); }
      }
      if (zone.length > n * .0012) for (const p of zone) vu[p] = 1;
    }
    // bords adoucis : les pixels du personnage qui touchent le fond deviennent semi-transparents s'ils lui ressemblent
    for (let p = 0; p < n; p++) {
      const o = p * 4;
      if (vu[p]) { d[o + 3] = 0; continue; }
      const px = p % w, py = (p - px) / w;
      const bord = (px > 0 && vu[p - 1]) || (px < w - 1 && vu[p + 1]) || (py > 0 && vu[p - w]) || (py < h - 1 && vu[p + w]);
      if (bord) d[o + 3] = Math.round(255 * Math.min(1, dist(o, fond) / 120));
    }
    poussieres(d, w, h);
    x.putImageData(im, 0, 0);
    return c;
  }
  // enlève les petits îlots visibles détachés du personnage (bruit de compression JPEG, restes du fond) :
  // sinon ils faussent le cadrage des variantes. Les petits détails (boucle d'oreille…) restent : seuil relatif au plus grand.
  function poussieres(d, w, h) {
    const n = w * h, lab = new Int32Array(n), tailles = [0];
    for (let p0 = 0; p0 < n; p0++) {
      if (lab[p0] || d[p0 * 4 + 3] <= 40) continue;
      const id = tailles.length, pile = [p0]; lab[p0] = id; let a = 0;
      while (pile.length) {
        const p = pile.pop(), px = p % w; a++;
        for (const q of [px > 0 ? p - 1 : -1, px < w - 1 ? p + 1 : -1, p - w, p + w])
          if (q >= 0 && q < n && !lab[q] && d[q * 4 + 3] > 40) { lab[q] = id; pile.push(q); }
      }
      tailles.push(a);
    }
    const seuil = Math.max(30, Math.max(...tailles) * .001);
    for (let p = 0; p < n; p++) if (lab[p] && tailles[lab[p]] < seuil) d[p * 4 + 3] = 0;
  }
  function boite(c) {                              // rectangle englobant des pixels visibles
    const w = c.width, h = c.height, d = ctx(c).getImageData(0, 0, w, h).data;
    let x0 = w, y0 = h, x1 = -1, y1 = -1;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (d[(y * w + x) * 4 + 3] > 40) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    return x1 < 0 ? { x: 0, y: 0, w, h } : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
  }
  function decoupe(c, b) { const o = toile(b.w, b.h); o.getContext("2d").drawImage(c, b.x, b.y, b.w, b.h, 0, 0, b.w, b.h); return o; }
  // planche 2×2 : on cherche la colonne et la ligne vides (ou presque) près du milieu
  function grille(c) {
    const w = c.width, h = c.height, d = ctx(c).getImageData(0, 0, w, h).data;
    const col = new Float32Array(w), lig = new Float32Array(h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (d[(y * w + x) * 4 + 3] > 40) { col[x]++; lig[y]++; }
    // la coupure passe au milieu de la plus longue bande (presque) vide, pas au ras d'un personnage
    const creux = (a, n) => {
      const i0 = Math.round(n * .3), i1 = Math.round(n * .7); let m = Infinity;
      for (let i = i0; i < i1; i++) m = Math.min(m, a[i]);
      let best = n >> 1, lg = 0;
      for (let i = i0; i < i1;) {
        if (a[i] > m + 2) { i++; continue; }
        let j = i; while (j < i1 && a[j] <= m + 2) j++;
        if (j - i > lg) { lg = j - i; best = (i + j - 1) >> 1; }
        i = j;
      }
      return best;
    };
    const sx = creux(col, w), sy = creux(lig, h);
    const cases = { base: [0, 0, sx, sy], bouche: [sx, 0, w - sx, sy], yeux: [0, sy, sx, h - sy], surpris: [sx, sy, w - sx, h - sy] };
    const out = {};
    for (const k in cases) { const [x, y, cw, ch] = cases[k]; out[k] = decoupe(c, { x, y, w: cw, h: ch }); }
    return out;
  }

  // prépare une personnalité : calques (corps, têtes) et mesures
  function prepare(def) {
    let cases = {};
    if (def.planche) cases = grille(detoure(versToile(def.planche)));
    else for (const k of ["base", "bouche", "yeux", "surpris"]) if (def[k]) cases[k] = detoure(versToile(def[k]));
    if (!cases.base) throw new Error(`personnalité ${def.nom || "?"} : il manque l'image de base`);
    const bb = boite(cases.base); let base = decoupe(cases.base, bb);
    const k0 = Math.min(1, MAXH / base.height);
    if (k0 < 1) { const r = toile(base.width * k0, base.height * k0); r.getContext("2d").drawImage(base, 0, 0, r.width, r.height); base = r; }
    const w = base.width, h = base.height;
    // les variantes sont recalées sur la base (même hauteur, même centre, même haut)
    const imgs = { base };
    for (const k of ["bouche", "yeux", "surpris"]) {
      if (!cases[k]) continue;
      const b = boite(cases[k]), s = h / b.h, v = toile(w, h), x = v.getContext("2d");
      x.imageSmoothingQuality = "high";
      x.drawImage(cases[k], b.x, b.y, b.w, b.h, w / 2 - b.w * s / 2, 0, b.w * s, h);
      imgs[k] = v;
    }
    // le cou : la ligne la plus étroite sous le plus large de la tête
    const d = ctx(base).getImageData(0, 0, w, h).data, larg = new Float32Array(h), gauche = new Int32Array(h), droite = new Int32Array(h);
    for (let y = 0; y < h; y++) {
      let x0 = -1, x1 = -1;
      for (let x = 0; x < w; x++) if (d[(y * w + x) * 4 + 3] > 128) { if (x0 < 0) x0 = x; x1 = x; }
      larg[y] = x0 < 0 ? 0 : x1 - x0 + 1; gauche[y] = x0; droite[y] = x1;
    }
    const lisse = y => { let s = 0, n = 0; for (let i = Math.max(0, y - 3); i <= Math.min(h - 1, y + 3); i++) { s += larg[i]; n++; } return s / n; };
    let yMax = 0; for (let y = Math.round(h * .05); y < h * .55; y++) if (lisse(y) > lisse(yMax)) yMax = y;
    let cou = Math.round(h * .42); for (let y = yMax; y < h * .7; y++) if (lisse(y) < lisse(cou) || cou < yMax) cou = y;
    const cx = gauche[cou] >= 0 ? (gauche[cou] + droite[cou]) / 2 : w / 2, demi = Math.max(10, larg[cou] / 2);
    let sx = 0, sn = 0;                            // le milieu des pieds
    for (let y = Math.round(h * .92); y < h; y++) for (let x = 0; x < w; x++) if (d[(y * w + x) * 4 + 3] > 128) { sx += x; sn++; }
    const pieds = sn ? sx / sn : w / 2;
    // calques : corps sous le cou ; têtes au-dessus, avec une zone de fondu limitée au cou
    const ov = Math.round(h * .035);
    const corps = toile(w, h - cou); corps.getContext("2d").drawImage(base, 0, cou, w, h - cou, 0, 0, w, h - cou);
    // le masque est préparé à part : en « destination-in », chaque remplissage effacerait tout ce qui est hors de sa forme
    const masque = toile(w, cou + ov), mx = masque.getContext("2d");
    const gr = mx.createLinearGradient(0, cou, 0, cou + ov); gr.addColorStop(0, "rgba(0,0,0,1)"); gr.addColorStop(1, "rgba(0,0,0,0)");
    mx.fillStyle = "#000"; mx.fillRect(0, 0, w, cou);
    mx.fillStyle = gr; mx.fillRect(cx - demi * 1.3, cou, demi * 2.6, ov);
    const tetes = {};
    for (const k in imgs) {
      const t = toile(w, cou + ov), x = t.getContext("2d");
      x.drawImage(imgs[k], 0, 0, w, cou + ov, 0, 0, w, cou + ov);
      x.globalCompositeOperation = "destination-in";
      x.drawImage(masque, 0, 0);
      tetes[k] = t;
    }
    // mesures pour l'essayage : épaules (la ligne la plus large du haut du buste, bras compris), hanches, pieds
    const H2 = h - cou, ligne = y => ({ x0: gauche[y], x1: droite[y], w: larg[y] });
    let ye = cou + Math.round(H2 * .04);
    for (let y = ye; y < cou + H2 * .2; y++) if (larg[y] > larg[ye]) ye = y;
    const yh = Math.min(h - 1, cou + Math.round(H2 * .4));
    const cols = new Uint16Array(w);
    for (let y = Math.round(h * .93); y < h; y++) for (let x = 0; x < w; x++) if (d[(y * w + x) * 4 + 3] > 128) cols[x]++;
    let bouts = [];
    for (let x = 0; x < w;) {                      // les pieds : les bandes de colonnes occupées en bas de l'image
      if (!cols[x]) { x++; continue; }
      let j = x; while (j < w && (cols[j] || (j + 3 < w && (cols[j + 1] || cols[j + 2] || cols[j + 3])))) j++;
      bouts.push({ x0: x, x1: j - 1 }); x = j;
    }
    bouts.sort((p, q) => (q.x1 - q.x0) - (p.x1 - p.x0)); bouts = bouts.slice(0, 2).sort((p, q) => p.x0 - q.x0);
    if (bouts.length === 1) { const b0 = bouts[0], m = (b0.x0 + b0.x1) / 2; bouts = [{ x0: b0.x0, x1: m }, { x0: m, x1: b0.x1 }]; }
    const corpsM = { epaules: ligne(ye), yEpaules: ye, hanches: ligne(yh), yHanches: yh, pieds: bouts };
    return { nom: def.nom || "", w, h, cou: { x: cx, y: cou }, pieds, demiCou: demi, corps, tetes, ratio: w / h, corpsM };
  }

  /* ------------------------------------------------------------ essayage
     le vêtement du jour posé sur la personnalité, comme sur une poupée à habiller : seulement si la photo le montre seul
     sur un fond uni (sinon on découperait aussi le mannequin ou le décor) */
  const ESSAI = { haut: 1, veste: 1, robe: 1, ensemble: 1, bas: 1, chaussures: 1 };
  function composantes(d, w, h) {                  // les morceaux visibles, du plus grand au plus petit
    const lab = new Int32Array(w * h).fill(-1), out = [], pile = [];
    for (let p0 = 0; p0 < w * h; p0++) {
      if (lab[p0] >= 0 || d[p0 * 4 + 3] <= 40) continue;
      const c = { n: 0, x0: w, y0: h, x1: 0, y1: 0, id: out.length }; lab[p0] = c.id; pile.push(p0);
      while (pile.length) {
        const p = pile.pop(), x = p % w, y = (p - x) / w; c.n++;
        if (x < c.x0) c.x0 = x; if (x > c.x1) c.x1 = x; if (y < c.y0) c.y0 = y; if (y > c.y1) c.y1 = y;
        for (const q of [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, y > 0 ? p - w : -1, y < h - 1 ? p + w : -1])
          if (q >= 0 && lab[q] < 0 && d[q * 4 + 3] > 40) { lab[q] = c.id; pile.push(q); }
      }
      out.push(c);
    }
    return { liste: out.sort((p, q) => q.n - p.n), lab };
  }
  function autocollant(c, lab, comp, w) {          // le morceau seul, entouré d'un liseré blanc (style autocollant)
    const bw = comp.x1 - comp.x0 + 1, bh = comp.y1 - comp.y0 + 1, r = Math.max(3, Math.round(Math.max(bw, bh) * .018));
    const seul = toile(bw, bh), sx = ctx(seul), src = ctx(c).getImageData(comp.x0, comp.y0, bw, bh), sd = src.data;
    for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) if (lab[(y + comp.y0) * w + x + comp.x0] !== comp.id) sd[(y * bw + x) * 4 + 3] = 0;
    sx.putImageData(src, 0, 0);
    const blanc = toile(bw, bh), bx = blanc.getContext("2d");
    bx.drawImage(seul, 0, 0); bx.globalCompositeOperation = "source-in"; bx.fillStyle = "#fff"; bx.fillRect(0, 0, bw, bh);
    const o = toile(bw + 2 * r, bh + 2 * r), ox = o.getContext("2d");
    for (let i = 0; i < 24; i++) { const a = i / 24 * 2 * Math.PI; for (const rr of [r, r * .5]) ox.drawImage(blanc, r + Math.cos(a) * rr, r + Math.sin(a) * rr); }
    ox.drawImage(seul, r, r);
    return { c: o, w: bw, h: bh, r };
  }
  // quelqu'un le porte (mannequin sans tête, photo de dos…) : de la peau en petites zones (visage, cou, bras, mains)
  // ou, sous un haut, deux jambes qui dépassent. Un vêtement couleur peau est une seule grande zone : on le garde.
  function porte(d, w, lab, b, type) {
    let n = 0, peau = 0;
    for (let y = b.y0; y <= b.y1; y++) for (let x = b.x0; x <= b.x1; x++) {
      const p = y * w + x, o = p * 4;
      if (lab[p] !== b.id || d[o + 3] < 128) continue;
      n++;
      const R = d[o], G = d[o + 1], B = d[o + 2], Y = .299 * R + .587 * G + .114 * B;
      const cb = 128 - .1687 * R - .3313 * G + .5 * B, cr = 128 + .5 * R - .4187 * G - .0813 * B;
      if (cr >= 136 && cr <= 173 && cb >= 77 && cb <= 127 && R > 1.15 * G && Y > 45) peau++;
    }
    const fp = peau / Math.max(1, n);
    vetement.raison = `peau ${(100 * fp).toFixed(1)} %`;
    if (fp > .012 && fp < .5) return true;
    if (type === "bas" || type === "ensemble") return false;
    const bw = b.x1 - b.x0 + 1, y = b.y1 - Math.round((b.y1 - b.y0) * .04), runs = [];
    for (let x = b.x0; x <= b.x1;) {               // le bas de la silhouette : deux bandes étroites bien séparées = des jambes
      if (lab[y * w + x] !== b.id) { x++; continue; }
      let j = x; while (j <= b.x1 && lab[y * w + j] === b.id) j++;
      if (j - x > bw * .02) runs.push([x, j]); x = j;
    }
    const jambes = runs.length === 2 && runs.every(([a, z]) => z - a < bw * .3) && runs[1][0] - runs[0][1] > bw * .08;
    if (jambes) vetement.raison += ", jambes";
    return jambes;
  }
  function vetement(img, type) {
    vetement.raison = "";
    if (!img || !img.naturalWidth || !ESSAI[type]) return null;
    const k = Math.min(1, 640 / Math.max(img.naturalWidth, img.naturalHeight));
    const c = detoure(versToile(img, k), false), w = c.width, h = c.height, d = ctx(c).getImageData(0, 0, w, h).data;
    // fond uni, et le produit entier dans le cadre : aucun des quatre bords ne doit être touché
    // (un mannequin coupé au menton ou aux genoux touche le bord ; un vrai packshot a de la marge)
    const bord = (n, px) => { let v = 0, k = 0; for (let i = 0; i < n; i += 2) { k++; if (d[px(i) * 4 + 3] < 30) v++; } return v / k; };
    const bords = [bord(w, i => i), bord(w, i => (h - 1) * w + i), bord(h, j => j * w), bord(h, j => j * w + w - 1)];
    if (Math.min(...bords) < .97) { vetement.raison = "touche le bord"; return null; }
    const { liste, lab } = composantes(d, w, h), tot = liste.reduce((s, c2) => s + c2.n, 0);
    if (!liste.length || tot < w * h * .1) return null;   // presque tout est parti : vêtement de la couleur du fond
    let pieces;
    if (type === "chaussures") {                   // une paire (deux morceaux) ou une seule chaussure
      const gros = liste.filter(c2 => c2.n >= tot * .25);
      if (gros.length === 2) pieces = gros.sort((p, q) => p.x0 - q.x0);
      else if (liste[0].n >= tot * .8) pieces = [liste[0]];
      else return null;
    } else {
      if (liste[0].n < tot * .88) return null;     // plusieurs objets (lot, gants…) : pas d'essayage
      const b = liste[0], ar = (b.x1 - b.x0 + 1) / (b.y1 - b.y0 + 1);
      if (type === "bas" ? ar > 1.1 : ar < .35 || ar > 2.2) return null;   // forme improbable pour ce type
      if (porte(d, w, lab, b, type)) return null;
      pieces = [b];
    }
    return { type, pieces: pieces.map(p => autocollant(c, lab, p, w)), places: new Map() };
  }
  // où poser chaque morceau sur une personnalité (coordonnées de son image : x, y du haut-gauche, largeur, hauteur, miroir)
  function place(M, V) {
    if (V.places.has(M)) return V.places.get(M);
    const C = M.corpsM, H2 = M.h - M.cou.y, out = [];
    const ep = C.epaules, cx = (M.cou.x + (ep.x0 + ep.x1) / 2) / 2;
    if (V.type === "chaussures") {
      C.pieds.forEach((f, i) => {
        const P = V.pieces[V.pieces.length === 2 ? i : 0], fw = f.x1 - f.x0 + 1;
        let s = fw * 1.4 / P.w; s = Math.min(s, M.h * .1 / P.h);
        out.push({ P, x: (f.x0 + f.x1) / 2 - P.w * s / 2, y: M.h + M.h * .006 - P.h * s, s, miroir: V.pieces.length === 1 && i === 0 });
      });
    } else if (V.type === "bas") {
      const P = V.pieces[0], top = C.yHanches - H2 * .05, bas = M.h * .965;
      let s = (bas - top) / P.h; s = Math.min(s, (C.hanches.w || ep.w) * 1.25 / P.w);
      out.push({ P, x: (M.pieds + cx) / 2 - P.w * s / 2, y: top, s });
    } else {
      // en largeur, des épaules aux bras ; en hauteur, jusqu'aux hanches (veste, robe : plus bas). Les personnages
      // caricaturés ont souvent un buste court : on étire un peu en largeur (1,3 fois au plus) plutôt que de laisser dépasser
      const P = V.pieces[0], top = M.cou.y - H2 * .03;
      const lg = { haut: .5, veste: .62, robe: .8, ensemble: .95 }[V.type];
      let s = ep.w * 1.08 / P.w; s = Math.min(s, H2 * lg / P.h);
      const sx = Math.min(ep.w * 1.08 / P.w, s * 1.3);
      out.push({ P, x: cx - P.w * sx / 2, y: top, s, sx });
    }
    V.places.set(M, out);
    return out;
  }
  // o.habit = { V, p } : p de 0 à 1, le vêtement apparaît en grossissant (petit rebond)
  function poseHabit(g, M, o) {
    const { V } = o.habit, p = Math.max(0, Math.min(1, o.habit.p ?? 1));
    if (!V || p <= 0) return null;
    const z = p < 1 ? 1 + 2.7 * Math.pow(p - 1, 3) + 1.7 * Math.pow(p - 1, 2) : 1;   // rebond (comme eBack)
    let box = null;
    g.save(); g.globalAlpha *= Math.min(1, p * 3);
    g.shadowColor = "rgba(30,10,40,.28)"; g.shadowBlur = 14; g.shadowOffsetY = 6;
    for (const q of place(M, V)) {
      const sx = q.sx || q.s, w = q.P.w * sx, h = q.P.h * q.s, r = q.P.r * q.s, mx = q.x + w / 2 - M.pieds, my = q.y + h / 2 - M.h;
      g.save(); g.translate(mx, my); g.scale((q.miroir ? -1 : 1) * z, z);
      g.drawImage(q.P.c, -w / 2 - r * sx / q.s, -h / 2 - r, w + 2 * r * sx / q.s, h + 2 * r);
      g.restore();
      const m = g.getTransform(), cx = m.a * mx + m.c * my + m.e, cy = m.b * mx + m.d * my + m.f;
      const sw = Math.hypot(m.a, m.b) * w;
      box = box ? { x: (box.x + cx) / 2, y: (box.y + cy) / 2, w: Math.max(box.w, sw) } : { x: cx, y: cy, w: sw };
    }
    g.restore();
    return box;
  }

  /* dessin : o = { x, y : pieds à l'écran ; h : hauteur en px ; flip ; sx, sy : écrasement ; rot : inclinaison autour des pieds ;
                    tete : inclinaison de la tête ; teteY : décalage de la tête (px écran) ; expr : base | bouche | yeux | surpris ;
                    alpha ; ombre ; habit : { V, p } (essayage) }. Renvoie la place du vêtement à l'écran, s'il y en a un. */
  function dessine(g, M, o) {
    const k = o.h / M.h, expr = M.tetes[o.expr] ? o.expr : "base";
    g.save(); g.translate(o.x, o.y);
    if (o.alpha != null) g.globalAlpha = o.alpha;
    if (o.ombre !== false) { g.save(); g.scale(1, .2); g.beginPath(); g.arc(0, 0, M.w * k * .34 * (o.ombre || 1), 0, 7); g.fillStyle = "rgba(0,0,0,.22)"; g.fill(); g.restore(); }
    g.rotate(o.rot || 0); g.scale((o.flip || 1) * (o.sx || 1) * k, (o.sy || 1) * k);
    g.imageSmoothingQuality = "high";
    g.drawImage(M.corps, -M.pieds, -M.h + M.cou.y);
    const essai = o.habit ? poseHabit(g, M, o) : null;
    g.translate(M.cou.x - M.pieds, -M.h + M.cou.y + (o.teteY || 0) / k);
    g.rotate(o.tete || 0);
    g.drawImage(M.tetes[expr], -M.cou.x, -M.cou.y);
    g.restore();
    return essai;
  }
  // le haut de la tête à l'écran (pour accrocher les bulles)
  function haut(M, o) { return { x: o.x + (M.cou.x - M.pieds) * o.h / M.h * (o.flip || 1), y: o.y - o.h * (o.sy || 1) }; }

  return { prepare, dessine, haut, vetement };
})();

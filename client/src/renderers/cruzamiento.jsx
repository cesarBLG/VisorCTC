import { q, qs, qa } from './q';

// Pieces of each of the crossing's two tracks, as generate_crossing draws
// them. Track 0 (Conexiones index 0, ports p1/p3) runs along the symbol's x
// axis, track 1 (index 1, ports p2/p4) along its diagonal; t5, the centre,
// belongs to both. "chapas" are bare paths, "tramos" are track groups (track,
// bar_up/down, me_up/down, bv) and "desliz" the bars along each side of the
// track across the centre.
export const VIAS_CRUZAMIENTO = [
  { chapas: ['tA1', 'tA2'], tramos: ['tB1', 'tB2', 'tC1', 'tC2', 'p1', 'p3'], desliz: ['deslizRpos', 'deslizLpos'] },
  { chapas: ['tA3', 'tA4'], tramos: ['tB3', 'tB4', 'tC3', 'tC4', 'p2', 'p4'], desliz: ['deslizRneg', 'deslizLneg'] },
];
// Bars at the four corners between the tracks: with the bar_up/down of every
// tramo they outline the whole crossing (prenormalización).
const ESQUINAS = ['desliz1', 'desliz2', 'desliz3', 'desliz4'];

const colorDesliz = (v) => {
  switch (v ?? 0) {
    case 1: return '#0f0';
    case 2: return '#00f';
  }
  return null;
};

// RemotaCVX (enclavamiento, cruzamiento::get_estado_remota). CVX_DIR is the
// track taken through the crossing (the occupied one, else the route's):
// 1 track 0, 2 track 1.
export const renderCruzamiento = (el, state, isBlinking) => {
  const est = state[`${el.Estación}:${el.Id},6`] ?? {};
  const comp = el.Componente;

  let color = '#f00';
  switch (est.CVX_EST ?? 3) {
    case 0: color = '#ff0'; break;
    case 1: color = '#0f0'; break;
    case 2: color = '#00f'; break;
  }
  const visible = isBlinking || (est.CVX_DAT ?? 0) == 1;
  const dir = est.CVX_DIR ?? 0;
  const prenormalizado = (est.CVX_CEJES_PREN ?? 0) == 1 && isBlinking;
  const me = (est.CVX_ME ?? 0) == 1;
  const desliz = [colorDesliz(est.CVX_DES_N), colorDesliz(est.CVX_DES_I)];
  // Falta de gálibo: the centre and the A and B pieces of both tracks in red.
  const galibo = (est.CVX_GAL ?? 0) == 1;

  const pintar = (t, col) => {
    if (!t) return;
    t.style.fill = visible ? col : 'transparent';
    t.style.stroke = t.style.fill;
    t.style.strokeWidth = 0.2;
  };
  const barra = (t, col) => {
    if (!t) return;
    t.style.visibility = col ? 'visible' : 'hidden';
    if (col) {
      t.style.fill = col;
      t.style.stroke = col;
    }
  };

  pintar(q(comp, 't5'), galibo ? '#f00' : color);
  VIAS_CRUZAMIENTO.forEach((via, k) => {
    // The track the route (reserved or occupied) does not take stays free,
    // without the pieces next to the heart: the route's track crosses it.
    const otra = dir !== 0 && dir !== k + 1;
    const col = otra ? '#ff0' : color;
    // A tramo's bars show the deslizamiento of its track, or else blink
    // with the rest of the outline while prenormalizado.
    const colBarra = desliz[k] ?? (prenormalizado ? '#ff0' : null);
    for (const label of via.chapas) {
      const t = q(comp, label);
      pintar(t, galibo ? '#f00' : col);
      if (t) t.style.visibility = otra && !galibo ? 'hidden' : 'visible';
    }
    for (const label of via.tramos) {
      const t = q(comp, label);
      if (!t) continue;
      pintar(q(t, 'track'), galibo && label.startsWith('tB') ? '#f00' : col);
      barra(q(t, 'bar_up'), colBarra);
      barra(q(t, 'bar_down'), colBarra);
      for (const m of ['me_up', 'me_down']) {
        const p = q(t, m);
        if (p) p.style.visibility = me ? 'visible' : 'hidden';
      }
    }
    for (const label of via.desliz) barra(q(comp, label), desliz[k]);
  });
  for (const label of ESQUINAS) barra(q(comp, label), prenormalizado ? '#ff0' : null);

  const gMe = q(comp, 'me');
  if (gMe) gMe.style.visibility = me ? 'visible' : 'hidden';
  // The corners' "bv" group and every tramo's own.
  for (const bv of qa(comp, '[inkscape\\:label="bv"]')) {
    bv.style.visibility = (est.CVX_BV ?? 0) == 1 ? 'visible' : 'hidden';
  }
  const av = q(comp, 'averia');
  if (av) av.style.visibility = ((est.CVX_CEJES_AV ?? 0) == 1 && isBlinking) ? 'visible' : 'hidden';

  const nom = q(comp, 'nombre');
  if (nom) {
    qs(nom, 'tspan').style.fill = '#ff0';
    const fondo = q(comp, 'fondo_nombre');
    if (fondo) fondo.style.fill = '#000';
  }
};

import { q, qs } from './q';
export const renderAguja = (el, state, isBlinking) => {
  const est = state[`${el.Estación}:${el.Id},8`] ?? {};
  const comp = el.Componente;

  let color_ocup = '#f00';
  switch (est.AG_EST ?? 3) {
    case 0: color_ocup = '#ff0'; break;
    case 1: color_ocup = '#0f0'; break;
    case 2: color_ocup = '#00f'; break;
  }

  const t1 = q(comp, 't1');
  if (t1) {
    switch (est.AG_ENC) {
      case 0:
        t1.style.fill = '#ffffff';
        t1.style.visibility = 'visible';
        break;
      case 1:
        t1.style.fill = '#0000ff';
        t1.style.visibility = 'visible';
        break;
      case 2:
        t1.style.fill = '#ffffff';
        t1.style.visibility = isBlinking ? 'visible' : 'hidden';
        break;
    }
    const t2 = q(comp, 't2');
    const t2R = q(comp, 't2R');
    const t2L = q(comp, 't2L');
    t2.style.fill = color_ocup;
    t2R.style.fill = est.AG_DIR === 2 ? '#fff' : color_ocup;
    t2L.style.fill = est.AG_DIR === 1 ? '#fff' : color_ocup;
    t2.style.stroke = t2.style.fill;
    t2.style.strokeWidth = 0.2;
    t2R.style.stroke = t2R.style.fill;
    t2R.style.strokeWidth = 0.2;
    t2L.style.stroke = t2L.style.fill;
    t2L.style.strokeWidth = 0.2;
    t2.style.visibility = est.AG_COMP > 2 || isBlinking ? 'visible' : 'hidden';
    t2R.style.visibility = ((est.AG_COMP === 0 || est.AG_COMP === 1) && isBlinking) || est.AG_COMP === 3 ? 'visible' : 'hidden';
    t2L.style.visibility = ((est.AG_COMP === 0 || est.AG_COMP === 2) && isBlinking) || est.AG_COMP === 4 ? 'visible' : 'hidden';
  } else {
    let col = '#ff0';
    let blink = false;
    switch (est.AG_ENC) {
      case 0:
        col = '#fff';
        blink = false;
        break;
      case 1:
        col = '#00f';
        blink = false;
        break;
      case 2:
        col = '#fff';
        blink = true;
        break;
    }
    const t2 = q(comp, 't2');
    const t2R = q(comp, 't2R');
    if (est.AG_COMP < 3) blink = true;
    t2.style.visibility = !blink || isBlinking ? 'visible' : 'hidden';
    t2R.style.visibility = (!blink || isBlinking) && (est.AG_COMP === 0 || est.AG_COMP === 1 || est.AG_COMP === 3) ? 'visible' : 'hidden';
    t2.style.fill = col;
    t2R.style.fill = col;
  }
  let bar_punta = null;
  let bar_normal = null;
  let bar_inv = null;
  switch (est.AG_DES_N ?? 0) {
    case 2:
      bar_normal = ['#00f', false];
      break;
    case 1:
      bar_normal = ['#0f0', false];
      break;
  }
  switch (est.AG_DES_I ?? 0) {
    case 2:
      bar_inv = ['#00f', false];
      break;
    case 1:
      bar_inv = ['#0f0', false];
      break;
  }
  if (bar_normal) bar_punta = bar_normal;
  if (bar_inv && (!bar_normal || est.AG_DES_I > est.AG_DES_N)) bar_punta = bar_inv;
  if (est.AG_EST === 1 || est.AG_EST === 2) {
    bar_punta = null;
    /*if (est.AG_DIR !== 2) */bar_normal = null;
    /*if (est.AG_DIR !== 1) */bar_inv = null;
  }
  if (bar_inv && bar_normal) {
    if (est.AG_COMP === 1 || est.AG_COMP === 3) bar_inv = null;
    if (est.AG_COMP === 2 || est.AG_COMP === 4) bar_punta = null;
  }

  function setDesliz(t, desliz) {
    if (!t) return;
    t.style.visibility = desliz && (!desliz[1] || isBlinking) ? 'visible' : 'hidden';
    if (desliz) {
      t.style.fill = desliz[0];
      t.style.stroke = desliz[0];
      t.style.strokeWidth = 2.5;
    }
  }
  function setRegularTrackState(t, color='#ff0', blink=false, desliz=null) {
    if (!t) return;
    q(t, 'track').style.fill = color;
    q(t, 'track').style.stroke = color;
    q(t, 'track').style.strokeWidth = 0.2;
    q(t, 'track').style.visibility = !blink || isBlinking ? 'visible' : 'hidden';
    setDesliz(q(t, 'bar_up'),desliz);
    setDesliz(q(t, 'bar_down'),desliz);
    q(t, 'me_up').style.visibility = (est.AG_ME ?? 0) == 1 ? 'visible' : 'hidden';
    q(t, 'me_down').style.visibility = (est.AG_ME ?? 0) == 1 ? 'visible' : 'hidden';
    const bia = q(t, 'bv');
    if (bia) bia.style.visibility = (est.AG_BIA ?? 0) == 1 ? 'visible' : 'hidden';
  }
  setRegularTrackState(q(comp, 't1a'), color_ocup, false, bar_punta);
  setRegularTrackState(q(comp, 't3R'), (est.AG_GAL === 1 && est.AG_COMP === 3) ? '#f00' : ((est.AG_DIR === 2 || (est.AG_EST === 0 && est.AG_COMP === 4)) ? '#fff' : color_ocup), est.AG_COMP === 0 && est.AG_COMP === 1, bar_normal);
  setRegularTrackState(q(comp, 't3Ra'), (est.AG_DIR === 2 || (est.AG_EST === 0 && est.AG_COMP === 4)) ? '#fff' : color_ocup, false, bar_normal)
  setRegularTrackState(q(comp, 't3L'), (est.AG_GAL === 1 && est.AG_COMP === 4) ? '#f00' : ((est.AG_DIR === 1 || (est.AG_EST === 0 && est.AG_COMP === 3)) ? '#fff' : color_ocup), est.AG_COMP === 0 || est.AG_COMP === 2, bar_inv)
  setRegularTrackState(q(comp, 't3La'), (est.AG_DIR === 1 || (est.AG_EST === 0 && est.AG_COMP === 3)) ? '#fff' : color_ocup, false, bar_inv)

  setDesliz(q(comp, 'deslizLneg0'), bar_punta);
  setDesliz(q(comp, 'deslizRpos0'), (!bar_inv || est.AG_COMP === 4) ? bar_punta : null)
  setDesliz(q(comp, 'deslizLneg1'), est.AG_COMP === 4 ? bar_inv : null)
  setDesliz(q(comp, 'deslizLpos'), bar_normal);
  setDesliz(q(comp, 'deslizRpos1'), est.AG_COMP === 3 ? bar_normal : null)
  setDesliz(q(comp, 'deslizRneg'), bar_inv);
  setDesliz(q(comp, 'deslizLneg2'), null);

  const nom = q(comp, 'nombre');
  if (nom) {
    qs(nom, 'tspan').style.fill = (est.AG_BA ?? 0) ? '#f00' : '#fff';
    q(comp, 'fondo_nombre').style.fill = '#000';
  }

  const bia = q(comp, 'bv');
  if (bia) {
    bia.style.visibility = (est.AG_BIA ?? 0) == 1 ? 'visible' : 'hidden';
    let bia2 = q(bia, 'bvLpos');
    if (bia2) bia2.style.visibility = (est.AG_BIA ?? 0) == 1 && (est.AG_COMP === 1 || est.AG_COMP === 3) ? 'visible' : 'hidden';
    bia2 = q(bia, 'bvRpos');
    if (bia2) bia2.style.visibility = (est.AG_BIA ?? 0) == 1 && (est.AG_COMP === 1 || est.AG_COMP === 3) ? 'visible' : 'hidden';
    bia2 = q(bia, 'bvLneg');
    if (bia2) bia2.style.visibility = (est.AG_BIA ?? 0) == 1 && (est.AG_COMP === 2 || est.AG_COMP === 4) ? 'visible' : 'hidden';
    bia2 = q(bia, 'bvRneg');
    if (bia2) bia2.style.visibility = (est.AG_BIA ?? 0) == 1 && (est.AG_COMP === 2 || est.AG_COMP === 4) ? 'visible' : 'hidden';
  }

  const me = q(comp, 'me');
  if (me) me.style.visibility = (est.AG_ME ?? 0) == 1 ? 'visible' : 'hidden';
};

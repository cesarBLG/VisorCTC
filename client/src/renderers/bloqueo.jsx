import { q, qs } from './q';
export const renderBloqueo = (el, state, isBlinking) => {
  const bloq = state[`${el.Estación}:${el.Id},14`] ?? {};
  let color_ent = '#ff0';
  let color_sal = '#ff0';
  let fondo_ent = '#000';
  let fondo_sal = '#000';
  let blink_ent = false;
  let blink_sal = false;

  if (bloq.BLQ_DAT ?? 0 == 1) {
    switch (bloq.BLQ_EST_SAL ?? 0) {
      case 0: color_sal = '#000'; break;
      case 1: color_sal = '#0f0'; break;
      case 2: color_sal = '#f00'; break;
      case 3: color_sal = '#0f0'; blink_sal = true; break;
      case 4: color_sal = '#f00'; blink_sal = true; break;
      case 5: color_sal = '#f00'; fondo_sal = '#fff'; blink_sal = true; break;
    }
  
    switch (bloq.BLQ_EST_ENT ?? 0) {
      case 0: color_ent = '#000'; break;
      case 1: color_ent = '#f00'; break;
      case 2: color_ent = '#f00'; blink_ent = true; break;
      case 3: color_ent = '#f00'; fondo_ent = '#fff'; blink_ent = true; break;
    }
  } else {
    color_ent = '#f00';
    color_sal = '#f00';
    blink_ent = blink_sal = true;
  }

  const comp = el.Componente;
  const princ = q(comp, 'principal')
  q(princ, 'flechaReceptor').style.fill = (isBlinking || !blink_ent) ? color_ent : 'transparent';
  q(princ, 'rectReceptor').style.fill = fondo_ent;
  q(princ, 'flechaEmisor').style.fill = (isBlinking || !blink_sal) ? color_sal : 'transparent';
  q(princ, 'rectEmisor').style.fill = fondo_sal;
  q(princ, 'me').style.visibility = (bloq.BLQ_ME ?? 0) === 1 ? 'visible' : 'hidden';
  const proh = q(comp, 'prohibir')
  if (proh) {
    q(proh, 'flechaReceptor').style.visibility = (bloq.BLQ_PROHI_ENT ?? 0) === 1 ? 'visible' : 'hidden';
    q(proh, 'rectReceptor').style.visibility = (bloq.BLQ_PROHI_ENT ?? 0) === 1 ? 'visible' : 'hidden';
    q(proh, 'flechaEmisor').style.visibility = (bloq.BLQ_PROHI_SAL ?? 0) === 1 ? 'visible' : 'hidden';
    q(proh, 'rectEmisor').style.visibility = (bloq.BLQ_PROHI_SAL ?? 0) === 1 ? 'visible' : 'hidden';
  }
  const csbCol = q(comp, 'csbColateral');
  if (csbCol) csbCol.style.visibility = (bloq.BLQ_CSB ?? 0) === 2 ? 'visible' : 'hidden';
  const csb = q(comp, 'csbPropio');
  if (csb) csb.style.visibility = (bloq.BLQ_CSB ?? 0) === 1 ? 'visible' : 'hidden';
  const actc = qs(q(comp, 'actc'), 'tspan');
  if (actc) {
    actc.style.visibility = (bloq.BLQ_ACTC ?? 0) === 0 ? 'hidden' : 'visible';
    actc.style.fill = bloq.BLQ_ACTC === 1 ? '#0f0' : '#f00';
  }
};

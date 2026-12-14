import { q, qs } from './q';
// Pantalla virtual (ERTMS marker board), from the remota's PV element
// (NAS 831 tipo 3) and drawn as in NAS 816 5.4.3:
//   sin datos: rojo intermitente; PV_IND 0 rojo (cerrada), 1 azul (abierta),
//   2 blanco. PV_CS_IND is not displayed.
export const renderPantalla = (el, state, isBlinking) => {
  const pv = state[`${el.Estación}:${el.Id},3`] ?? {};
  let color = '#f00';
  let blink = false;
  if ((pv.PV_DAT ?? 0) === 0) {
    blink = true;
  } else {
    switch (pv.PV_IND ?? 0) {
      case 1: color = '#00f'; break;
      case 2: color = '#fff'; break;
    }
  }
  const comp = el.Componente;
  const me = q(comp, 'me');
  if (me) me.style.visibility = 'hidden';
  const s = q(comp, 'pv');
  if (s) {
    s.style.visibility = isBlinking || !blink ? 'visible' : 'hidden';
    s.style.fill = color;
    s.style.stroke = color;
    s.style.strokeWidth = 0.2;
  }
  const nombre = qs(q(comp, 'nombre'), 'tspan');
  if (nombre) nombre.style.fill = '#ff0';
  const fondo = q(comp, 'fondo_nombre');
  if (fondo) fondo.style.fill = '#000';
};

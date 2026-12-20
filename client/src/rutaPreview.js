// Route preview: while a route mando is half typed ("MANDO DEP SEÑAL"), the
// possible destinations get a frame, and hovering one paints its route.
import { q } from './renderers/q';
import { VIAS_CRUZAMIENTO } from './renderers/cruzamiento';

const SVG_NS = 'http://www.w3.org/2000/svg';

// Route mandos (as the interlocking names them, see rutas.js) and their
// preview colour: maniobras blue, itinerarios and rebases green.
const MANDO_RUTA = /^(I|A\d?|ER(A\d?)?|[RM](A\d?)?)$/;
const colorMando = (mando) => (mando[0] === 'M' ? '#00f' : '#0f0');

// { mando, color, inicio: "DEP:SEÑAL" } when the command is exactly a route
// mando and its start signal, otherwise null. ("MA DEP X" is also the aguja
// mando: X is then no route start, so nothing is found for it.)
export function parseRutaPendiente(cmdText) {
  const tokens = String(cmdText ?? '').trim().split(/\s+/);
  if (tokens.length !== 3 || !MANDO_RUTA.test(tokens[0])) return null;
  return { mando: tokens[0], color: colorMando(tokens[0]), inicio: `${tokens[1]}:${tokens[2]}` };
}

// "MANDO,DEP:SEÑAL" -> routes, keeping the first route to each destination
// (two routes with the same mando, start and destination cannot be told apart).
export function indexarRutas(rutas) {
  const index = {};
  for (const ruta of rutas) {
    if (!ruta.Mando) continue;
    const key = `${ruta.Mando},${ruta.Inicio}`;
    const list = (index[key] ??= []);
    if (!list.some((r) => r.Destino === ruta.Destino)) list.push(ruta);
  }
  return index;
}

// SVG groups of a destination: a signal or a Destino (colateral, final de vía).
export function elementosDestino(elements, ruta) {
  const layers = ruta.TipoDestino === 'Señal' ? ['Señal', 'Pantallas', 'Destino'] : ['Destino', 'Señal', 'Pantallas'];
  for (const layer of layers) {
    const comps = elements[`${ruta.Destino},${layer}`];
    if (comps?.length) return comps;
  }
  return [];
}

// Draws a frame around a destination element; returns a function that
// removes it. For a signal only its symbol ("objeto") is framed, not its
// labels: the frame goes inside that group, so it follows its transform.
export function enmarcar(el, color) {
  const g = ((el.Tipo === 'Señal' || el.Tipo === 'Pantallas') && q(el.Componente, 'objeto')) || el.Componente;
  const bbox = g.getBBox();
  const pad = 3;
  const rect = document.createElementNS(SVG_NS, 'rect');
  rect.setAttribute('x', bbox.x - pad);
  rect.setAttribute('y', bbox.y - pad);
  rect.setAttribute('width', bbox.width + 2 * pad);
  rect.setAttribute('height', bbox.height + 2 * pad);
  rect.setAttribute('fill', 'none');
  rect.setAttribute('stroke', color);
  rect.setAttribute('stroke-width', '2');
  rect.setAttribute('vector-effect', 'non-scaling-stroke');
  rect.style.pointerEvents = 'none';
  g.appendChild(rect);
  return () => rect.remove();
}

function pintarTramo(t, color) {
  const track = t && q(t, 'track');
  if (!track) return;
  track.style.fill = color;
  track.style.stroke = color;
  track.style.visibility = 'visible';
}

function pintarAguja(comp, rama, color) {
  pintarTramo(q(comp, 't1a'), color);
  const lado = rama === 1 ? 'L' : 'R';
  pintarTramo(q(comp, `t3${lado}`), color);
  pintarTramo(q(comp, `t3${lado}a`), color);
  // Blades: only in the detailed aguja (with t1), where they show occupation.
  if (q(comp, 't1')) {
    for (const label of ['t2', `t2${lado}`]) {
      const t = q(comp, label);
      if (!t) continue;
      t.style.fill = color;
      t.style.stroke = color;
      t.style.visibility = 'visible';
    }
  }
}

function pintarPieza(t, color) {
  if (!t) return;
  t.style.fill = color;
  t.style.stroke = color;
  t.style.visibility = 'visible';
}

// The centre and the track the route crosses (an unknown track: the centre only).
function pintarCruzamiento(comp, rama, color) {
  pintarPieza(q(comp, 't5'), color);
  const via = VIAS_CRUZAMIENTO[rama];
  if (!via) return;
  for (const label of via.chapas) pintarPieza(q(comp, label), color);
  for (const label of via.tramos) pintarTramo(q(comp, label), color);
}

// Paints the sections of a route over the normal state colours. Called after
// every render while a destination is hovered; the next normal render
// restores the real colours.
export function pintarRuta(elements, ruta, color) {
  for (const sec of ruta.Secciones) {
    const agujas = elements[`${sec.Id},Aguja`];
    if (agujas?.length) {
      for (const el of agujas) pintarAguja(el.Componente, sec.Rama, color);
      continue;
    }
    const cruces = elements[`${sec.Id},Cruzamientos`];
    if (cruces?.length) {
      for (const el of cruces) pintarCruzamiento(el.Componente, sec.Rama, color);
      continue;
    }
    const cvs = elements[`${sec.Id},CV`] ?? elements[`${sec.CV},CV`] ?? [];
    for (const el of cvs) pintarTramo(el.Componente, color);
  }
}

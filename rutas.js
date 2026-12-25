// ---- Rutas (itinerarios, rebases y maniobras) ----
// Expands every route of the ENCE topology configs into the list of sections
// it reserves, so the client can preview them before completing a mando.
// The path is deduced as the interlocking does (ruta.cpp): from the section
// after the start signal, following its Lado, until SecciónFin. Agujas listed
// in PosiciónAparatos take the given output pin ([par, impar]); any other
// section continues through its only output (or the same pin, for crossings).
//
// Does not modify the configs (numerador.js normalizes them in place, so this
// accepts both the raw and the normalized forms).

const oppLado = (lado) => (lado === "Impar" ? "Par" : lado === "Par" ? "Impar" : lado);
const normalizeId = (id, dep) => (String(id).includes(":") ? String(id) : `${dep}:${id}`);
const conexionId = (c, dep) => normalizeId(typeof c === "string" ? c : c.Id, dep);

// Mando that sets up a route, as the interlocking names it (ruta::get_id_tipo):
// I / ER (ERTMS) / R / M, plus "A" for an alternative route and its number
// when > 0: A, A1, ... A4 (itinerarios), ERA, ERA1, ..., RA, RA1, ..., MA, MA1, ...
function mandoRuta(ruta) {
  const alternativo = ruta.Alternativo ?? null;
  let mando;
  if (ruta.Tipo === "Itinerario") mando = ruta.ERTMS ? "ER" : (alternativo === null ? "I" : "");
  else if (ruta.Tipo === "Maniobra") mando = "M";
  else if (ruta.Tipo === "Rebase") mando = "R";
  else return null;
  if (alternativo !== null) mando += alternativo > 0 ? `A${alternativo}` : "A";
  return mando;
}

// Command of a route of calcularRutas, as an operator writes it:
// "I BS E2 AR2" (the destination's dependencia only when it differs).
export function comandoRuta(r) {
  const [dep, inicio] = r.Inicio.split(":");
  const [depDestino, destino] = r.Destino.split(":");
  return [r.Mando, dep, inicio, ...(depDestino !== dep ? [depDestino] : []), destino].join(" ");
}

// Max sections per route: guards against loops in a malformed topology.
const MAX_SECCIONES = 200;

export default function calcularRutas(topologyJsons) {
  // full section id -> { Tipo, Lado, CV, Conexiones: { Par: [{Id, InvertirParidad}], Impar: [...] } }
  const secciones = {};
  const definir = (dep, id, sec, controlada) => {
    const fullId = normalizeId(id, dep);
    // A controlled dependencia's definition wins over the copy in a neighbour ENCE.
    if (secciones[fullId] && (secciones[fullId].controlada || !controlada)) return;
    let conexiones = sec.Conexiones;
    if (sec.Tipo === "Aguja" && !conexiones) {
      conexiones = {
        [sec.Lado]: sec.SeccionesTalón ?? [],
        [oppLado(sec.Lado)]: sec.SecciónPunta ? [sec.SecciónPunta] : [],
      };
    }
    const norm = {};
    for (const lado of ["Par", "Impar"]) {
      norm[lado] = (conexiones?.[lado] ?? []).map((c) =>
        c ? { Id: conexionId(c, dep), InvertirParidad: !!c.InvertirParidad } : null);
    }
    secciones[fullId] = {
      Id: fullId,
      Tipo: sec.Tipo ?? "Lineal",
      Lado: sec.Lado,
      CV: sec.CV ? normalizeId(sec.CV, dep) : fullId,
      Conexiones: norm,
      controlada,
    };
  };
  for (const json of topologyJsons) {
    for (const [dep, dependencia] of Object.entries(json.Dependencias ?? {})) {
      for (const [id, sec] of Object.entries(dependencia.Secciones ?? {})) {
        definir(dep, id, sec, dependencia.Controlada !== false);
      }
    }
  }

  const rutas = [];
  for (const json of topologyJsons) {
    for (const [dep, dependencia] of Object.entries(json.Dependencias ?? {})) {
      if (dependencia.Controlada === false) continue;
      for (const ruta of dependencia.Rutas ?? []) {
        const señal = dependencia.Señales?.[ruta.Inicio];
        if (!señal || ruta.Destino === undefined) continue;
        const destino = dependencia.DestinosRuta?.[ruta.Destino];
        rutas.push({
          Tipo: ruta.Tipo,
          Mando: mandoRuta(ruta),
          Inicio: normalizeId(ruta.Inicio, dep),
          Destino: normalizeId(ruta.Destino, dep),
          TipoDestino: destino?.Tipo ?? null,
          Secciones: ruta.SecciónFin ? recorrido(secciones, dep, señal, ruta) : [],
        });
      }
    }
  }
  return rutas;
}

// Sections from the start signal to SecciónFin (both included), each as
// { Id, CV, Tipo } plus, for agujas, Rama: 0 normal / 1 invertida, and for
// cruzamientos, Rama: the track crossed (0 / 1, as in its Conexiones).
function recorrido(secciones, dep, señal, ruta) {
  const posiciones = {};
  for (const [id, pos] of Object.entries(ruta.PosiciónAparatos ?? {})) {
    posiciones[normalizeId(id, dep)] = pos;
  }
  const fin = normalizeId(ruta.SecciónFin, dep);
  const result = [];
  let dir = señal.Lado;
  let prv = null;
  let id = normalizeId(señal.Sección, dep);
  while (id && result.length < MAX_SECCIONES) {
    const sec = secciones[id];
    if (!sec) break;
    const entrada = sec.Conexiones[oppLado(dir)];
    const salida = sec.Conexiones[dir];
    // Input pin: the signal's pin for the first section, otherwise where we came from.
    let pinIn = prv === null ? (señal.Pin ?? 0) : entrada.findIndex((c) => c?.Id === prv);
    if (pinIn < 0 && entrada.length === 1) pinIn = 0;
    let pinOut;
    const pos = posiciones[id];
    if (pos) pinOut = pos[dir === "Par" ? 0 : 1];
    else if (salida.length === 1) pinOut = 0;
    else if (sec.Tipo === "Cruzamiento") pinOut = pinIn;
    else pinOut = 0;

    const item = { Id: id, CV: sec.CV, Tipo: sec.Tipo };
    if (sec.Tipo === "Aguja") {
      // Talón side: the output pin when entering by the punta, else the input pin.
      item.Rama = dir === sec.Lado ? pinOut : pinIn;
    } else if (sec.Tipo === "Cruzamiento") {
      // The track crossed: the same pin on both sides.
      item.Rama = pinOut;
    }
    result.push(item);
    if (id === fin) break;

    const next = salida[pinOut];
    if (!next) break;
    if (next.InvertirParidad) dir = oppLado(dir);
    prv = id;
    id = next.Id;
  }
  return result;
}

// ---- Horario ----
// Stop records of the trains for the enrutador, and live tracking of their
// arrivals and departures.
//
// A stop record says how a train goes through a station: where it comes
// from (Desde) and goes to (Hacia), the platforms it may use by priority
// (Vías) and whether it stops (its Salida time in the timetable, its Parada
// in seconds in the station rules). They
// come from:
// - The timetable (Trenes): per train, the list of its stations in order
//   (those passed too where there is more than one way between two stops),
//   so Desde and Hacia are the previous and next ones unless given:
//   "Trenes": { "T18002": [
//     { "Estación": "GZ", "Salida": "08:10", "Vías": ["1"] },
//     { "Estación": "BS" },
//     { "Estación": "HM", "Llegada": "08:22", "Salida": "08:23", "Vías": ["2", "3"] },
//     { "Estación": "CL" } ] }
//   A train stops at a station with Salida, and leaves once it has arrived
//   and that time has come (Llegada is informative). It ends at its last
//   station (unless it gives Hacia). A train in the timetable at a station
//   not listed passes through it toward its next listed station.
// - The stations' rules (Estaciones.<dep>.Reglas), for the trains without
//   an entry in the timetable: the first whose Tren (regex), Sentido and
//   Desde match gives the record.
// Desde and Hacia name a station ("CL"), or one track to a station next to
// it, as its block is named ("CL2": track 2 to CL). Desde "CL2" only takes
// the trains arriving by that track; Hacia "CL1" only leaves by it (with a
// station, by the normal track first, else the other one).
// Both may give Condiciones for the train to leave the station (the exit of
// its platform): { "Tipo": "Llegada" | "Salida" | "Aproximación" |
// "HoraSalida", "Estación": "BS", "Tren": "T18001" } (without Tren, the
// train itself), e.g. to wait for a crossing.
//
// Tracking, from the numerador: a train arrives at a station when it
// occupies one of its platforms (any CV of the station, if it has none),
// and departs when it leaves them; the last block it went over gives where
// it comes from.

// Stations kept of each train's recorrido (a whole line, bifurcations included).
const MAX_RECORRIDO = 200;
const SENTIDOS = ["Par", "Impar"];
// Timetable conditions (Condiciones of a record): Tipo -> method.
export const CONDICIONES = {
  Llegada: "llegado",
  Salida: "salido",
  Aproximación: "aproximandose",
  HoraSalida: "horaSalida",
};
const DIA = 86400;
// Seconds before its Salida a stopped train's exit route is requested.
const ANTELACION_SALIDA = 30;

// Seconds of the day of "HH:MM" or "HH:MM:SS", or null.
const leerHora = (texto) => {
  const m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(String(texto ?? "").trim());
  if (!m) return null;
  const [h, min, s] = [Number(m[1]), Number(m[2]), Number(m[3] ?? 0)];
  return h < 24 && min < 60 && s < 60 ? h * 3600 + min * 60 + s : null;
};
const listaVias = (v) => (v === undefined || v === null ? null : [v].flat().map(String));

export default class Horario {
  // cfg: { Estaciones, Trenes }. planificador: platforms and blocks of the
  // topology. ahora(): the time, in ms.
  constructor(cfg, { numerador, planificador, ahora = () => Date.now() }) {
    this.numerador = numerador;
    this.planificador = planificador;
    this.ahora = ahora;
    this.reglas = this.leerEstaciones(cfg?.Estaciones);
    this.cargarTrenes(cfg?.Trenes);
    // train -> { estacion, colateral }: the last block it went over
    this.tramo = new Map();
    // `${train}|${station}` -> { llegada, salida } (ms) of its last visit
    this.visitas = new Map();
    // train -> stations it went through, latest last
    this.recorrido = new Map();
  }

  // Stations of the stops: those with rules or in the timetable.
  estaciones() {
    const res = new Set(this.reglas.keys());
    for (const lista of this.trenes.values()) for (const e of lista) res.add(e.estacion);
    return res;
  }

  leerEstaciones(estaciones) {
    const reglas = new Map();
    if (estaciones === undefined) return reglas;
    if (typeof estaciones !== "object" || Array.isArray(estaciones)) {
      console.error("❌ Enrutador: Estaciones must be an object by station");
      return reglas;
    }
    for (const [dep, est] of Object.entries(estaciones)) {
      const lista = [];
      if (est?.Paradas !== undefined) console.error(`❌ Enrutador, ${dep}: Paradas is now called Reglas (ignored)`);
      for (const [i, r] of (Array.isArray(est?.Reglas) ? est.Reglas : []).entries()) {
        const regla = this.leerRegla(r, dep, `${dep}, regla ${i + 1}`);
        if (regla) lista.push(regla);
      }
      reglas.set(dep, lista);
    }
    return reglas;
  }

  leerRegla(r, estacion, nombre) {
    let tren = null;
    try {
      tren = new RegExp(`^(?:${r?.Tren ?? ".*"})$`);
    } catch (err) {
      console.error(`❌ Enrutador, ${nombre}: invalid Tren regex: ${err.message}`);
      return null;
    }
    if (r.Sentido !== undefined && !SENTIDOS.includes(r.Sentido)) {
      console.error(`❌ Enrutador, ${nombre}: Sentido must be Par or Impar`);
      return null;
    }
    const parada = this.leerParada(r.Parada, nombre);
    if (parada === false) return null;
    const vias = listaVias(r.Vías);
    this.comprobarVias(estacion, vias, nombre);
    if (parada !== null || r.Termina === true) this.comprobarAndenes(estacion, vias, nombre);
    this.comprobarExtremos(estacion, r, nombre);
    const condiciones = this.leerCondiciones(r.Condiciones, nombre);
    if (!condiciones) return null;
    return {
      nombre, tren, sentido: r.Sentido ?? null, desde: r.Desde ?? null,
      estacion, hacia: r.Hacia ?? null, vias, para: parada !== null, parada: parada ?? 0,
      salida: null, termina: r.Termina === true, ertms: r.ERTMS === true, condiciones,
    };
  }

  // A stopping train's vías without a platform (not in Andenes): never used.
  comprobarAndenes(estacion, vias, nombre) {
    const sin = (vias ?? []).filter((v) => this.planificador.sinAnden(estacion, v));
    if (sin.length) console.warn(`⚠️ Enrutador, ${nombre}: vía ${sin.join(", ")} of ${estacion} has no platform (not in Andenes): a stopping train can't use it`);
  }

  // The Condiciones of a record, or null if invalid.
  leerCondiciones(condiciones, nombre) {
    if (condiciones === undefined) return [];
    for (const c of Array.isArray(condiciones) ? condiciones : [condiciones]) {
      if (!CONDICIONES[c?.Tipo] || typeof c.Estación !== "string") {
        console.error(`❌ Enrutador, ${nombre}: invalid condition ${JSON.stringify(c)} (Tipo: ${Object.keys(CONDICIONES).join(", ")}; Estación required)`);
        return null;
      }
    }
    return [condiciones].flat();
  }

  // Seconds of a Parada, null if none, false if invalid.
  leerParada(parada, nombre) {
    if (parada === undefined) return null;
    if (typeof parada !== "number" || parada < 0) {
      console.error(`❌ Enrutador, ${nombre}: Parada must be the seconds of the stop`);
      return false;
    }
    return parada;
  }

  // Warns about a Desde / Hacia that is neither a station nor a track to a
  // station next to it.
  comprobarExtremos(estacion, r, nombre) {
    for (const campo of ["Desde", "Hacia"]) {
      if (r[campo] !== undefined && !this.planificador.extremo(estacion, r[campo])) {
        console.warn(`⚠️ Enrutador, ${nombre}: unknown ${campo} "${r[campo]}" (a station, or a track to one next to ${estacion}: its block, e.g. "CL2")`);
      }
    }
  }

  comprobarVias(estacion, vias, nombre) {
    for (const v of vias ?? []) {
      if (!this.planificador.cvsVia(estacion, v)) console.warn(`⚠️ Enrutador, ${nombre}: unknown vía "${v}" of ${estacion}`);
    }
  }

  // The timetable: { train: [stops] }.
  cargarTrenes(trenes) {
    this.trenes = new Map();
    if (trenes === undefined) return;
    if (typeof trenes !== "object" || Array.isArray(trenes)) {
      console.error("❌ Enrutador: Trenes must be an object by train");
      return;
    }
    for (const [tren, paradas] of Object.entries(trenes)) {
      if (!Array.isArray(paradas)) {
        console.error(`❌ Enrutador, horario ${tren}: must be a list of stations`);
        continue;
      }
      const lista = [];
      for (const [i, p] of paradas.entries()) {
        const nombre = `horario ${tren}, ${p?.Estación ?? `parada ${i + 1}`}`;
        if (typeof p?.Estación !== "string") {
          console.error(`❌ Enrutador, ${nombre}: needs Estación`);
          continue;
        }
        const horas = {};
        for (const campo of ["Llegada", "Salida"]) {
          horas[campo] = p[campo] === undefined ? null : leerHora(p[campo]);
          if (p[campo] !== undefined && horas[campo] === null) console.error(`❌ Enrutador, ${nombre}: invalid ${campo} "${p[campo]}" (HH:MM or HH:MM:SS)`);
        }
        if (p.Parada !== undefined) console.warn(`⚠️ Enrutador, ${nombre}: Parada is not used in the timetable (ignored): a stop is given by its Salida`);
        const vias = listaVias(p.Vías);
        this.comprobarVias(p.Estación, vias, nombre);
        this.comprobarExtremos(p.Estación, p, nombre);
        const condiciones = this.leerCondiciones(p.Condiciones, nombre);
        if (!condiciones) continue;
        lista.push({
          nombre, estacion: p.Estación, desde: p.Desde, hacia: p.Hacia, vias,
          // It stops where it has a Salida, and leaves at that time.
          para: horas.Salida !== null,
          parada: 0,
          llegada: horas.Llegada,
          // Scheduled departure (seconds of the day).
          salida: horas.Salida,
          ertms: p.ERTMS === true,
          condiciones,
        });
      }
      // Desde, Hacia and the end, from the order.
      for (const [i, e] of lista.entries()) {
        e.termina = i === lista.length - 1 && e.hacia === undefined;
        e.desde = e.desde ?? lista[i - 1]?.estacion ?? null;
        e.hacia = e.hacia ?? lista[i + 1]?.estacion ?? null;
        if (e.para || e.termina) this.comprobarAndenes(e.estacion, e.vias, e.nombre);
      }
      this.trenes.set(tren, lista);
    }
    this.comprobarCaminos();
  }

  // Warns of consecutive timetable stations joined by more than one way
  // (e.g. PS and ES, by Filella or by Santa Ana): the train takes the one
  // through fewest stations unless the stations it passes are listed.
  comprobarCaminos() {
    if (!this.planificador?.vecinas) return;
    const dudosos = new Map(); // "A→B" -> trains
    for (const [tren, lista] of this.trenes) {
      for (let i = 1; i < lista.length; i++) {
        const [a, b] = [lista[i - 1].estacion, lista[i].estacion];
        if (lista[i - 1].hacia !== b || this.planificador.vecinas.get(a)?.has(b) || this.caminos(a, b) < 2) continue;
        const clave = `${a}→${b}`;
        if (!dudosos.has(clave)) dudosos.set(clave, []);
        dudosos.get(clave).push(tren);
      }
    }
    for (const [clave, trenes] of dudosos) {
      const [a, b] = clave.split("→");
      const camino = [a];
      for (let e = a; e !== b && camino.length < 20;) {
        const r = [...(this.planificador.rumbo(e, b) ?? [])];
        if (r.length === 0) break;
        e = r[0];
        camino.push(r.length > 1 ? `{${r.join(",")}}` : e);
      }
      const lista = trenes.length > 5 ? `${trenes.slice(0, 5).join(", ")}… (${trenes.length})` : trenes.join(", ");
      console.warn(`⚠️ Enrutador, horario: ${clave} has more than one way, ${camino.join("-")} assumed, for ${lista}: list the stations passed (without Salida)`);
    }
  }

  // Simple paths between two stations, counted up to max.
  caminos(a, b, max = 2) {
    let n = 0;
    const vistas = new Set([a]);
    const dfs = (e) => {
      for (const v of this.planificador.vecinas.get(e) ?? []) {
        if (n >= max) return;
        if (v === b) n++;
        else if (!vistas.has(v)) {
          vistas.add(v);
          dfs(v);
          vistas.delete(v);
        }
      }
    };
    dfs(a);
    return n;
  }

  // { estacion, via } the train comes from to the station: the last block
  // it went over (via: its track, null if not numbered), or null.
  procedencia(tren, estacion) {
    const t = this.tramo.get(tren);
    if (!t) return null;
    if (t.estacion === estacion) return { estacion: t.colateral, via: t.via };
    if (t.colateral === estacion) return { estacion: t.estacion, via: t.via };
    return null;
  }

  // Station the train comes from to the station, or null.
  desde(tren, estacion) {
    return this.procedencia(tren, estacion)?.estacion ?? null;
  }

  // Whether a Desde (a station, or a track to it) takes a train coming from
  // procedencia to the station. No Desde takes any train.
  coincideDesde(ref, estacion, procedencia) {
    if (!ref) return true;
    const ext = this.planificador.extremo(estacion, ref);
    return !!ext && !!procedencia && ext.estacion === procedencia.estacion && (!ext.via || ext.via === procedencia.via);
  }

  // Stop record of the train at the station, for a train going in sentido
  // (the parity of the station), or null.
  registro(tren, estacion, sentido) {
    const procedencia = this.procedencia(tren, estacion);
    const desde = procedencia ? procedencia.estacion + (procedencia.via ?? "") : null;
    const regla = (this.reglas.get(estacion) ?? []).find((r) =>
      r.tren.test(tren) && (!r.sentido || r.sentido === sentido) && this.coincideDesde(r.desde, estacion, procedencia));
    const lista = this.trenes.get(tren);
    if (!lista) return regla ? { ...regla, fuente: "estación", desde } : null;
    // Its next listed station, from the stations it went through in order
    // (not counting the one it is at).
    const recorrido = this.recorrido.get(tren) ?? [];
    let fin = recorrido.length;
    while (fin > 0 && recorrido[fin - 1] === estacion) fin--;
    // The first listed station it went through may be any (a train placed
    // halfway); after it, they go in order. Stations it passes (without
    // Salida) may be missing (not followed by the numerador there).
    const pasando = (desde, e) => {
      let j = desde;
      while (j < lista.length && lista[j].estacion !== e && !lista[j].para) j++;
      return lista[j]?.estacion === e ? j : -1;
    };
    let indice = 0;
    for (let i = 0; i < fin && indice < lista.length; i++) {
      if (indice === 0 && lista[0].estacion !== recorrido[i]) indice = lista.findIndex((x) => x.estacion === recorrido[i]) + 1;
      else {
        const j = pasando(indice, recorrido[i]);
        if (j >= 0) indice = j + 1;
      }
    }
    const siguiente = lista[indice] ?? null;
    const aqui = pasando(indice, estacion);
    if (aqui >= 0) return this.deHorario(lista[aqui], regla, estacion);
    // Listed elsewhere in the list: the entry it comes as (Desde), or with no
    // stations behind it the first one. Otherwise it passes through on the
    // way to its next listed station (e.g. a station listed again later).
    const propias = lista.filter((e) => e.estacion === estacion);
    const e = propias.find((x) => x.desde && this.coincideDesde(x.desde, estacion, procedencia)) ?? (fin === 0 ? propias[0] : null);
    if (e) return this.deHorario(e, regla, estacion);
    // Not listed: through it toward its next listed station (the station's
    // rule may give its vías and stop).
    const base = regla ?? { vias: null, para: false, parada: 0, salida: null, termina: false, ertms: false, hacia: null, condiciones: [] };
    return {
      ...base, nombre: `horario ${tren}, paso por ${estacion}`, fuente: "horario",
      estacion, desde, hacia: base.hacia ?? siguiente?.estacion ?? null, termina: !siguiente && base.termina,
    };
  }

  // Record of a timetable entry. Passing through without Vías, it takes
  // those of the station's rule (e.g. the direct pass of a generated rule)
  // if the rule leads to the same station.
  deHorario(e, regla, estacion) {
    const reg = { ...e, fuente: "horario" };
    if (!e.para && !e.termina && !e.vias && regla?.vias) {
      const destino = (ref) => this.planificador.extremo(estacion, ref)?.estacion ?? ref;
      if (!regla.hacia || destino(regla.hacia) === destino(e.hacia)) reg.vias = regla.vias;
    }
    return reg;
  }

  // A train renumbered (by hand, e.g. an unknown *N) keeps the tracking of
  // its old number: a new train on CVs of a train now gone takes it. A
  // number in the timetable is a new service: it starts its own recorrido.
  heredar(tren, cvs, vivos) {
    if (this.tramo.has(tren) || this.recorrido.has(tren)) return;
    const antiguo = cvs.map((cv) => this.ultimos?.get(cv)).find((t) => t && t !== tren && !vivos.has(t));
    if (!antiguo) return;
    if (this.tramo.has(antiguo)) this.tramo.set(tren, this.tramo.get(antiguo));
    if (this.recorrido.has(antiguo) && !this.trenes.has(tren)) this.recorrido.set(tren, [...this.recorrido.get(antiguo)]);
    for (const [clave, v] of [...this.visitas]) {
      const [t, estacion] = clave.split("|");
      if (t === antiguo) this.visitas.set(`${tren}|${estacion}`, v);
    }
  }

  // Updates the tracking from the numerador.
  observar() {
    const ahora = this.ahora();
    const trenes = Object.entries(this.numerador.trenes).filter(([, t]) => t?.Ocupado?.length);
    const vivos = new Set(trenes.map(([tren]) => tren));
    // CV -> train in it, for the next observation.
    const ultimos = new Map();
    for (const [tren, t] of trenes) {
      this.heredar(tren, t.Ocupado, vivos);
      for (const cv of t.Ocupado) ultimos.set(cv, tren);
    }
    this.ultimos = ultimos;
    for (const [tren, t] of trenes) {
      const enEstacion = new Set();
      for (const cv of t.Ocupado) {
        const tramo = this.planificador.tramos.get(cv);
        if (tramo) {
          this.tramo.set(tren, tramo);
          continue;
        }
        const estacion = cv.split(":")[0];
        // On a platform, or anywhere in a station without them.
        if (this.planificador.andenes.get(cv) === estacion || !this.planificador.tieneAndenes(estacion)) enEstacion.add(estacion);
        const recorrido = this.recorrido.get(tren) ?? [];
        if (recorrido[recorrido.length - 1] !== estacion) {
          recorrido.push(estacion);
          if (recorrido.length > MAX_RECORRIDO) recorrido.shift();
          this.recorrido.set(tren, recorrido);
        }
      }
      for (const estacion of enEstacion) {
        const clave = `${tren}|${estacion}`;
        const v = this.visitas.get(clave);
        if (!v || v.salida !== null) this.visitas.set(clave, { llegada: ahora, salida: null });
      }
      for (const [clave, v] of this.visitas) {
        const [t2, estacion] = clave.split("|");
        if (t2 === tren && v.salida === null && !enEstacion.has(estacion)) v.salida = ahora;
      }
    }
    for (const mapa of [this.tramo, this.recorrido]) {
      for (const tren of mapa.keys()) if (!vivos.has(tren)) mapa.delete(tren);
    }
    for (const clave of this.visitas.keys()) {
      if (!vivos.has(clave.split("|")[0])) this.visitas.delete(clave);
    }
  }

  // Whether the time of the day (seconds) has been reached: within the 12 h
  // after it.
  alcanzada(segundos) {
    const d = new Date(this.ahora());
    const ahora = d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds();
    return (ahora - segundos + DIA) % DIA < DIA / 2;
  }

  // Seconds from now to a time of the day (seconds): negative if it was
  // reached in the last 12 hours.
  hasta(segundos) {
    const d = new Date(this.ahora());
    const ahora = d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds();
    const dif = (segundos - ahora + DIA) % DIA;
    return dif > DIA / 2 ? dif - DIA : dif;
  }

  // Seconds until the train leaves the station (going in sentido): its
  // timetable Salida, or a rule's Parada from its arrival (from now if not
  // there yet); 0 if it passes through; Infinity if it ends there or has no
  // record (it isn't known to leave).
  segundosSalida(tren, estacion, sentido) {
    const reg = this.registro(tren, estacion, sentido);
    if (!reg || reg.termina) return Infinity;
    if (!reg.para) return 0;
    if (reg.salida !== null && reg.salida !== undefined) return this.hasta(reg.salida);
    if (reg.fuente === "horario") return Infinity; // stops, with no Salida
    const v = this.visitas.get(`${tren}|${estacion}`);
    const llegada = v && v.salida === null ? v.llegada : this.ahora();
    return Math.max(0, (llegada + (reg.parada ?? 0) * 1000 - this.ahora()) / 1000);
  }

  // Whether the train, stopped at the station with the record, may leave:
  // it arrived, made its Parada (station rules) and its departure time (the
  // timetable's Salida) is ANTELACION_SALIDA seconds away or has come.
  puedeSalir(tren, estacion, reg) {
    const v = this.visitas.get(`${tren}|${estacion}`);
    if (!v || v.salida !== null) return false;
    if (this.ahora() - v.llegada < (reg.parada ?? 0) * 1000) return false;
    return reg.salida === null || reg.salida === undefined || this.alcanzada((reg.salida - ANTELACION_SALIDA + DIA) % DIA);
  }

  // Timetable conditions of the rules (Condiciones).
  llegado(tren, estacion) {
    return this.visitas.has(`${tren}|${estacion}`);
  }

  salido(tren, estacion) {
    return (this.visitas.get(`${tren}|${estacion}`)?.salida ?? null) !== null;
  }

  // In the proximity of an entry signal of the station.
  aproximandose(tren, estacion) {
    const ocupados = new Set(this.numerador.trenes[tren]?.Ocupado ?? []);
    for (const s of this.planificador.señales.values()) {
      if (s.estacion === estacion && s.entrada && [...s.proximidad].some((cv) => ocupados.has(cv))) return true;
    }
    return false;
  }

  horaSalida(tren, estacion) {
    const e = (this.trenes.get(tren) ?? []).find((x) => x.estacion === estacion && x.salida !== null);
    return !!e && this.alcanzada(e.salida);
  }
}

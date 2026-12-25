// ---- Planificador ----
// Chooses the routes a signal should set for a train, from the train's stop
// record at the signal's station (horario.js) and the topology: the routes
// of the ENCEs form a graph whose nodes are signals and route destinations
// (Colateral, FinalVía). From the signal, the paths that fulfil the record
// are searched (onto one of its platforms if the train stops there; else
// out toward its next station, over one of its platforms) and the first
// routes of those paths are returned, ranked by their best path.
//
// Platforms (vías) of a station: the CV behind each Salida signal named
// "S<n>/<vía>" unless the station's "Vías" config gives them:
// { "1": "CV03", "2": ["CV04", "CV04B"] }. A record may name a vía or a CV.

import { comandoRuta } from "./rutas.js";

const opuesto = (lado) => (lado === "Par" ? "Impar" : lado === "Impar" ? "Par" : lado);
const conDep = (id, dep) => (String(id).includes(":") ? String(id) : `${dep}:${id}`);
// Max routes of a path inside a station.
const MAX_SALTOS = 6;
// Max CVs walked back from an entry signal looking for its proximity start.
const MAX_PROXIMIDAD = 12;
// CVs walked back along a line from its entry signal.
const MAX_LINEA = 100;

// Alternative level of a mando: I / ER 0, A / ERA 1, A1 / ERA1 2...
const nivelAlternativo = (mando) => {
  const m = /A(\d*)$/.exec(mando);
  return m ? 1 + (m[1] ? Number(m[1]) : 0) : 0;
};

export default class Planificador {
  // numerador: the train numerador. rutas: the routes of calcularRutas.
  // estaciones: the enrutador's Estaciones config ({ dep: { Vías } }).
  constructor(numerador, rutas, estaciones = {}) {
    this.numerador = numerador;
    // signal id -> [ruta] of the itineraries starting there
    this.rutas = new Map();
    // signal id -> [signal ids] starting a route that ends at it
    const entrantes = new Map();
    for (const r of rutas) {
      if (r.Tipo !== "Itinerario" || !r.Mando || !numerador.señales[r.Inicio]) continue;
      const ruta = {
        comando: comandoRuta(r),
        inicio: r.Inicio,
        destino: r.Destino,
        tipoDestino: r.TipoDestino,
        secciones: r.Secciones.map((s) => numerador.ids_normalizados_secciones[s.Id] ?? s.Id),
        cvs: new Set(r.Secciones.map((s) => numerador.getIdCV(s.Id)).filter(Boolean)),
        ertms: r.Mando.startsWith("ER"),
        alternativo: nivelAlternativo(r.Mando),
        bloqueo: r.TipoDestino === "Colateral" ? numerador.bloqueos[r.Destino] ?? null : null,
      };
      if (!this.rutas.has(r.Inicio)) this.rutas.set(r.Inicio, []);
      this.rutas.get(r.Inicio).push(ruta);
      if (r.TipoDestino === "Señal") {
        if (!entrantes.has(r.Destino)) entrantes.set(r.Destino, []);
        entrantes.get(r.Destino).push(r.Inicio);
      }
    }

    // Blocks: CV -> { estacion, colateral, via } (the two stations it joins
    // and its track between them, if numbered), and the stations next to
    // each one.
    this.tramos = new Map();
    this.vecinas = new Map();
    const vecina = (a, b) => {
      if (!this.vecinas.has(a)) this.vecinas.set(a, new Set());
      this.vecinas.get(a).add(b);
    };
    for (const [id, blq] of Object.entries(numerador.bloqueos)) {
      const dep = id.split(":")[0];
      if (!blq.Colateral) continue;
      vecina(dep, blq.Colateral);
      vecina(blq.Colateral, dep);
      for (const cv of blq.CVs ?? []) {
        const idCV = numerador.cvs[conDep(cv, dep)]?.Id;
        if (idCV) this.tramos.set(idCV, { estacion: dep, colateral: blq.Colateral, via: blq.Vía ?? null });
      }
    }
    for (const [id, sec] of Object.entries(numerador.secciones)) {
      const blq = sec.Bloqueo && numerador.bloqueos[sec.Bloqueo];
      const idCV = blq?.Colateral ? numerador.getIdCV(id) : null;
      if (idCV && !this.tramos.has(idCV)) this.tramos.set(idCV, { estacion: sec.Bloqueo.split(":")[0], colateral: blq.Colateral, via: blq.Vía ?? null });
    }

    // Platforms: station -> Map(vía -> Set(CV)), and CV -> station.
    this.vias = new Map();
    this.andenes = new Map();
    for (const id of Object.keys(numerador.señales)) {
      const [dep, local] = id.split(":");
      const m = /^S\d*\/(.+)$/.exec(local);
      // A grouped signal (S2/3-5-7) serves several platforms: not one.
      if (numerador.señales[id].Tipo !== "Salida" || !m || m[1].includes("-") || estaciones?.[dep]?.Vías) continue;
      const cv = this.cvAnterior(id)?.cv;
      if (cv) this.añadirVia(dep, m[1], [cv]);
    }
    for (const [dep, est] of Object.entries(estaciones ?? {})) {
      if (!est?.Vías) continue;
      if (typeof est.Vías !== "object" || Array.isArray(est.Vías)) {
        console.error(`❌ Enrutador, ${dep}: Vías must be an object { vía: CV or [CVs] }`);
        continue;
      }
      for (const [via, cvs] of Object.entries(est.Vías)) {
        const ids = [cvs].flat().map((cv) => numerador.cvs[conDep(cv, dep)]?.Id);
        if (ids.some((x) => !x)) console.warn(`⚠️ Enrutador, ${dep}: unknown CV in vía ${via}: ${JSON.stringify(cvs)}`);
        this.añadirVia(dep, via, ids.filter(Boolean));
      }
    }

    // Signals starting itineraries.
    this.señales = new Map();
    // CV -> [signal] with that CV behind them
    this.porCV = new Map();
    for (const id of this.rutas.keys()) {
      const señal = numerador.señales[id];
      const estacion = id.split(":")[0];
      const atras = this.cvAnterior(id);
      const info = {
        id,
        estacion,
        lado: señal.Lado,
        atras: atras?.cv ?? null,
        // The CV behind has the opposite parity to the signal.
        invertir: !!atras?.invertir,
        // Behind it is a block: an entry from the line.
        entrada: !!atras && this.tramos.has(atras.cv),
        // Behind it is a platform of its station.
        anden: !!atras && this.andenes.get(atras.cv) === estacion,
        proximidad: new Set(atras ? [atras.cv] : []),
        posterior: false,
      };
      if (info.entrada) info.proximidad = this.proximidad(id, info);
      this.señales.set(id, info);
      if (info.atras) {
        if (!this.porCV.has(info.atras)) this.porCV.set(info.atras, []);
        this.porCV.get(info.atras).push(info);
      }
    }
    this.leerSeñales(estaciones);
    // Platforms (Andenes: { vía: metres }): where a station gives them,
    // stopping trains stop on those tracks only.
    this.conAndenes = new Map(); // dep -> Map(vía -> metres)
    this.cvsAnden = new Set();
    for (const [dep, est] of Object.entries(estaciones ?? {})) {
      if (est?.SinAndén !== undefined) console.error(`❌ Enrutador, ${dep}: SinAndén is now Andenes, the tracks with a platform and their length (ignored)`);
      if (est?.Andenes === undefined) continue;
      if (typeof est.Andenes !== "object" || Array.isArray(est.Andenes)) {
        console.error(`❌ Enrutador, ${dep}: Andenes must be an object { vía: metres }`);
        continue;
      }
      const lista = new Map();
      for (const [via, metros] of Object.entries(est.Andenes)) {
        const cvs = this.vias.get(dep)?.get(String(via));
        if (!cvs) console.warn(`⚠️ Enrutador, ${dep}: unknown vía "${via}" in Andenes`);
        if (typeof metros !== "number" || metros < 0) console.warn(`⚠️ Enrutador, ${dep}: the length of the platform of vía ${via} must be metres`);
        lista.set(String(via), metros);
        for (const cv of cvs ?? []) this.cvsAnden.add(cv);
      }
      this.conAndenes.set(dep, lista);
    }
    // Past the platforms: behind a platform, or only reached from signals
    // past the platforms.
    const memo = new Map();
    const posterior = (id) => {
      if (memo.has(id)) return memo.get(id);
      memo.set(id, false); // cycles: not past
      const info = this.señales.get(id);
      let res = !!info?.anden;
      if (!res) {
        const previas = entrantes.get(id) ?? [];
        res = previas.length > 0 && previas.every(posterior);
      }
      memo.set(id, res);
      return res;
    };
    for (const info of this.señales.values()) info.posterior = posterior(info.id);

    // The line before each entry signal: block CV -> [{ señal, sentido }],
    // the entry signals a train on it going in sentido (its parity there)
    // reaches next.
    this.linea = new Map();
    for (const info of this.señales.values()) {
      if (!info.entrada) continue;
      const vistos = new Set([info.atras]);
      let frente = [[info.atras, info.invertir ? opuesto(info.lado) : info.lado]];
      for (let paso = 0; paso < MAX_LINEA && frente.length > 0; paso++) {
        const siguiente = [];
        for (const [cv, sentido] of frente) {
          if (!this.linea.has(cv)) this.linea.set(cv, []);
          this.linea.get(cv).push({ señal: info, sentido });
          for (const conex of this.numerador.cvs[cv]?.Conexiones?.[opuesto(sentido)] ?? []) {
            if (vistos.has(conex.IdCV) || !this.tramos.has(conex.IdCV)) continue;
            vistos.add(conex.IdCV);
            siguiente.push([conex.IdCV, conex.InvertirParidad ? opuesto(sentido) : sentido]);
          }
        }
        frente = siguiente;
      }
    }

    // Through routes: they go past another signal starting itineraries (in
    // their direction: entering its section from the CV behind it). Never
    // planned: routes go from signal to signal.
    const porSeccion = new Map();
    for (const info of this.señales.values()) {
      const sec = numerador.señales[info.id].Sección;
      const id = numerador.ids_normalizados_secciones[sec] ?? sec;
      if (!porSeccion.has(id)) porSeccion.set(id, []);
      porSeccion.get(id).push(info);
    }
    for (const lista of this.rutas.values()) {
      for (const ruta of lista) {
        ruta.paso = ruta.secciones.some((id, i) => i > 0 && (porSeccion.get(id) ?? []).some((info) =>
          info.id !== ruta.inicio && info.atras && numerador.getIdCV(ruta.secciones[i - 1]) === info.atras));
      }
    }
  }

  añadirVia(dep, via, cvs) {
    if (!this.vias.has(dep)) this.vias.set(dep, new Map());
    const mapa = this.vias.get(dep);
    if (!mapa.has(via)) mapa.set(via, new Set());
    for (const cv of cvs) {
      mapa.get(via).add(cv);
      this.andenes.set(cv, dep);
    }
  }

  // CVs of a vía of a station (its name or a CV id), or null.
  cvsVia(estacion, via) {
    const cvs = this.vias.get(estacion)?.get(String(via));
    if (cvs) return cvs;
    const cv = this.numerador.cvs[conDep(via, estacion)]?.Id;
    return cv ? new Set([cv]) : null;
  }

  // Whether a train may stop on a CV: on a platform, where the station
  // gives its Andenes.
  admiteParada(cv) {
    return !this.conAndenes.has(cv.split(":")[0]) || this.cvsAnden.has(cv);
  }

  // Whether a known vía of the station has no platform (not in its Andenes).
  sinAnden(estacion, via) {
    const cvs = this.vias.get(estacion)?.get(String(via));
    return !!cvs && this.conAndenes.has(estacion) && ![...cvs].some((cv) => this.cvsAnden.has(cv));
  }

  // Length (metres) of the platform of a vía, or null if not known.
  longitudAnden(estacion, via) {
    return this.conAndenes.get(estacion)?.get(String(via)) ?? null;
  }

  // Whether the station has platforms.
  tieneAndenes(estacion) {
    return (this.vias.get(estacion)?.size ?? 0) > 0;
  }

  // { cv, invertir } of the section behind a signal ("DEP:id"), entering
  // its section by its pin (through the point of a switch run in its Lado),
  // or null. invertir: the connection inverts the parity.
  cvAnterior(idSeñal) {
    const señal = this.numerador.señales?.[idSeñal];
    const sec = señal && this.numerador.secciones[señal.Sección];
    if (!sec) return null;
    const atras = sec.Conexiones?.[opuesto(señal.Lado)] ?? [];
    const pin = sec.Tipo === "Aguja" && sec.Lado === señal.Lado ? 0 : señal.Pin ?? 0;
    const previa = atras[pin] ?? (atras.length === 1 ? atras[0] : null);
    const cv = previa ? this.numerador.getIdCV(previa.Id) : null;
    return cv ? { cv, invertir: !!previa.InvertirParidad } : null;
  }

  // CVs from the signal's InicioProximidad to the CV behind it (that one
  // alone without InicioProximidad or a path to it).
  proximidad(idSeñal, info) {
    const señal = this.numerador.señales[idSeñal];
    const inicios = new Set((señal.InicioProximidad ?? []).map((cv) => this.numerador.cvs[conDep(cv, info.estacion)]?.Id).filter(Boolean));
    const res = new Set([info.atras]);
    if (inicios.size === 0) return res;
    // Walk back (against the direction of travel) from the CV behind.
    const previo = new Map([[info.atras, null]]);
    let frente = [[info.atras, info.invertir ? opuesto(info.lado) : info.lado]];
    for (let paso = 0; paso < MAX_PROXIMIDAD && frente.length > 0; paso++) {
      const siguiente = [];
      for (const [cv, lado] of frente) {
        if (inicios.has(cv)) {
          for (let c = cv; c; c = previo.get(c)) res.add(c);
          continue;
        }
        for (const conex of this.numerador.cvs[cv]?.Conexiones?.[opuesto(lado)] ?? []) {
          if (previo.has(conex.IdCV)) continue;
          previo.set(conex.IdCV, cv);
          siguiente.push([conex.IdCV, conex.InvertirParidad ? opuesto(lado) : lado]);
        }
      }
      frente = siguiente;
    }
    return res;
  }

  // Per-signal settings (Estaciones.<dep>.Señales.<signal>):
  // - Proximidad: CVs (DEP:CV for another station's) where a train counts as
  //   at the signal, replacing the derived ones (the CV behind always counts).
  // - Retardo: seconds the train waits at the signal before requesting.
  leerSeñales(estaciones) {
    for (const [dep, est] of Object.entries(estaciones ?? {})) {
      if (est?.Señales === undefined) continue;
      if (typeof est.Señales !== "object" || Array.isArray(est.Señales)) {
        console.error(`❌ Enrutador, ${dep}: Señales must be an object { signal: { Proximidad, Retardo } }`);
        continue;
      }
      for (const [local, cfg] of Object.entries(est.Señales)) {
        const id = conDep(local, dep);
        const info = this.señales.get(id);
        if (!info) {
          console.warn(`⚠️ Enrutador, ${dep}: Señales: ${local} is not a signal starting itineraries`);
          continue;
        }
        if (cfg?.Proximidad !== undefined) {
          const cvs = [cfg.Proximidad].flat();
          const ids = cvs.map((cv) => this.numerador.cvs[conDep(cv, dep)]?.Id);
          const desconocidos = cvs.filter((_, i) => !ids[i]);
          if (desconocidos.length) console.warn(`⚠️ Enrutador, ${id}: unknown CV in Proximidad: ${desconocidos.join(", ")}`);
          info.proximidad = new Set([...(info.atras ? [info.atras] : []), ...ids.filter(Boolean)]);
          info.proximidadFija = true;
        }
        if (cfg?.Retardo !== undefined) {
          if (typeof cfg.Retardo === "number" && cfg.Retardo >= 0) info.retardo = cfg.Retardo;
          else console.error(`❌ Enrutador, ${id}: Retardo must be seconds (a number ≥ 0)`);
        }
        for (const k of Object.keys(cfg ?? {})) {
          if (k !== "Proximidad" && k !== "Retardo") console.warn(`⚠️ Enrutador, ${id}: unknown setting ${k} (Proximidad, Retardo)`);
        }
      }
    }
  }

  // A Desde / Hacia of a station's record: a station ("CL"), or a track to
  // a station next to it, as its block is named ("CL2": track 2 to CL).
  // { estacion, via (null: any track), bloqueo (its id, with a track) }, or
  // null if it is neither (unknown).
  extremo(estacion, ref) {
    if (!ref) return null;
    if (this.vecinas.has(ref)) return { estacion: ref, via: null, bloqueo: null };
    const blq = this.numerador.bloqueos[`${estacion}:${ref}`];
    if (blq?.Colateral) return { estacion: blq.Colateral, via: blq.Vía ?? null, bloqueo: `${estacion}:${ref}` };
    return null;
  }

  // Stations next to the station toward hacia: hacia itself if it is next,
  // else the nearest ones toward it (stations of other lines left out).
  // null: any (no hacia).
  rumbo(estacion, hacia) {
    if (!hacia) return null;
    const vecinas = this.vecinas.get(estacion) ?? new Set();
    if (vecinas.has(hacia)) return new Set([hacia]);
    let mejor = Infinity;
    let res = new Set();
    for (const v of vecinas) {
      const d = this.distancia(v, hacia, estacion);
      if (d < mejor) {
        mejor = d;
        res = new Set([v]);
      } else if (d === mejor && d < Infinity) res.add(v);
    }
    return res;
  }

  // Stations between a and b, not going through excluida.
  distancia(a, b, excluida) {
    const vistos = new Set([a, excluida]);
    let frente = [a];
    for (let d = 0; frente.length > 0; d++) {
      if (frente.includes(b)) return d;
      const siguiente = [];
      for (const e of frente) {
        for (const v of this.vecinas.get(e) ?? []) {
          if (vistos.has(v)) continue;
          vistos.add(v);
          siguiente.push(v);
        }
      }
      frente = siguiente;
    }
    return Infinity;
  }

  // Routes from the signal for a train with stop record reg
  // ({ desde, hacia, vias, para, termina, ertms }; hacia a station or a
  // track to a station next to it, see extremo), by priority: the first
  // routes of the paths that fulfil it, each ranked by its best path
  // (vía priority, then the normal track before the wrong one, then fewer
  // alternative routes, then fewer routes). Through routes are left out.
  planificar(idSeñal, reg) {
    const s = this.señales.get(idSeñal);
    if (!s) return [];
    const estacion = s.estacion;
    if (s.posterior && reg.termina) return [];
    const conAndenes = this.tieneAndenes(estacion);
    // Before its platform, the train must end on one of them if it stops.
    let parar = !s.posterior && conAndenes && (reg.para || reg.termina);
    const vias = !s.posterior && conAndenes && reg.vias?.length ? reg.vias.map((v) => this.cvsVia(estacion, v)).filter(Boolean) : null;
    // Toward a station (by the normal track first), or by one track to it.
    const hacia = this.extremo(estacion, reg.hacia);
    const rumbo = hacia?.bloqueo ? null : this.rumbo(estacion, hacia?.estacion ?? reg.hacia);
    const ertms = !!reg.ertms;
    // Index of the first vía the path goes over, -1 if none.
    const viaDe = (camino) => vias.findIndex((cvs) => camino.some((r) => [...cvs].some((cv) => r.cvs.has(cv))));
    const candidatos = [];
    // A train stopping on its way prefers the platforms it can leave from
    // toward Hacia (from their exit signal, past the platforms).
    const salidas = new Map();
    const sinSalida = (fin) => {
      if (!parar || reg.termina) return 0;
      if (!fin) return 1;
      if (!salidas.has(fin)) salidas.set(fin, this.planificar(fin, reg).length > 0 ? 0 : 1);
      return salidas.get(fin);
    };
    // anden: the CV of the platform the path ends at (a stopping train),
    // and sentido: the train's direction there (its parity in that CV).
    const añadir = (camino, via, contravia, fin = null, anden = null, sentido = null) => {
      const alternativos = camino.reduce((n, r) => n + r.alternativo, 0);
      candidatos.push({ primera: camino[0], anden, sentido, clave: [sinSalida(fin), via, contravia, alternativos, camino.length] });
    };
    // Direction of a train stopping before a signal, on the CV behind it.
    const sentidoAntes = (idSeñal) => {
      const atras = this.cvAnterior(idSeñal);
      const lado = this.numerador.señales[idSeñal]?.Lado ?? null;
      return atras?.invertir ? opuesto(lado) : lado;
    };
    // Whether a route ends at a platform of the station (any): if none, it
    // is a halt without exit signals.
    let finAnden = false;
    // A platform end of the station where the train may stop.
    const parada = (cv) => {
      if (!cv || this.andenes.get(cv) !== estacion) return false;
      finAnden = true;
      return this.admiteParada(cv);
    };
    const buscar = (nodo, camino, visitados) => {
      for (const ruta of this.rutas.get(nodo) ?? []) {
        if (ruta.paso || ruta.ertms !== ertms || visitados.has(ruta.destino)) continue;
        const sigue = [...camino, ruta];
        if (ruta.tipoDestino === "Colateral") {
          if (parar) continue;
          const blq = ruta.bloqueo;
          if (rumbo && !rumbo.has(blq?.Colateral)) continue;
          if (hacia?.bloqueo && ruta.destino !== hacia.bloqueo) continue;
          const via = vias ? viaDe(sigue) : 0;
          if (via < 0) continue;
          const lado = this.numerador.señales[ruta.inicio]?.Lado;
          añadir(sigue, via, blq?.SentidoPreferente && blq.SentidoPreferente !== lado ? 1 : 0);
        } else if (ruta.tipoDestino === "FinalVía") {
          if (!parar) continue;
          finAnden = true;
          const cv = this.numerador.getIdCV(ruta.secciones.at(-1));
          if (!this.admiteParada(cv)) continue;
          const via = vias ? viaDe(sigue) : 0;
          // The direction it entered by (no signal at the end).
          if (via >= 0) añadir(sigue, via, 0, null, cv, this.numerador.señales[ruta.inicio]?.Lado ?? null);
        } else if (ruta.tipoDestino === "Señal") {
          const d = this.señales.get(ruta.destino);
          if (parar && d?.anden && d.estacion === estacion && parada(d.atras)) {
            const via = vias ? vias.findIndex((cvs) => cvs.has(d.atras)) : 0;
            if (via >= 0) añadir(sigue, via, 0, d.id, d.atras, sentidoAntes(d.id));
          } else if (!d) {
            // Starts no itinerary (e.g. toward a line not in the ENCEs): the
            // end of a platform, the one behind it.
            const fin = this.cvAnterior(ruta.destino)?.cv;
            if (parar && parada(fin)) {
              const via = vias ? vias.findIndex((cvs) => cvs.has(fin)) : 0;
              if (via >= 0) añadir(sigue, via, 0, null, fin, sentidoAntes(ruta.destino));
            }
          } else if (sigue.length < MAX_SALTOS) {
            buscar(ruta.destino, sigue, new Set([...visitados, ruta.destino]));
          }
        }
      }
    };
    buscar(idSeñal, [], new Set([idSeñal]));
    // No platform to end on from here (a halt without exit signals): routed
    // as if passing, over one of its platforms.
    if (parar && !finAnden && !reg.termina) {
      parar = false;
      buscar(idSeñal, [], new Set([idSeñal]));
    }
    const compara = (a, b) => {
      for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] - b[i];
      return 0;
    };
    candidatos.sort((a, b) => compara(a.clave, b.clave));
    // Each first route once per platform it leads to: the enrutador skips
    // the platforms it finds taken.
    const res = [];
    const vistos = new Set();
    for (const c of candidatos) {
      const clave = `${c.primera.comando}|${c.anden ?? ""}`;
      if (vistos.has(clave)) continue;
      vistos.add(clave);
      res.push({ comando: c.primera.comando, inicio: c.primera.inicio, destino: c.primera.destino, anden: c.anden, sentido: c.sentido });
    }
    return res;
  }

  // CVs of the track (vía) of the station a CV belongs to (the CV alone if none).
  cvsDeVia(cv) {
    for (const cvs of this.vias.get(cv.split(":")[0])?.values() ?? []) if (cvs.has(cv)) return cvs;
    return new Set([cv]);
  }

  // Route commands of the stations.
  comandos(estaciones) {
    const res = [];
    for (const [id, rutas] of this.rutas) {
      if (estaciones.has(id.split(":")[0])) res.push(...rutas.filter((r) => !r.paso).map((r) => r.comando));
    }
    return res;
  }
}

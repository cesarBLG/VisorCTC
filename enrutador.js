// ---- Enrutador ----
// Sets up routes automatically for the trains of the numerador, signal by
// signal, from their stop records (horario.js) and the topology
// (planificador.js). See enrutador.md.
//
// Configuration (JSON):
// {
//   "Estaciones": {                         // the stations' platforms and rules
//     "HM": {
//       "Vías": { "1": "CV1", "2": "CV2" },  // optional: derived from the Salida signals
//       "Reglas": [                         // records of the trains without timetable
//         { "Tren": "T18\\d\\d[02468]", "Desde": "CL", "Hacia": "BS", "Vías": ["2", "1"], "Parada": 60 },
//         { "Tren": "[^*].*", "Sentido": "Impar", "Vías": ["1"] }
//       ]
//     }
//   },
//   "Horario": "config/horario.json",       // { "Trenes": {...} }, or inline:
//   "Trenes": { "T18002": [{ "Estación": "GZ", "Salida": "08:10" }, { "Estación": "BS" }, ...] }
// }
//
// A train is at a signal while it occupies the CV just behind it (going
// toward it) or that CV is reserved for it (the route up to the signal is
// set for it); for a signal entering from a block, only once the train is
// in the signal's proximity (InicioProximidad). A train with a route from
// the signal (set by the enrutador, the operator or a through route) is no
// longer at it: if that route is cancelled, it is requested again.
//
// For each train at a signal of a station of the stop records:
// - Its record at the station (the timetable, else the station's first
//   matching rule) gives the routes, by priority (planificador.js); none
//   without a record.
// - The routes are requested once the record's Condiciones hold and, at the
//   exit of the platform it stops at, it may leave (horario.js). The
//   Condiciones apply to the exit of the platform (to the first route at a
//   station without platforms). Conditions are not checked again once met.
// - Each route is requested until the interlocking accepts it
//   (RespuestaÓrdenes with Respuesta 0), rejects it or TIMEOUT_MS go by
//   without an answer; if none is accepted, the cycle restarts after
//   REINTENTO_MS.
// - Once a route is accepted, nothing else is requested for that train at
//   that signal while it stays there. Leaving it cancels its requests.
// - A route is not requested while its zona has the enrutador deactivated,
//   nor while a train that reached its signal earlier, has no route yet and
//   has its conditions met may request the same destination.
//
// The trains the enrutador takes care of are shown in orange in the clients
// (atendidos): those with a record giving routes from the signal they are
// at (before their departure time, too), or, on the line toward a station
// of the stop records, from the entry signal they reach next (before its
// proximity); with the enrutador active in the zona of any of the routes.

import { CONDICIONES } from "./horario.js";

const TIMEOUT_MS = 5000;
const REINTENTO_MS = 10000;
const CONDICIONES_MS = 1000;
const opuesto = (sentido) => (sentido === "Par" ? "Impar" : sentido === "Impar" ? "Par" : sentido);


// Answers of the interlocking (Rechazo), for the log.
const RECHAZOS = {
  1: "rechazada",
  2: "orden desconocida",
  3: "mando especial no permitido",
  4: "mando especial en curso",
};

export default class Enrutador {
  // numerador: the train numerador. planificador, horario: the planner and
  // the stop records. enviar(comando): sends an order to the interlockings.
  // activo(comando): whether the enrutador is active in the zona of the
  // command. log(texto, señal): message for the clients, about a train at
  // that signal. atendidos(trenes): the trains it takes care of, when they
  // change.
  constructor(cfg, { numerador, planificador, horario, enviar, activo = () => true, log = () => {}, atendidos = () => {} }) {
    this.numerador = numerador;
    this.planificador = planificador;
    this.horario = horario;
    this.enviar = enviar;
    this.activo = activo;
    this.log = log;
    this.avisarAtendidos = atendidos;
    // Trains taken care of, sorted (atendidos()).
    this.atendidos = [];
    if (cfg?.Disparadores !== undefined) console.error("❌ Enrutador: Disparadores are no longer used (ignored): write them as Estaciones.<dep>.Reglas");
    this.estaciones = this.horario.estaciones();
    // `${señal}|${tren}` -> estado of a train at a signal
    this.estados = new Map();
    this.secuencia = 0;
    // Commands sent, to take their answers: comando -> { estado, timer }.
    // Every remota answers (those not owning the dependencia with "orden
    // desconocida"), so they are kept a while after the timeout.
    this.enviados = new Map();
    this.pendiente = false;
    this.intervalo = null;
    this.iniciado = false;
  }

  // Replaces the timetable ({ train: [stops] }): the trains still waiting
  // take their routes again.
  cargarHorario(trenes) {
    this.horario.cargarTrenes(trenes);
    this.estaciones = this.horario.estaciones();
    for (const est of this.estados.values()) {
      if (est.fase !== "esperando") continue;
      est.plan = null;
      est.condiciones = false;
    }
    // A timetable may bring the first stations.
    if (!this.iniciado) this.iniciar();
    else this.programar();
  }

  // Route commands the enrutador may request, for the zonas.
  comandos() {
    return this.planificador.comandos(this.estaciones);
  }

  iniciar() {
    if (this.iniciado || this.estaciones.size === 0) return;
    this.iniciado = true;
    this.numerador.suscribir(() => this.programar());
    // Timetable conditions change with time.
    this.intervalo = setInterval(() => this.avanzar(), CONDICIONES_MS);
    this.programar();
  }

  // The numerador changes several times per message: update once afterwards.
  programar() {
    if (this.pendiente) return;
    this.pendiente = true;
    setImmediate(() => {
      this.pendiente = false;
      this.actualizar();
    });
  }

  // Trains at each signal, from the numerador.
  actualizar() {
    this.horario.observar();
    const presentes = new Map();
    for (const [tren, s] of this.presentes()) presentes.set(`${s.id}|${tren}`, { señal: s.id, tren });
    for (const [clave, est] of this.estados) {
      if (presentes.has(clave)) continue;
      this.cancelar(est);
      this.estados.delete(clave);
      console.log(`🚦 Enrutador: tren ${est.tren} deja ${est.señal}`);
    }
    for (const [clave, p] of presentes) {
      if (this.estados.has(clave)) continue;
      this.estados.set(clave, {
        señal: p.señal,
        tren: p.tren,
        orden: ++this.secuencia,
        llegada: this.horario.ahora(),
        plan: null,
        condiciones: false,
        fase: "esperando", // esperando | pidiendo | reintento | concedida | cancelada
        indice: 0,
        rechazos: 0,
        avisado: false,
        sinRutas: false,
        comando: null,
        timer: null,
      });
      console.log(`🚦 Enrutador: tren ${p.tren} en ${p.señal}`);
    }
    this.avanzar();
    this.marcar();
  }

  // Updates the trains taken care of (shown in orange), telling if they
  // change. Also on a change of the zonas.
  marcar() {
    const lista = [...this.calcularAtendidos()].sort();
    if (lista.length === this.atendidos.length && lista.every((t, i) => t === this.atendidos[i])) return;
    this.atendidos = lista;
    this.avisarAtendidos(lista);
  }

  // Trains taken care of: with a record giving routes, with the enrutador
  // active in the zona of any of them, from the signal they are at (before
  // its proximity or their departure time too), or on a line, from the entry
  // signal they reach next.
  calcularAtendidos() {
    const res = new Set();
    const atiende = (tren, s) => {
      const reg = this.horario.registro(tren, s.estacion, s.lado);
      return !!reg && this.planificador.planificar(s.id, reg).some((r) => this.activo(r.comando));
    };
    for (const [tren, s] of this.presentes(false)) {
      if (!res.has(tren) && atiende(tren, s)) res.add(tren);
    }
    if (this.estaciones.size === 0) return res;
    for (const [tren, t] of Object.entries(this.numerador.trenes)) {
      if (!t || res.has(tren)) continue;
      // Leaving a station: not toward the one it went through last.
      const anterior = this.horario.recorrido.get(tren)?.at(-1);
      const vistas = new Set();
      for (const cv of t.Ocupado ?? []) {
        const sentido = this.numerador.cvs[cv]?.Trenes?.find((x) => String(x.Id) === tren)?.Sentido ?? null;
        for (const { señal: s, sentido: hacia } of this.planificador.linea.get(cv) ?? []) {
          if (vistas.has(s.id) || !this.estaciones.has(s.estacion)) continue;
          if (sentido ? sentido !== hacia : s.estacion === anterior) continue;
          vistas.add(s.id);
          if (atiende(tren, s)) {
            res.add(tren);
            break;
          }
        }
        if (res.has(tren)) break;
      }
    }
    return res;
  }

  // [train, signal] of the trains at the signals of the stations (with
  // proximidad false, those entering from a line even before the proximity).
  presentes(proximidad = true) {
    const res = [];
    if (this.estaciones.size === 0) return res;
    for (const [tren, t] of Object.entries(this.numerador.trenes)) {
      if (!t) continue;
      const ocupados = new Set(t.Ocupado ?? []);
      // CV -> direction of the train's reservation there.
      const reservados = new Map();
      for (const idSec of t.Reserva ?? []) {
        const cv = this.numerador.getIdCV(idSec);
        const reserva = this.numerador.secciones[idSec]?.TrenReservado;
        if (cv && reserva && String(reserva.Id) === tren) reservados.set(cv, reserva.Sentido ?? null);
      }
      for (const cv of new Set([...ocupados, ...reservados.keys()])) {
        for (const s of this.planificador.porCV.get(cv) ?? []) {
          if (!this.estaciones.has(s.estacion)) continue;
          // Already with a route from the signal (or past it).
          const delante = this.numerador.getIdCV(this.numerador.señales[s.id].Sección);
          if (delante && (ocupados.has(delante) || reservados.has(delante))) continue;
          // Going toward the signal, in the parity of the CV.
          const hacia = s.invertir ? opuesto(s.lado) : s.lado;
          let sentido;
          if (ocupados.has(cv)) {
            sentido = this.numerador.cvs[cv]?.Trenes?.find((x) => String(x.Id) === tren)?.Sentido ?? null;
          } else {
            sentido = reservados.get(cv);
            // From a block, or with a Proximidad set: only in the proximity.
            if (proximidad && (s.entrada || s.proximidadFija) && ![...s.proximidad].some((c) => ocupados.has(c))) continue;
          }
          if (sentido && sentido !== hacia) continue;
          res.push([tren, s]);
        }
      }
    }
    return res;
  }

  // Trains waiting to request, earliest first.
  avanzar() {
    const estados = [...this.estados.values()].sort((a, b) => a.orden - b.orden);
    for (const est of estados) {
      if (est.fase !== "esperando") continue;
      if (!est.plan) {
        est.plan = this.resolver(est);
        if (!est.plan) continue;
        console.log(`🚦 Enrutador: tren ${est.tren} en ${est.señal}, ${est.plan.nombre}: ${[...new Set(est.plan.rutas.map((r) => r.comando))].join(", ")}`);
      }
      if (!est.condiciones) {
        // Retardo: the dispatcher has that long to set it (until then the
        // train doesn't hold its destination).
        const retardo = this.planificador.señales.get(est.señal)?.retardo;
        if (retardo && this.horario.ahora() - est.llegada < retardo * 1000) continue;
        est.condiciones = est.plan.condiciones.every((c) => this.condicion(c, est)) && (!est.plan.salida || est.plan.salida());
        if (!est.condiciones) continue;
      }
      this.intentar(est);
    }
  }

  // Plan of a train at a signal: { nombre, rutas, condiciones, salida() },
  // or null (none yet: no record, or no route for it).
  resolver(est) {
    const s = this.planificador.señales.get(est.señal);
    const reg = this.horario.registro(est.tren, s.estacion, s.lado);
    if (!reg) return null;
    const rutas = this.planificador.planificar(est.señal, reg);
    if (rutas.length === 0) {
      // Retried (the record may change), warning once unless it ends there.
      if (!est.sinRutas && !(reg.termina && s.posterior)) this.log(`Enrutador: ninguna ruta en ${est.señal} para el tren ${est.tren} según ${reg.nombre}`, est.señal);
      est.sinRutas = true;
      return null;
    }
    // Leaving the platform: after its stop, and its conditions (at the first
    // route of a station without platforms).
    const salidaAnden = s.anden || (!this.planificador.tieneAndenes(s.estacion) && !s.posterior);
    return {
      nombre: reg.nombre,
      rutas,
      condiciones: salidaAnden ? reg.condiciones ?? [] : [],
      salida: reg.para && s.anden ? () => this.horario.puedeSalir(est.tren, s.estacion, reg) : null,
    };
  }

  condicion(c, est) {
    const tren = c.Tren !== undefined ? String(c.Tren) : est.tren;
    try {
      return !!this.horario[CONDICIONES[c.Tipo]](tren, c.Estación);
    } catch (err) {
      console.error("❌ Enrutador: timetable condition failed:", err.message);
      return false;
    }
  }

  // Whether the train may request the route now: its zona has the enrutador
  // active and no earlier train without a route and with its conditions met
  // may request its destination.
  disponible(est, ruta) {
    if (!this.activo(ruta.comando)) return false;
    for (const otro of this.estados.values()) {
      // Those still waiting for their conditions (their departure) do not hold it.
      if (otro === est || otro.orden > est.orden || !otro.plan || !otro.condiciones || otro.fase === "concedida") continue;
      if (otro.plan.rutas.some((r) => r.destino === ruta.destino && this.activo(r.comando))) return false;
    }
    return true;
  }

  // The train's routes now, by priority, each once: without those to a
  // platform taken (andenTomado).
  candidatas(est) {
    const res = [];
    const vistas = new Set();
    for (const ruta of est.plan.rutas) {
      if (vistas.has(ruta.comando) || (ruta.anden && this.andenTomado(est, ruta))) continue;
      vistas.add(ruta.comando);
      res.push(ruta);
    }
    return res;
  }

  // Whether another train holds the platform the route leads to (the vía of
  // its CV): an unknown one, one in the opposite direction (never stopped
  // facing), or one leaving the station after this train (or not known to).
  // A train passing over it, or leaving first, doesn't.
  andenTomado(est, ruta) {
    const s = this.planificador.señales.get(est.señal);
    let propia = null;
    for (const c of this.planificador.cvsDeVia(ruta.anden)) {
      for (const t of this.numerador.cvs[c]?.Trenes ?? []) {
        const id = String(t.Id);
        if (id === est.tren) continue;
        if (id.startsWith("*")) return true;
        if (ruta.sentido && t.Sentido && t.Sentido !== ruta.sentido) return true;
        propia ??= this.horario.segundosSalida(est.tren, s.estacion, s.lado);
        const otra = this.horario.segundosSalida(id, s.estacion, t.Sentido ?? s.lado);
        if (otra === Infinity || otra > propia) return true;
      }
    }
    return false;
  }

  // Requests the next available route of the train, from est.indice.
  intentar(est) {
    const rutas = this.candidatas(est);
    while (est.indice < rutas.length) {
      const ruta = rutas[est.indice];
      if (!this.disponible(est, ruta)) {
        est.indice++;
        continue;
      }
      est.fase = "pidiendo";
      est.comando = ruta.comando;
      est.timer = setTimeout(() => this.rechazada(est, "sin respuesta"), TIMEOUT_MS);
      console.log(`🚦 Enrutador: tren ${est.tren} pide ${ruta.comando}`);
      this.mandar(ruta.comando, est);
      return;
    }
    est.indice = 0;
    est.comando = null;
    // None available: wait for a change (avanzar).
    if (est.rechazos === 0) return;
    est.rechazos = 0;
    est.fase = "reintento";
    if (!est.avisado) {
      est.avisado = true;
      this.log(`Enrutador: ninguna ruta aceptada para el tren ${est.tren} en ${est.señal}; reintentando cada ${REINTENTO_MS / 1000} s`, est.señal);
    }
    est.timer = setTimeout(() => {
      est.timer = null;
      est.fase = "esperando";
      this.avanzar();
    }, REINTENTO_MS);
  }

  mandar(comando, est = null) {
    const prev = this.enviados.get(comando);
    if (prev) clearTimeout(prev.timer);
    const timer = setTimeout(() => this.enviados.delete(comando), TIMEOUT_MS * 2);
    this.enviados.set(comando, { estado: est, timer });
    this.enviar(comando);
  }

  // Answer of an interlocking ({ Comando, Respuesta, Rechazo }). Returns
  // whether the command was sent by the enrutador (then it is not for the
  // clients).
  onRespuesta(msg) {
    const enviado = this.enviados.get(msg?.Comando);
    if (!enviado) return false;
    // A route needing a mando especial is not set up automatically: cancel it.
    if (msg.Respuesta === 1) {
      const dep = String(msg.Comando).trim().split(/\s+/)[1];
      if (dep) this.mandar(`BL ${dep}`);
    }
    const est = enviado.estado;
    if (!est || est.fase !== "pidiendo" || est.comando !== msg.Comando) return true;
    if (msg.Respuesta === 0) this.aceptada(est);
    else if (msg.Respuesta === 1) this.rechazada(est, "requiere mando especial");
    // "Orden desconocida" comes from every remota but the dependencia's own:
    // wait for that one (or the timeout).
    else if (msg.Rechazo !== 2) this.rechazada(est, RECHAZOS[msg.Rechazo] ?? `rechazo ${msg.Rechazo}`);
    return true;
  }

  aceptada(est) {
    clearTimeout(est.timer);
    est.timer = null;
    est.fase = "concedida";
    console.log(`🚦 Enrutador: ${est.comando} aceptada (tren ${est.tren})`);
    this.log(`Enrutador: ${est.comando} (tren ${est.tren})`, est.señal);
    // Its destinations are free for the next trains.
    this.avanzar();
  }

  rechazada(est, motivo) {
    if (est.fase !== "pidiendo") return;
    clearTimeout(est.timer);
    est.timer = null;
    console.log(`🚦 Enrutador: ${est.comando} ${motivo} (tren ${est.tren})`);
    est.fase = "esperando";
    est.indice++;
    est.rechazos++;
    this.intentar(est);
  }

  cancelar(est) {
    clearTimeout(est.timer);
    est.timer = null;
    est.fase = "cancelada";
  }

  // Trains at the signals, for debugging.
  estado() {
    return [...this.estados.values()].map((e) => ({
      Señal: e.señal, Tren: e.tren, Plan: e.plan?.nombre ?? null,
      Rutas: e.plan?.rutas.map((r) => r.comando) ?? [], Condiciones: e.condiciones, Fase: e.fase, Comando: e.comando,
    }));
  }
}

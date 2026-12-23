// ---- Enrutador ----
// Sets up routes automatically when a train occupies a triggering CV.
//
// Configuration (JSON):
// {
//   "Disparadores": [
//     {
//       "CVs": ["HM:CV120", "BS:CV100"],      // or a single "DEP:CV"
//       "Reglas": [                            // the first that matches is taken
//         {
//           "Tren": "18\\d\\d[02468]",         // regex, must match the whole train number
//           "Sentido": "Par",                  // Par / Impar
//           "Condiciones": [{ "Tipo": "Llegada", "Estación": "BS", "Tren": "18001" }],
//           "Rutas": ["I BS E2 AR2", "I BS E2 GZ2"]   // by priority
//         }
//       ]
//     }
//   ]
// }
//
// Train numbers come from the numerador. For each train in a trigger:
// - The first matching rule is taken (retried while none matches: the
//   direction of a train may become known as it moves).
// - When all its conditions hold, the routes are requested by priority:
//   each one until the interlocking accepts it (RespuestaÓrdenes with
//   Respuesta 0), rejects it or TIMEOUT_MS go by without an answer; if none
//   is accepted, the cycle restarts after REINTENTO_MS. Conditions are not
//   checked again once met.
// - Once a route is accepted, nothing else is requested for that train while
//   it stays in the trigger's CVs. Leaving all of them cancels its requests.
// - A route is not requested while its zona has the enrutador deactivated,
//   nor while a train that entered the trigger earlier and has no route yet
//   may request the same destination.

const TIMEOUT_MS = 5000;
const REINTENTO_MS = 10000;
const CONDICIONES_MS = 1000;
const SENTIDOS = ["Par", "Impar"];

// Real-time timetable tracking: there is none yet, so every timetable
// condition is false. tren: train number; estacion: dependencia ID.
export const horarioNoDisponible = {
  llegado: (tren, estacion) => false,
  salido: (tren, estacion) => false,
  aproximandose: (tren, estacion) => false,
  horaSalida: (tren, estacion) => false,
};
const CONDICIONES = {
  Llegada: "llegado",
  Salida: "salido",
  Aproximación: "aproximandose",
  HoraSalida: "horaSalida",
};

// Answers of the interlocking (Rechazo), for the log.
const RECHAZOS = {
  1: "rechazada",
  2: "orden desconocida",
  3: "mando especial no permitido",
  4: "mando especial en curso",
};

export default class Enrutador {
  // numerador: the train numerador. enviar(comando): sends an order to the
  // interlockings. referencias(comando): [{ dep, id }] elements of a command
  // (Zonas.referencias). activo(comando): whether the enrutador is active in
  // the zona of the command. rutasConocidas: Set of the route commands of the
  // topology, to warn about unknown ones. log(texto): message for the clients.
  constructor(cfg, { numerador, enviar, referencias, activo = () => true, rutasConocidas = null, log = () => {}, horario = horarioNoDisponible }) {
    this.numerador = numerador;
    this.enviar = enviar;
    this.referencias = referencias;
    this.activo = activo;
    this.log = log;
    this.horario = horario;
    this.disparadores = this.leerConfig(cfg, rutasConocidas);
    // `${disparador}|${tren}` -> estado of a train in a trigger
    this.estados = new Map();
    this.secuencia = 0;
    // Commands sent, to take their answers: comando -> { estado, timer }.
    // Every remota answers (those not owning the dependencia with "orden
    // desconocida"), so they are kept a while after the timeout.
    this.enviados = new Map();
    this.pendiente = false;
    this.intervalo = null;
  }

  leerConfig(cfg, rutasConocidas) {
    const disparadores = [];
    const lista = Array.isArray(cfg?.Disparadores) ? cfg.Disparadores : [];
    if (!Array.isArray(cfg?.Disparadores)) console.error("❌ Enrutador: Disparadores must be a list");
    for (const [i, d] of lista.entries()) {
      const nombre = `Disparador ${i + 1}`;
      const cvs = new Set();
      for (const id of [d?.CVs].flat()) {
        const cv = typeof id === "string" ? this.numerador.cvs[id] : null;
        if (!cv) console.warn(`⚠️ Enrutador, ${nombre}: unknown CV "${id}"`);
        else cvs.add(cv.Id);
      }
      const reglas = [];
      for (const [j, r] of (Array.isArray(d?.Reglas) ? d.Reglas : []).entries()) {
        const regla = this.leerRegla(r, `${nombre}, regla ${j + 1}`, rutasConocidas);
        if (regla) reglas.push(regla);
      }
      if (cvs.size === 0 || reglas.length === 0) {
        console.error(`❌ Enrutador, ${nombre}: needs CVs and Reglas`);
        continue;
      }
      disparadores.push({ id: i, nombre, cvs: [...cvs], reglas });
    }
    return disparadores;
  }

  leerRegla(r, nombre, rutasConocidas) {
    let tren = null;
    if (r?.Tren !== undefined) {
      try {
        tren = new RegExp(`^(?:${r.Tren})$`);
      } catch (err) {
        console.error(`❌ Enrutador, ${nombre}: invalid Tren regex: ${err.message}`);
        return null;
      }
    }
    if (r?.Sentido !== undefined && !SENTIDOS.includes(r.Sentido)) {
      console.error(`❌ Enrutador, ${nombre}: Sentido must be Par or Impar`);
      return null;
    }
    const condiciones = Array.isArray(r?.Condiciones) ? r.Condiciones : [];
    for (const c of condiciones) {
      if (!CONDICIONES[c?.Tipo] || typeof c.Estación !== "string") {
        console.error(`❌ Enrutador, ${nombre}: invalid condition ${JSON.stringify(c)} (Tipo: ${Object.keys(CONDICIONES).join(", ")}; Estación required)`);
        return null;
      }
    }
    const rutas = [];
    for (const comando of Array.isArray(r?.Rutas) ? r.Rutas : []) {
      const refs = typeof comando === "string" ? this.referencias(comando) : [];
      if (refs.length < 2) {
        console.error(`❌ Enrutador, ${nombre}: invalid route "${comando}"`);
        continue;
      }
      const texto = comando.trim().split(/\s+/).join(" ");
      if (rutasConocidas && !rutasConocidas.has(texto)) console.warn(`⚠️ Enrutador, ${nombre}: route "${texto}" not found in the ENCEs`);
      const destino = refs[refs.length - 1];
      rutas.push({ comando: texto, destino: `${destino.dep}:${destino.id}` });
    }
    if (rutas.length === 0) {
      console.error(`❌ Enrutador, ${nombre}: no Rutas`);
      return null;
    }
    return { nombre, tren, sentido: r.Sentido ?? null, condiciones, rutas };
  }

  // Route commands of every rule, for the zonas.
  comandos() {
    return this.disparadores.flatMap((d) => d.reglas.flatMap((r) => r.rutas.map((ruta) => ruta.comando)));
  }

  iniciar() {
    if (this.disparadores.length === 0) return;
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

  // Trains in each trigger, from the numerador.
  actualizar() {
    const presentes = new Map();
    for (const d of this.disparadores) {
      for (const idCV of d.cvs) {
        for (const t of this.numerador.cvs[idCV]?.Trenes ?? []) {
          const clave = `${d.id}|${t.Id}`;
          const p = presentes.get(clave);
          if (!p) presentes.set(clave, { disparador: d, tren: String(t.Id), sentido: t.Sentido ?? null });
          else if (!p.sentido && t.Sentido) p.sentido = t.Sentido;
        }
      }
    }
    for (const [clave, est] of this.estados) {
      if (presentes.has(clave)) continue;
      this.cancelar(est);
      this.estados.delete(clave);
      console.log(`🚦 Enrutador: tren ${est.tren} sale de ${est.disparador.nombre}`);
    }
    for (const [clave, p] of presentes) {
      let est = this.estados.get(clave);
      if (!est) {
        est = {
          ...p,
          orden: ++this.secuencia,
          regla: null,
          condiciones: false,
          fase: "esperando", // esperando | pidiendo | reintento | concedida | cancelada
          indice: 0,
          rechazos: 0,
          avisado: false,
          comando: null,
          timer: null,
        };
        this.estados.set(clave, est);
        console.log(`🚦 Enrutador: tren ${est.tren} entra en ${est.disparador.nombre}`);
      }
      est.sentido = p.sentido;
    }
    this.avanzar();
  }

  // Trains waiting to request, earliest first.
  avanzar() {
    const estados = [...this.estados.values()].sort((a, b) => a.orden - b.orden);
    for (const est of estados) {
      if (est.fase !== "esperando") continue;
      if (!est.regla) {
        est.regla = est.disparador.reglas.find((r) => this.coincide(r, est)) ?? null;
        if (!est.regla) continue;
        console.log(`🚦 Enrutador: tren ${est.tren}, ${est.regla.nombre}`);
      }
      if (!est.condiciones) {
        est.condiciones = est.regla.condiciones.every((c) => this.condicion(c, est));
        if (!est.condiciones) continue;
      }
      this.intentar(est);
    }
  }

  coincide(regla, est) {
    if (regla.tren && !regla.tren.test(est.tren)) return false;
    if (regla.sentido && regla.sentido !== est.sentido) return false;
    return true;
  }

  condicion(c, est) {
    try {
      return !!this.horario[CONDICIONES[c.Tipo]](c.Tren !== undefined ? String(c.Tren) : est.tren, c.Estación);
    } catch (err) {
      console.error("❌ Enrutador: timetable condition failed:", err.message);
      return false;
    }
  }

  // Whether the train may request the route now: its zona has the enrutador
  // active and no earlier train without a route may request its destination.
  disponible(est, ruta) {
    if (!this.activo(ruta.comando)) return false;
    for (const otro of this.estados.values()) {
      if (otro === est || otro.orden > est.orden || !otro.regla || otro.fase === "concedida") continue;
      if (otro.regla.rutas.some((r) => r.destino === ruta.destino && this.activo(r.comando))) return false;
    }
    return true;
  }

  // Requests the next available route of the train, from est.indice.
  intentar(est) {
    const rutas = est.regla.rutas;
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
      this.log(`Enrutador: ninguna ruta aceptada para el tren ${est.tren}; reintentando cada ${REINTENTO_MS / 1000} s`);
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
    this.log(`Enrutador: ${est.comando} (tren ${est.tren})`);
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

  // Trains in the triggers, for debugging.
  estado() {
    return [...this.estados.values()].map((e) => ({
      Disparador: e.disparador.nombre, Tren: e.tren, Sentido: e.sentido, Regla: e.regla?.nombre ?? null,
      Condiciones: e.condiciones, Fase: e.fase, Comando: e.comando,
    }));
  }
}

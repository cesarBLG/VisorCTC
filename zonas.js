// ---- Zonas de control ----
// A zona groups the elements a user controls. By default a zona covers the
// dependencia with its same ID; it can also cover several dependencias
// ("Dependencias") and/or single elements ("Elementos", as "DEP:ID": agujas,
// bloqueos, señales...). An element listed in a zona's Elementos belongs to
// that zona even if its dependencia is in another one.
//
// Control belongs to users, not to clients: every client of the controlling
// user whose banda contains the zona may command it. Only Supervisor and
// Operador users take zonas (Espectador only watches):
// - A new client of such a user takes every zona of its banda it may take:
//   free ones, and those offered to anyone or to that user.
// - The controller can offer (ceder) the zona to anyone or to a given active
//   user (one with a client whose banda contains the zona): an Operador only
//   to a Supervisor, a Supervisor to any Operador or Supervisor. While offered, the recipients can take it and the controller
//   keeps it until then; the controller can cancel the offer.
// - A Supervisor can take (retirar) any zona from whoever controls it.
// - A zona becomes free when its controller has no client left whose banda
//   contains it.
// - The enrutador can run in a zona if the numerador is active and some route
//   of the enrutador starts in it; it is active by default, and the
//   controller can deactivate and activate it.
//
// Clients are opaque objects (the WebSocket connections); each one must carry
// its banda as client.banda ({ dependencias: Set | null }) and its user as
// client.usuario ({ nombre, rol }).

import { puedeOperar } from "./usuarios.js";

const esSupervisor = (client) => client.usuario?.rol === "Supervisor";

export default class Zonas {
  constructor(cfgZonas, { numeracion = false, dependenciasConocidas = new Set() } = {}) {
    this.zonas = new Map(); // id -> zona
    this.porDependencia = new Map(); // dependencia -> zona
    this.porElemento = new Map(); // "DEP:ID" -> zona
    this.numeracion = numeracion;
    this.dependenciasConocidas = dependenciasConocidas;

    for (const [id, cfg] of Object.entries(cfgZonas || {})) {
      const c = cfg || {};
      if (c.Dependencias !== undefined && !Array.isArray(c.Dependencias)) {
        console.error(`❌ Zona "${id}": Dependencias must be a list of dependencia IDs`);
        continue;
      }
      if (c.Elementos !== undefined && !Array.isArray(c.Elementos)) {
        console.error(`❌ Zona "${id}": Elementos must be a list of "DEP:ID" element IDs`);
        continue;
      }
      // Only a zona with nothing configured defaults to its own dependencia.
      const dependencias = c.Dependencias ?? (c.Elementos ? [] : [id]);
      const elementos = c.Elementos ?? [];
      const zona = {
        id,
        nombre: c.Nombre ?? id,
        dependencias: new Set(),
        elementos: new Set(),
        // Every dependencia the zona touches (whole or in part): decides the
        // bandas it belongs to and its communication status.
        todas: new Set(),
        controlador: null, // user name
        ofrecida: false,
        destinatario: null, // user the zona is offered to (null: anyone)
        enrutable: false, // some route of the enrutador starts in the zona
        enrutador: false, // the enrutador is active in the zona
      };
      for (const dep of dependencias) {
        const otra = this.porDependencia.get(dep);
        if (otra) {
          console.error(`❌ Zona "${id}": dependencia "${dep}" already belongs to zona "${otra.id}"`);
          continue;
        }
        if (dependenciasConocidas.size && !dependenciasConocidas.has(dep)) {
          console.warn(`⚠️ Zona "${id}": dependencia "${dep}" not found in any ENCE`);
        }
        this.porDependencia.set(dep, zona);
        zona.dependencias.add(dep);
        zona.todas.add(dep);
      }
      for (const el of elementos) {
        const sep = typeof el === "string" ? el.indexOf(":") : -1;
        if (sep <= 0 || sep === el.length - 1) {
          console.error(`❌ Zona "${id}": invalid element "${el}" (expected "DEP:ID")`);
          continue;
        }
        const otra = this.porElemento.get(el);
        if (otra) {
          console.error(`❌ Zona "${id}": element "${el}" already belongs to zona "${otra.id}"`);
          continue;
        }
        this.porElemento.set(el, zona);
        zona.elementos.add(el);
        zona.todas.add(el.slice(0, sep));
      }
      this.zonas.set(id, zona);
    }
  }

  get activo() {
    return this.zonas.size > 0;
  }

  // Zona of the first element of a command (the start of a route), or null.
  zonaComando(comando) {
    const ref = this.referencias(comando)[0];
    return ref ? this.zonaDe(ref.dep, ref.id) : null;
  }

  // comandos: the route commands of the enrutador (none without numerador).
  // The zonas they start in may run the enrutador, active by default.
  configurarEnrutador(comandos) {
    for (const comando of comandos) {
      const zona = this.zonaComando(comando);
      if (zona) zona.enrutable = zona.enrutador = true;
    }
  }

  // Whether the enrutador may send this route command: active in its zona.
  // Routes outside every zona (or without zonas) are always active.
  enrutadorActivo(comando) {
    const zona = this.zonaComando(comando);
    return !zona || zona.enrutador;
  }

  puedeActivarEnrutador(client, zona) {
    return zona.enrutable && !zona.enrutador && puedeOperar(client.usuario) && this.controla(client, zona);
  }

  puedeDesactivarEnrutador(client, zona) {
    return zona.enrutable && zona.enrutador && puedeOperar(client.usuario) && this.controla(client, zona);
  }

  // A banda contains a zona if it regulates any dependencia the zona touches.
  enBanda(zona, banda) {
    if (!banda?.dependencias) return true;
    for (const dep of zona.todas) if (banda.dependencias.has(dep)) return true;
    return false;
  }

  // Zona of an element (id null: the dependencia itself). Null if none.
  zonaDe(dep, id) {
    return (id != null && this.porElemento.get(`${dep}:${id}`)) || this.porDependencia.get(dep) || null;
  }

  // Elements referenced by a command: "MANDO DEP [ID ...] [DEP2 ID ...]".
  // A token naming a known dependencia (and followed by another token)
  // switches the dependencia of the following IDs.
  referencias(comando) {
    const tokens = String(comando ?? "").trim().split(/\s+/).filter(Boolean);
    if (tokens.length < 2) return [];
    let dep = tokens[1];
    const refs = [];
    for (let i = 2; i < tokens.length; i++) {
      const t = tokens[i];
      if (i + 1 < tokens.length && (this.dependenciasConocidas.has(t) || this.porDependencia.has(t))) {
        dep = t;
        continue;
      }
      refs.push({ dep, id: t });
    }
    if (refs.length === 0) refs.push({ dep, id: null });
    return refs;
  }

  // Whether the client may command the zona: its user controls it and the
  // client's banda contains it.
  controla(client, zona) {
    return zona.controlador != null && zona.controlador === client.usuario?.nombre && this.enBanda(zona, client.banda);
  }

  // Zona the client lacks in order to send this command, or null if it may
  // send it. Elements that belong to no zona are not restricted.
  zonaNoControlada(client, comando) {
    if (!this.activo) return null;
    for (const { dep, id } of this.referencias(comando)) {
      const zona = this.zonaDe(dep, id);
      if (zona && !this.controla(client, zona)) return zona;
    }
    return null;
  }

  // Id is "DEP:ID", as used by the numerador.
  zonaNoControladaElemento(client, elemento) {
    if (!this.activo) return null;
    const s = String(elemento ?? "");
    const sep = s.indexOf(":");
    const zona = sep > 0 ? this.zonaDe(s.slice(0, sep), s.slice(sep + 1)) : this.zonaDe(s, null);
    return zona && !this.controla(client, zona) ? zona : null;
  }

  static liberar(zona) {
    zona.controlador = null;
    zona.ofrecida = false;
    zona.destinatario = null;
  }

  static asignar(zona, nombre) {
    zona.controlador = nombre;
    zona.ofrecida = false;
    zona.destinatario = null;
  }

  // A new client takes every zona of its banda that its user may take.
  conectar(client) {
    for (const zona of this.zonas.values()) {
      if (this.puedeTomar(client, zona)) Zonas.asignar(zona, client.usuario.nombre);
    }
  }

  // otros: the clients still connected.
  desconectar(client, otros) {
    const nombre = client.usuario?.nombre;
    for (const zona of this.zonas.values()) {
      if (zona.controlador == null || zona.controlador !== nombre) continue;
      if (!otros.some((c) => c !== client && this.controla(c, zona))) Zonas.liberar(zona);
    }
  }

  // Free (not offered to someone else) or offered to anyone or to this user.
  puedeTomar(client, zona) {
    const nombre = client.usuario?.nombre;
    if (!puedeOperar(client.usuario) || !this.enBanda(zona, client.banda) || zona.controlador === nombre) return false;
    if (zona.ofrecida) return zona.destinatario == null || zona.destinatario === nombre;
    return !zona.controlador;
  }

  // Offer one's own zona to anyone.
  puedeCeder(client, zona) {
    return puedeOperar(client.usuario) && this.controla(client, zona) && !zona.ofrecida;
  }

  // A Supervisor offers a zona it controls to anyone or to a user (also to
  // change the recipient of an offer).
  puedeOfrecer(client, zona) {
    return esSupervisor(client) && this.controla(client, zona);
  }

  // A Supervisor takes a zona it could not take otherwise.
  puedeRetirar(client, zona) {
    return esSupervisor(client) && this.enBanda(zona, client.banda) &&
      !!zona.controlador && zona.controlador !== client.usuario.nombre && !this.puedeTomar(client, zona);
  }

  // Cancel an offer: the controller.
  puedeAnular(client, zona) {
    return zona.ofrecida && this.controla(client, zona);
  }

  // Users the client may offer the zona to by name: the active users (those
  // with a client whose banda contains the zona) that may operate, but the
  // client's own; for an Operador, only Supervisors. clientes: the connected
  // clients.
  destinatarios(client, zona, clientes) {
    if (!this.puedeOfrecer(client, zona) && !this.puedeCeder(client, zona)) return [];
    const nombres = new Set();
    for (const c of clientes) {
      const u = c.usuario;
      if (!puedeOperar(u) || u.nombre === client.usuario.nombre || !this.enBanda(zona, c.banda)) continue;
      if (esSupervisor(client) || esSupervisor(c)) nombres.add(u.nombre);
    }
    return [...nombres].sort((a, b) => a.localeCompare(b, "es"));
  }

  // Returns whether the action was done. destinatario: for "ceder", the name
  // of the user the zona is offered to (null: anyone). clientes: the
  // connected clients.
  accion(client, accion, id, destinatario = null, clientes = []) {
    const zona = this.zonas.get(id);
    if (!zona) return false;
    switch (accion) {
      case "tomar":
        if (!this.puedeTomar(client, zona)) return false;
        Zonas.asignar(zona, client.usuario.nombre);
        return true;
      case "retirar":
        if (!this.puedeRetirar(client, zona)) return false;
        Zonas.asignar(zona, client.usuario.nombre);
        return true;
      case "ceder":
        if (!this.puedeOfrecer(client, zona) && !this.puedeCeder(client, zona)) return false;
        if (destinatario != null && !this.destinatarios(client, zona, clientes).includes(destinatario)) return false;
        zona.ofrecida = true;
        zona.destinatario = destinatario;
        return true;
      case "anular":
        if (!this.puedeAnular(client, zona)) return false;
        zona.ofrecida = false;
        zona.destinatario = null;
        return true;
      case "activar_enrutador":
        if (!this.puedeActivarEnrutador(client, zona)) return false;
        zona.enrutador = true;
        return true;
      case "desactivar_enrutador":
        if (!this.puedeDesactivarEnrutador(client, zona)) return false;
        zona.enrutador = false;
        return true;
    }
    return false;
  }

  // Zonas of the banda, ordered as the banda lists its dependencias: a zona
  // goes where the first dependencia it touches is listed. Ties, and a banda
  // with every dependencia, keep the configuration order.
  zonasDeBanda(banda) {
    const zonas = [...this.zonas.values()].filter((zona) => this.enBanda(zona, banda));
    if (!banda?.dependencias) return zonas;
    const posicion = new Map([...banda.dependencias].map((dep, i) => [dep, i]));
    const primera = (zona) => Math.min(...[...zona.todas].map((dep) => posicion.get(dep) ?? Infinity));
    return zonas.map((zona) => [primera(zona), zona]).sort((a, b) => a[0] - b[0]).map(([, zona]) => zona);
  }

  // Zonas of the client's banda, as seen by that client. clientes: the
  // connected clients.
  mensajePara(client, clientes = []) {
    const zonas = [];
    for (const zona of this.zonasDeBanda(client.banda)) {
      const propia = this.controla(client, zona);
      const tomar = this.puedeTomar(client, zona);
      zonas.push({
        Id: zona.id,
        Nombre: zona.nombre,
        Dependencias: [...zona.todas],
        // controlada: by this user; cedida: offered by this user (which
        // still controls it); ofrecida: this user may take it;
        // no_controlada: free or controlled by another user.
        Estado: propia ? (zona.ofrecida ? "cedida" : "controlada") : zona.ofrecida && tomar ? "ofrecida" : "no_controlada",
        Propia: propia,
        Controlador: zona.controlador,
        Ofrecida: zona.ofrecida,
        Destinatario: zona.destinatario,
        Tomar: tomar,
        Ceder: this.puedeCeder(client, zona),
        Ofrecer: this.puedeOfrecer(client, zona),
        Retirar: this.puedeRetirar(client, zona),
        Anular: this.puedeAnular(client, zona),
        // Users this client may offer the zona to by name.
        Destinatarios: this.destinatarios(client, zona, clientes),
        // "manual" | "SGR" | "CTC"
        Numeracion: this.numeracion ? "CTC" : "manual",
        Enrutamiento: zona.enrutador ? "CTC" : "manual",
        ActivarEnrutador: this.puedeActivarEnrutador(client, zona),
        DesactivarEnrutador: this.puedeDesactivarEnrutador(client, zona),
      });
    }
    return { type: "zonas", zonas };
  }
}

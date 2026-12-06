// ---- Zonas de control ----
// A zona groups the elements an operator (a connected client) controls. By
// default a zona covers the dependencia with its same ID; it can also cover
// several dependencias ("Dependencias") and/or single elements ("Elementos",
// as "DEP:ID": agujas, bloqueos, señales...). An element listed in a zona's
// Elementos belongs to that zona even if its dependencia is in another one.
//
// The first client to open a banda that contains a free zona takes control of
// it. The controller can offer (ceder) the zona; while offered, any client
// whose banda contains it can take it (and the controller can take it back).
// When a client disconnects its zonas become free (no controller).
//
// Clients are opaque objects (the WebSocket connections); each one must carry
// its banda as client.banda ({ dependencias: Set | null }).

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
        controlador: null,
        ofrecida: false,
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

  // Zona the client lacks in order to send this command, or null if it may
  // send it. Elements that belong to no zona are not restricted.
  zonaNoControlada(client, comando) {
    if (!this.activo) return null;
    for (const { dep, id } of this.referencias(comando)) {
      const zona = this.zonaDe(dep, id);
      if (zona && zona.controlador !== client) return zona;
    }
    return null;
  }

  // Id is "DEP:ID", as used by the numerador.
  zonaNoControladaElemento(client, elemento) {
    if (!this.activo) return null;
    const s = String(elemento ?? "");
    const sep = s.indexOf(":");
    const zona = sep > 0 ? this.zonaDe(s.slice(0, sep), s.slice(sep + 1)) : this.zonaDe(s, null);
    return zona && zona.controlador !== client ? zona : null;
  }

  // A new client gets every free zona of its banda.
  conectar(client) {
    for (const zona of this.zonas.values()) {
      if (!zona.controlador && this.enBanda(zona, client.banda)) {
        zona.controlador = client;
        zona.ofrecida = false;
      }
    }
  }

  desconectar(client) {
    for (const zona of this.zonas.values()) {
      if (zona.controlador === client) {
        zona.controlador = null;
        zona.ofrecida = false;
      }
    }
  }

  puedeTomar(client, zona) {
    return this.enBanda(zona, client.banda) && (!zona.controlador || zona.ofrecida);
  }

  puedeCeder(client, zona) {
    return zona.controlador === client && !zona.ofrecida;
  }

  // Take a free or offered zona (taking back one's own offered zona cancels the offer).
  tomar(client, id) {
    const zona = this.zonas.get(id);
    if (!zona || !this.puedeTomar(client, zona)) return false;
    zona.controlador = client;
    zona.ofrecida = false;
    return true;
  }

  ceder(client, id) {
    const zona = this.zonas.get(id);
    if (!zona || !this.puedeCeder(client, zona)) return false;
    zona.ofrecida = true;
    return true;
  }

  // Zonas of the client's banda, as seen by that client.
  mensajePara(client) {
    const zonas = [];
    for (const zona of this.zonas.values()) {
      if (!this.enBanda(zona, client.banda)) continue;
      const propia = zona.controlador === client;
      zonas.push({
        Id: zona.id,
        Nombre: zona.nombre,
        Dependencias: [...zona.todas],
        // controlada: by this client; cedida: offered by this client (which
        // still controls it); ofrecida: offered by another client;
        // no_controlada: free or controlled by another client.
        Estado: propia ? (zona.ofrecida ? "cedida" : "controlada") : zona.ofrecida ? "ofrecida" : "no_controlada",
        Propia: propia,
        Tomar: this.puedeTomar(client, zona),
        Ceder: this.puedeCeder(client, zona),
        // "manual" | "SGR" | "CTC"
        Numeracion: this.numeracion ? "CTC" : "manual",
        Enrutamiento: "manual",
      });
    }
    return { type: "zonas", zonas };
  }
}

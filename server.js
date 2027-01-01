import express from "express";
import { WebSocketServer } from "ws";
import path from "path";
import { fileURLToPath } from "url";
import fs from "fs";
import mqtt from "mqtt";
import numerador from "./numerador.js";
import replaceUseWithGroups from "./convertSvg.js";
import Zonas from "./zonas.js";
import calcularRutas from "./rutas.js";
import Enrutador from "./enrutador.js";
import Planificador from "./planificador.js";
import Horario from "./horario.js";
import {
  ROLES, puedeOperar, verificar, Sesiones, leerCookie, leerUsuarios, guardarUsuario, borrarUsuario, ErrorUsuario,
  COOKIE, DURACION_SESION,
} from "./usuarios.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const port = Number(process.env.PORT) || 8080;

// ---- Configuration ----
const defaultConfigPath = path.join(__dirname, "config", "ctc.json");
const configArg = process.argv[2];
const configPath = configArg ? (path.isAbsolute(configArg) ? configArg : path.resolve(process.cwd(), configArg)) : defaultConfigPath;

let config = {};
try {
  config = JSON.parse(fs.readFileSync(configPath, "utf8"));
  console.log(`✅ Config loaded from ${configPath}`);
} catch (err) {
  console.error(`❌ Could not load config from ${configPath}:`, err.message);
}

// ---- Usuarios ----
// Registered users (Supervisor / Operador / Espectador) in a text file; any
// other client is a guest with the role RolInvitado.
const ficheroUsuarios = config.Usuarios || path.join(path.dirname(configPath), "usuarios.txt");
const rolInvitado = config.RolInvitado ?? "Espectador";
if (!ROLES.includes(rolInvitado)) {
  console.error(`❌ RolInvitado must be one of ${ROLES.join(", ")}: guests will be Espectador`);
}
const ROL_INVITADO = ROLES.includes(rolInvitado) ? rolInvitado : "Espectador";
if (!fs.existsSync(ficheroUsuarios)) {
  console.warn(`⚠️ Users file ${ficheroUsuarios} not found: only guests (${ROL_INVITADO}) can connect. Add users with: node usuarios.js alta <usuario> <rol> ${ficheroUsuarios}`);
}
const sesiones = new Sesiones(ficheroUsuarios, path.join(path.dirname(ficheroUsuarios), "sesiones.key"));
let numInvitado = 0;

// ---- MQTT Setup ----
const mqttUrl = config.MQTT?.Host || "mqtt://localhost:1883";
const mqttClient = mqtt.connect(mqttUrl, {
  will: {
    topic: 'desconexion',
    payload: 'fec_ctc',
    qos: 0,
    retain: false
  }
});

// ---- Bandas de regulación ----
// The client is served at the root and picks the banda to show; each banda has
// its own layout SVG and data below /api/bandas/<nombre>. A top-level "Layout"
// (or no "Bandas" at all) adds the banda BANDA_PRINCIPAL with every dependencia.
// nombre -> { nombre, titulo, layout, svgCode, dependencias, cvs, cejes, rutas }
// dependencias: IDs of the dependencias (stations) of the banda; null means all.
const bandas = new Map();
const BANDA_PRINCIPAL = "principal";
const RESERVED_NAMES = new Set(["api", "assets", ...(config.Layout || !config.Bandas ? [BANDA_PRINCIPAL] : [])]);
for (const [nombre, banda] of Object.entries(config.Bandas || {})) {
  if (!/^[A-Za-z0-9_-]+$/.test(nombre) || RESERVED_NAMES.has(nombre)) {
    console.error(`❌ Invalid banda name "${nombre}": use letters, digits, "-" or "_" (not ${[...RESERVED_NAMES].map((n) => `"${n}"`).join(", ")})`);
    continue;
  }
  if (!banda?.Layout) {
    console.error(`❌ Banda "${nombre}" has no Layout`);
    continue;
  }
  if (banda.Dependencias !== undefined && !Array.isArray(banda.Dependencias)) {
    console.error(`❌ Banda "${nombre}": Dependencias must be a list of dependencia IDs`);
    continue;
  }
  bandas.set(nombre, {
    nombre,
    // Pretty name for the browser tab and the banda list.
    titulo: typeof banda.Nombre === "string" && banda.Nombre ? banda.Nombre : nombre,
    layout: banda.Layout,
    svgCode: null,
    dependencias: banda.Dependencias ? new Set(banda.Dependencias) : null,
    cvs: [],
    cejes: [],
    rutas: [],
  });
}
if (config.Layout || !config.Bandas) {
  bandas.set(BANDA_PRINCIPAL, {
    nombre: BANDA_PRINCIPAL,
    titulo: "Principal",
    layout: config.Layout || "config/layout.svg",
    svgCode: null, dependencias: null, cvs: [], cejes: [], rutas: [],
  });
}

function loadSvg(banda)
{
  try {
    const newSvgCode = fs.readFileSync(banda.layout, "utf8");
    banda.svgCode = replaceUseWithGroups(newSvgCode);
    console.log(`SVG loaded: ${banda.layout}`);
  }
  catch(err) {
    console.error(`❌ Could not load SVG ${banda.layout}:`, err.message);
  }
}
for (const banda of bandas.values()) {
  loadSvg(banda);
  try {
    fs.watch(banda.layout, (eventType, file) => {
      if (file && eventType === "change") {
        loadSvg(banda);
      }
    });
  } catch (err) {
    console.error(`❌ Could not watch SVG ${banda.layout}:`, err.message);
  }
}

// ---- Express Setup ----
const clientDist = path.join(__dirname, "client/dist");

// ---- Users API ----
// The session cookie is shared by every banda (Path=/). After a login the
// client reconnects its WebSocket to act as the new user.
const apiUsuarios = express.Router();
const usuarioSesion = (req) => sesiones.usuario(leerCookie(req.headers.cookie, COOKIE));
const opcionesCookie = (req) => ({ httpOnly: true, sameSite: "strict", secure: req.secure, path: "/" });
const iniciarSesion = (req, res, u) => res.cookie(COOKIE, sesiones.crear(u), { ...opcionesCookie(req), maxAge: DURACION_SESION });
// Answers bad requests (ErrorUsuario) with their message.
const manejar = (fn) => async (req, res) => {
  try {
    await fn(req, res);
  } catch (err) {
    if (err instanceof ErrorUsuario) return res.status(400).json({ error: err.message });
    console.error("❌ Users API:", err);
    res.status(500).json({ error: "Error del servidor" });
  }
};
// Only for Supervisors (as stored in the users file now).
const soloSupervisor = (req, res, next) => {
  const u = usuarioSesion(req);
  if (u?.rol !== "Supervisor") return res.status(403).json({ error: "Solo para supervisores" });
  req.usuario = u;
  next();
};

apiUsuarios.post("/login", express.json(), manejar(async (req, res) => {
  const { usuario, password } = req.body || {};
  const u = await verificar(ficheroUsuarios, usuario, password);
  if (!u) {
    console.warn(`⚠️ Failed login for user "${String(usuario ?? "")}"`);
    return res.status(401).json({ error: "Usuario o contraseña incorrectos" });
  }
  console.log(`🔑 Login: ${u.nombre} (${u.rol})`);
  iniciarSesion(req, res, u);
  res.json({ Nombre: u.nombre, Rol: u.rol });
}));
apiUsuarios.post("/logout", (req, res) => {
  res.clearCookie(COOKIE, opcionesCookie(req));
  res.json({});
});
// Change one's own password. The sessions of the user are bound to its
// password, so the others end; this one gets a new cookie.
apiUsuarios.post("/password", express.json(), manejar(async (req, res) => {
  const { actual, nueva } = req.body || {};
  const u = usuarioSesion(req);
  if (!u) return res.status(401).json({ error: "Inicie sesión con un usuario registrado" });
  if (!(await verificar(ficheroUsuarios, u.nombre, actual))) {
    return res.status(403).json({ error: "Contraseña actual incorrecta" });
  }
  const nuevo = await guardarUsuario(ficheroUsuarios, u.nombre, u.rol, nueva);
  console.log(`🔑 Password changed: ${u.nombre}`);
  iniciarSesion(req, res, nuevo);
  res.json({});
}));
// Operadores, managed by Supervisors.
apiUsuarios.get("/operadores", soloSupervisor, (req, res) => {
  const operadores = [...leerUsuarios(ficheroUsuarios).values()].filter((u) => u.rol === "Operador");
  res.json(operadores.map((u) => u.nombre).sort((a, b) => a.localeCompare(b, "es")));
});
apiUsuarios.post("/operadores", soloSupervisor, express.json(), manejar(async (req, res) => {
  const { usuario, password } = req.body || {};
  await guardarUsuario(ficheroUsuarios, usuario, "Operador", password, { crear: true });
  console.log(`👤 Operador ${usuario} created by ${req.usuario.nombre}`);
  res.json({});
}));
apiUsuarios.delete("/operadores/:nombre", soloSupervisor, manejar(async (req, res) => {
  const nombre = req.params.nombre;
  if (leerUsuarios(ficheroUsuarios).get(nombre)?.rol !== "Operador") {
    return res.status(404).json({ error: `No existe el operador ${nombre}` });
  }
  borrarUsuario(ficheroUsuarios, nombre);
  console.log(`👤 Operador ${nombre} deleted by ${req.usuario.nombre}`);
  // Its clients reconnect as guests (their session is no longer valid).
  wss.clients.forEach((c) => {
    if (!c.usuario.invitado && c.usuario.nombre === nombre) c.close(4001, "Usuario eliminado");
  });
  res.json({});
}));

// ---- Bandas API ----
// The list of bandas, for the client's selector, and the data of each one.
app.get("/api/bandas", (req, res) => {
  res.json([...bandas.values()].map(({ nombre, titulo }) => ({ Id: nombre, Nombre: titulo })));
});
const apiBanda = express.Router({ mergeParams: true });
apiBanda.use((req, res, next) => {
  req.banda = bandas.get(req.params.banda);
  if (!req.banda) return res.status(404).json({ error: `No existe la banda ${req.params.banda}` });
  next();
});
apiBanda.get("/layout.svg", (req, res) => {
  res.type("image/svg+xml").send(req.banda.svgCode);
});
apiBanda.get("/cv", (req, res) => res.json(req.banda.cvs));
apiBanda.get("/cejes", (req, res) => res.json(req.banda.cejes));
apiBanda.get("/rutas", (req, res) => res.json(req.banda.rutas));
app.use("/api/bandas/:banda", apiBanda);
app.use("/api", apiUsuarios);

// The client, at the root.
app.use(express.static(clientDist));

// Old per-banda addresses (/<banda>/) open the client on that banda.
app.get("/:banda{/}", (req, res, next) => {
  if (!bandas.has(req.params.banda)) return next();
  res.redirect(301, `/?banda=${encodeURIComponent(req.params.banda)}`);
});

const server = app.listen(port, () => {
  console.log(`🚉 Server running at http://localhost:${port}`);
  for (const nombre of bandas.keys()) {
    console.log(`   ${nombre} → http://localhost:${port}/?banda=${encodeURIComponent(nombre)}`);
  }
});

// ---- WebSocket Setup ----
// A single endpoint, /api?banda=<nombre>: the client tells the banda it shows.
// All the bandas share the same state.
const wss = new WebSocketServer({ noServer: true });
server.on("upgrade", (req, socket, head) => {
  const { pathname, searchParams } = new URL(req.url, "http://localhost");
  const banda = bandas.get(searchParams.get("banda"));
  if (pathname !== "/api" || !banda) {
    socket.destroy();
    return;
  }
  wss.handleUpgrade(req, socket, head, (ws) => {
    ws.banda = banda;
    // The session's user, or a new guest for each client.
    const u = sesiones.usuario(leerCookie(req.headers.cookie, COOKIE));
    ws.usuario = u ? { nombre: u.nombre, rol: u.rol, invitado: false }
      : { nombre: `Invitado ${++numInvitado}`, rol: ROL_INVITADO, invitado: true };
    wss.emit("connection", ws, req);
  });
});

// ---- MQTT Setup ----
mqttClient.on("connect", () => {
  console.log(`✅ Connected to MQTT broker at ${mqttUrl}`);
  mqttClient.publish("desconexion/fec_ctc", "fec/CTC", { qos: 0, retain: true });
  mqttClient.subscribe("remota/+");
  mqttClient.subscribe("gestor_conexion");
  mqttClient.subscribe("log");
  mqttClient.subscribe("numerador");
});

const datosRemota = {};
const mainConnectionState = {
  gestor_conectado: true
};

const broadcastClients = (msg) => {
  wss.clients.forEach((client) => {
    if (client.readyState === 1) {
      client.send(JSON.stringify(msg));
    }
  });
}

const cfgNumerador = [];
const topologiaConfigs = Array.isArray(config.ENCEs) ? config.ENCEs : [];
for (const cfgFile of topologiaConfigs) {
  try {
    const cfg = JSON.parse(fs.readFileSync(cfgFile, "utf8"));
    cfgNumerador.push(cfg);
  } catch (err) {
    console.error(`Error loading topology config ${cfgFile}:`, err.message);
  }
}
// Routes of each banda (those starting in its dependencias), with their
// sections, for the client's route preview. Computed before the numerador,
// which normalizes the configs in place.
const todasRutas = calcularRutas(cfgNumerador);
for (const banda of bandas.values()) {
  banda.rutas = todasRutas.filter((r) => !banda.dependencias || banda.dependencias.has(r.Inicio.split(":")[0]));
}
const numeradorTrenes = config.Numerador ? new numerador(cfgNumerador, broadcastClients) : null;

// CVs and contadores de ejes of each banda: only those of its dependencias.
const dependenciasConocidas = new Set();
for (const cfg of cfgNumerador) {
  if (!cfg.Dependencias) continue;
  for (const [depId, dependencia] of Object.entries(cfg.Dependencias)) {
    dependenciasConocidas.add(depId);
    if (dependencia.Controlada === false || !dependencia.CVs) continue;
    for (const banda of bandas.values()) {
      if (banda.dependencias && !banda.dependencias.has(depId)) continue;
      for (const [cvId, cv] of Object.entries(dependencia.CVs)) {
        if (cv.ContadoresEjes)
        {
          for (const cejesId of Object.keys(cv.ContadoresEjes))
          {
            if (!banda.cejes.includes(cejesId)) banda.cejes.push(cejesId)
          }
        }
        else banda.cvs.push(`${depId}:${cvId}`);
      }
    }
  }
}
for (const banda of bandas.values()) {
  for (const depId of banda.dependencias || []) {
    if (!dependenciasConocidas.has(depId)) {
      console.warn(`⚠️ Banda "${banda.nombre}": dependencia "${depId}" not found in any ENCE`);
    }
  }
}

// ---- Zonas de control ----
const zonas = new Zonas(config.Zonas, { numeracion: !!numeradorTrenes, dependenciasConocidas });
const sendTo = (client, msg) => {
  if (client.readyState === 1) client.send(JSON.stringify(msg));
};
const broadcastZonas = () => {
  if (!zonas.activo) return;
  const clientes = [...wss.clients];
  clientes.forEach((client) => sendTo(client, zonas.mensajePara(client, clientes)));
};
const rechazar = (client, motivo) => {
  sendTo(client, { topic: "log", payload: motivo });
};

// ---- Registro ----
// Dependencias a log message of the interlockings is about. They are
// "<origin>: <text>", where origin is:
// - an element ("DEP:ID") or a dependencia ("DEP"),
// - a route or a command ("I DEP E1 S1/2"), or
// - the client that sent a command, which is then the text ("CTC: I DEP E1 S1/2").
// Empty if it is about none (e.g. "mqtt: disconnected").
const dependenciasLog = (texto) => {
  const conocida = (dep) => dependenciasConocidas.has(dep) || [...bandas.values()].some((b) => b.dependencias?.has(dep));
  const deComando = (comando) => zonas.referencias(comando).map((ref) => ref.dep).filter(conocida);
  const sep = texto.indexOf(": ");
  const origen = sep < 0 ? texto : texto.slice(0, sep);
  if (/\s/.test(origen)) return deComando(origen);
  if (origen.includes(":")) return [origen.split(":")[0]].filter(conocida);
  // The command first: the client may be named as a dependencia.
  const deps = sep < 0 ? [] : deComando(texto.slice(sep + 2));
  return deps.length ? deps : [origen].filter(conocida);
};
// Sends a log message to the clients whose banda has any of the dependencias.
// A banda with every dependencia gets all the messages.
const enviarLog = (texto, dependencias) => {
  wss.clients.forEach((client) => {
    const propias = client.banda.dependencias;
    if (!propias || dependencias.some((dep) => propias.has(dep))) sendTo(client, { topic: "log", payload: texto });
  });
};

const enviarOrden = (comando) => {
  mqttClient.publish("fec/CTC", JSON.stringify({ "Tipo": "EnvíoÓrdenes", "Mensaje": comando }));
};

// ---- Enrutador ----
// Routes set up automatically for the trains of the numerador (enrutador.js).
let enrutador = null;
if (config.Enrutador) {
  if (!numeradorTrenes) {
    console.warn("⚠️ The Enrutador needs the Numerador: disabled");
  } else {
    try {
      const cfgEnrutador = JSON.parse(fs.readFileSync(config.Enrutador, "utf8"));
      // The timetable: inline (Trenes) or in its own file (Horario), reloaded when it changes.
      const leerHorario = () => {
        const json = JSON.parse(fs.readFileSync(cfgEnrutador.Horario, "utf8"));
        return json?.Trenes ?? {};
      };
      let trenes = cfgEnrutador.Trenes;
      if (cfgEnrutador.Horario) {
        try {
          trenes = leerHorario();
        } catch (err) {
          console.error(`❌ Could not load the Horario from ${cfgEnrutador.Horario}:`, err.message);
        }
      }
      const planificador = new Planificador(numeradorTrenes, todasRutas, cfgEnrutador.Estaciones);
      const horario = new Horario({ Estaciones: cfgEnrutador.Estaciones, Trenes: trenes }, { numerador: numeradorTrenes, planificador });
      enrutador = new Enrutador(cfgEnrutador, {
        numerador: numeradorTrenes,
        enviar: enviarOrden,
        activo: (comando) => zonas.enrutadorActivo(comando),
        log: (texto, señal) => enviarLog(texto, [señal.split(":")[0]]),
        // Trains it takes care of: their number in orange.
        atendidos: (trenes) => broadcastClients({ topic: "enrutador", payload: trenes }),
        planificador,
        horario,
      });
      zonas.configurarEnrutador(enrutador.comandos());
      enrutador.iniciar();
      console.log(`✅ Enrutador loaded from ${config.Enrutador}: ${horario.trenes.size} trenes, stations ${[...enrutador.estaciones].join(" ") || "none"}`);
      if (cfgEnrutador.Horario) {
        fs.watchFile(cfgEnrutador.Horario, { interval: 2000 }, () => {
          try {
            const trenesNuevos = leerHorario();
            const antes = new Set(enrutador.comandos());
            enrutador.cargarHorario(trenesNuevos);
            // Zonas with new routes may run the enrutador.
            zonas.configurarEnrutador(enrutador.comandos().filter((c) => !antes.has(c)));
            broadcastZonas();
            console.log(`✅ Horario reloaded from ${cfgEnrutador.Horario}: ${horario.trenes.size} trenes`);
          } catch (err) {
            console.error(`❌ Could not reload the Horario from ${cfgEnrutador.Horario} (the previous one is kept):`, err.message);
          }
        });
      }
    } catch (err) {
      console.error(`❌ Could not load the Enrutador from ${config.Enrutador}:`, err.message);
    }
  }
}

const onMqttError = () => {
  for (const key of Object.keys(datosRemota)) {
    if (Array.isArray(datosRemota[key])) {
      datosRemota[key] = datosRemota[key].map(e => ({
        Id: e.Id,
        Tipo: e.Tipo
      }));
    }
  }
  const toSend = {
    topic: "remota",
    payload: JSON.stringify({
      Tipo: "EstadoCompleto",
      Mensaje: Object.values(datosRemota).flat()
    })
  };
  broadcastClients(toSend);
};

mqttClient.on("error", (err) => {
  console.error("❌ MQTT connection error:", err);
  onMqttError();
});

const handleMessage = (topic, message) => {
  //console.log(`📩 MQTT [${topic}] ${message}`);

  if (topic === "numerador") {
    let data;
    try {
      data = JSON.parse(message);
    } catch (err) {
      console.warn("⚠️ Invalid JSON message:", message);
      return;
    }
    if (data?.Id === undefined || data?.Tren === undefined) {
      console.warn("⚠️ Invalid numerador message:", message);
      return;
    }
    // "T<number>" (as the simulator names its trains) is train <number>.
    const tren = /^[Tt](\d+)$/.exec(String(data.Tren))?.[1] ?? data.Tren;
    numeradorTrenes?.asignarTrenManual(data.Id, tren);
    return;
  }

  if (topic === "log") {
    enviarLog(message, dependenciasLog(message));
    return;
  }

  let toSend = {
    topic: topic,
    payload: message
  };
  const remotaRegex = /^remota\/([A-Za-z0-9_-]+)$/;
  const matchRemota = topic.match(remotaRegex);

  if (matchRemota) {
    const remota = matchRemota[1]; // the captured group
    let parsed;
    try {
      parsed = JSON.parse(message);
    } catch (err) {
      console.warn("⚠️ Invalid JSON message:", message);
      return;
    }
    if (!datosRemota[remota]) datosRemota[remota] = [];
    if (parsed === "desconexion") {
      if (datosRemota[remota]) {
        datosRemota[remota] = datosRemota[remota].map(e => ({
          Id: e.Id,
          Tipo: e.Tipo
        }));
      }
      //console.warn(datosRemota[remota]);
      toSend.payload = JSON.stringify({ Tipo: "EstadoCompleto", Mensaje: datosRemota[remota] });
    } else if (parsed.Tipo === "CambioEstado" || parsed.Tipo === "EstadoCompleto") {
      for (const element of parsed.Mensaje) {
        const existingIndex = datosRemota[remota].findIndex(
          e => e.Id === element.Id && e.Tipo === element.Tipo
        );
        if (element.Tipo === 4) {
          const isOcupado = (e) => /*e.CV_OCUP_TIPO === 0 && */ e.CV_EST === 3 && e.CV_CEJES_PREN === 0;
          const isReservado = (e) => e.CV_EST === 1 || e.CV_EST === 2;
          numeradorTrenes?.onCambioEstadoCV(element.Id, isOcupado(element) ? "Ocupado" : "Libre");
          numeradorTrenes?.onCambioEstadoSeccion(element.Id, isOcupado(element) ? "Ocupado" : isReservado(element) ? "Reservado": "Libre");
        }
        if (element.Tipo === 5) {
          const isOcupado = (e) => e.CVA_EST === 1 && e.CVA_CEJES_PREN === 0;
          numeradorTrenes?.onCambioEstadoCV(element.Id, isOcupado(element) ? "Ocupado" : "Libre");
        }
        if (element.Tipo === 8) {
          const isOcupado = (e) => e.AG_EST === 3;
          const isReservado = (e) => e.AG_EST === 1 || e.AG_EST === 2;
          numeradorTrenes?.onCambioEstadoAguja(element.Id, isOcupado(element) ? "Ocupado" : isReservado(element) ? "Reservado": "Libre", element.AG_DIR === 2 ? "-" : (element.AG_DIR === 1 ? "+" : null));
        }
        if (element.Tipo === 6) {
          const isOcupado = (e) => e.CVX_EST === 3;
          const isReservado = (e) => e.CVX_EST === 1 || e.CVX_EST === 2;
          numeradorTrenes?.onCambioEstadoCV(element.Id, isOcupado(element) ? "Ocupado" : "Libre");
          numeradorTrenes?.onCambioEstadoCruzamiento(element.Id, isOcupado(element) ? "Ocupado" : isReservado(element) ? "Reservado": "Libre", element.CVX_DIR === 2 ? "-" : (element.CVX_DIR === 1 ? "+" : null))
        }
        if (element.Tipo === 14) {
          numeradorTrenes?.onCambioBloqueo(element.Id, (element.BLQ_EST_SAL === 1 || element.BLQ_EST_SAL === 2) ? "Emisor" : (element.BLQ_EST_ENT === 1 ? "Receptor" : null))
        }
        if (element.Tipo === 1) {
          numeradorTrenes?.onCambioEstadoSeñal(element.Id, element.SIG_IND > 1);
        }
        if (element.Tipo === 3) {
          // Pantalla virtual (ERTMS): PV_IND 0 = cerrada
          numeradorTrenes?.onCambioEstadoSeñal(element.Id, element.PV_IND > 0);
        }
        if (existingIndex >= 0) {
          datosRemota[remota][existingIndex] = element;
        } else {
          datosRemota[remota].push(element);
        }
      }
      toSend.payload = JSON.stringify(parsed);
    } else if (parsed.Tipo === "RespuestaÓrdenes" && enrutador?.onRespuesta(parsed.Mensaje)) {
      // Answer to an order of the enrutador: not for the clients.
      return;
    } else if (parsed.Tipo === "RespuestaÓrdenes" && zonas.activo && parsed.Mensaje?.Comando) {
      // Answers (e.g. a pending mando especial) go only to the controller of the zona.
      toSend.topic = "remota";
      wss.clients.forEach((client) => {
        if (!zonas.zonaNoControlada(client, parsed.Mensaje.Comando)) sendTo(client, toSend);
      });
      return;
    }
    toSend.topic = "remota";
  }
  broadcastClients(toSend);
};

mqttClient.on("message", (topic, message) => {
  message = message.toString();
  if (topic === "gestor_conexion") {
    const newOn = message === "on";
    if (newOn !== mainConnectionState.gestor_conectado) {
      console.log("Gestor de conexiones:", message);
      mainConnectionState.gestor_conectado = newOn;
      if (!mainConnectionState.gestor_conectado) onMqttError();
      else mqttClient.publish("fec/CTC", JSON.stringify({ "Tipo": "PeticiónEstadoCompleto" }));
    }
    return;
  }
  if (!mainConnectionState.gestor_conectado) return;
  handleMessage(topic, message);
});

wss.on("connection", (ws) => {
  console.log(`🖥️ WebSocket client connected: ${ws.usuario.nombre} (${ws.usuario.rol}), banda ${ws.banda.nombre}`);
  ws.send(JSON.stringify({ type: "init", message: "Connected to server" }));
  ws.send(JSON.stringify({ type: "usuario", Nombre: ws.usuario.nombre, Rol: ws.usuario.rol, Invitado: ws.usuario.invitado }));
  zonas.conectar(ws);
  broadcastZonas();
  ws.on("close", () => {
    zonas.desconectar(ws, [...wss.clients]);
    broadcastZonas();
  });
  ws.on("message", (msg) => {
    let data;
    try {
      data = JSON.parse(msg);
    } catch (err) {
      console.warn("⚠️ Invalid WebSocket message:", String(msg));
      return;
    }
    if (data === null || typeof data !== "object") {
      console.warn("⚠️ Invalid WebSocket message:", String(msg));
      return;
    }
    console.log(`📨 WebSocket received (${ws.usuario.nombre}):`, data);
    // Espectadores only watch: no commands, numbering nor zona actions.
    if (!puedeOperar(ws.usuario) && ["mando", "numerar", "zona", "mqtt"].includes(data.type)) {
      rechazar(ws, `Acción no permitida al rol ${ws.usuario.rol}`);
      return;
    }
    if (data.type === "mando") {
      const zona = zonas.zonaNoControlada(ws, data.message);
      if (zona) {
        rechazar(ws, `Orden rechazada: ${data.message} (zona ${zona.nombre} no controlada)`);
        return;
      }
      enviarOrden(data.message);
    } else if (data.type === "numerar") {
      if (data.payload?.Id === undefined || data.payload?.Tren === undefined) {
        console.warn("⚠️ Invalid numerar message:", String(msg));
        return;
      }
      const zona = zonas.zonaNoControladaElemento(ws, data.payload?.Id);
      if (zona) {
        rechazar(ws, `Numeración rechazada: ${data.payload.Id} (zona ${zona.nombre} no controlada)`);
        return;
      }
      numeradorTrenes?.asignarTrenManual(data.payload.Id, data.payload.Tren);
    } else if (data.type === "zona") {
      const destinatario = typeof data.Destinatario === "string" ? data.Destinatario : null;
      const ok = zonas.accion(ws, data.accion, data.Id, destinatario, [...wss.clients]);
      if (ok) {
        console.log(`Zona ${data.Id}: ${data.accion}${destinatario ? ` a ${destinatario}` : ""} (${ws.usuario.nombre})`);
        broadcastZonas();
        // An activated zona may have trains waiting.
        if (data.accion === "activar_enrutador") enrutador?.avanzar();
        if (data.accion === "activar_enrutador" || data.accion === "desactivar_enrutador") enrutador?.marcar();
      } else {
        rechazar(ws, `No se puede ${data.accion} la zona ${data.Id}`);
        ws.send(JSON.stringify(zonas.mensajePara(ws)));
      }
    } else if (data.type === "mqtt") {
      if (typeof data.topic !== "string" || typeof data.payload !== "string") {
        console.warn("⚠️ Invalid mqtt message:", String(msg));
        return;
      }
      mqttClient.publish(data.topic, data.payload);
    }
  });
  numeradorTrenes?.sendAll();
  if (enrutador) ws.send(JSON.stringify({ topic: "enrutador", payload: enrutador.atendidos }));
  mqttClient.publish("fec/CTC", JSON.stringify({ "Tipo": "PeticiónEstadoCompleto" }));
});

import { useEffect, useState, useRef } from "react";
import VisorPanelView from './VisorPanelView';
import { renderCvLineal } from './renderers/cvLineal';
import { renderAguja } from './renderers/aguja';
import { renderCruzamiento } from './renderers/cruzamiento';
import { renderSeñal } from './renderers/señal';
import { renderPantalla } from './renderers/pantalla';
import { renderBloqueo } from './renderers/bloqueo';
import { renderEstacion } from './renderers/estacion';
import { renderIMV } from './renderers/imv';
import { renderFMV } from './renderers/fmv';
import { renderPN } from './renderers/pn';
import { renderIGA } from './renderers/iga';
import { ajustarAlto } from './dispositivo';
import { parseRutaPendiente, indexarRutas, elementosDestino, enmarcar, pintarRuta } from './rutaPreview';

// Debug-only UI (contadores de ejes): shown only while running the dev server.
const DEBUG_MODE = process.env.NODE_ENV === "development";

// Maximum number of log lines kept in memory / in the DOM.
const MAX_LOG = 500;
let logSeq = 0;

// Server API: users and WebSocket at /api, each banda's data below
// /api/bandas/<banda>.
const API_BASE = "/api";

// User options, kept per browser in localStorage.
const OPCIONES_KEY = "visorctc.opciones";
const OPCIONES_DEFECTO = {
  marcarRutas: true, // "Marcar rutas posibles"
  confirmarMandos: false, // "Requerir confirmación mandos"
};
const cargarOpciones = () => {
  try {
    return { ...OPCIONES_DEFECTO, ...JSON.parse(localStorage.getItem(OPCIONES_KEY) || "{}") };
  } catch {
    return { ...OPCIONES_DEFECTO };
  }
};

// Mandos given in two parts (start signal + destination); the rest take one.
const MANDOS_DOS_PARTES = new Set(["I", "ID", "A", "A1", "A2", "A3", "A4", "R", "RA", "RA1", "RA2", "RA3", "RA4", "M", "MA", "MA1", "MA2", "MA3", "MA4", "ER", "ERA", "ERA1", "ERA2", "ERA3", "ERA4"]);
// A command built by clicking is complete when it has all its parts: two-part
// mandos need the destination after "MANDO DEP SEÑAL".
const mandoCompleto = (cmd) => {
  const tokens = cmd.trim().split(/\s+/);
  return !MANDOS_DOS_PARTES.has(tokens[0]) || tokens.length >= 4;
};

// banda: ID of the banda de regulación shown (App is remounted when it
// changes); bandas: [{ Id, Nombre }] for the selector; onBanda(id) changes it.
function App({ banda, bandas, onBanda }) {
  const bandaApi = `${API_BASE}/bandas/${encodeURIComponent(banda)}`;
  // Layout elements, remote state and train numbers only drive direct SVG
  // updates (never React output), so they live in refs: incoming messages are
  // applied in place, without copying the whole map or re-rendering App.
  const elementsRef = useRef({});
  const stateRef = useRef({});
  const numeradorRef = useRef({});
  // Trains the enrutador takes care of: their number in orange.
  const atendidosRef = useRef(new Set());
  const blinkRef = useRef(false);
  const [log, setLog] = useState([]);
  const [mePendiente, setMePendiente] = useState("");
  const [contextMenu, setContextMenu] = useState({ visible: false, x: 0, y: 0, element: null });
  const [cmdText, setCmdText] = useState("");
  const [cmdHistory, setCmdHistory] = useState([]);
  const [numeraTrenCv, setNumeraTrenCv] = useState("");
  const [numeraTren, setNumeraTren] = useState("");
  const [cvs, setCvs] = useState([]); // CVs -> topic cv/...
  const [cejes, setCejes] = useState([]); // Contadores de ejes -> topic cejes/...
  // Zonas de control of this banda, as seen by this client (sent by the server).
  const [zonas, setZonas] = useState([]);
  // User of this client ({ Nombre, Rol, Invitado }), sent by the server.
  const [usuario, setUsuario] = useState(null);
  // Espectadores only watch: no commands nor train numbering.
  const puedeMandar = usuario?.Rol === "Supervisor" || usuario?.Rol === "Operador";
  const puedeMandarRef = useRef(puedeMandar);
  puedeMandarRef.current = puedeMandar;
  // Reconnects the WebSocket at once (to act as a newly logged-in user).
  const reconectarRef = useRef(() => {});
  // Dependencia -> true while its interlocking data is valid (DEP_DAT = 1).
  const [depComunicacion, setDepComunicacion] = useState({});
  const depComunicacionRef = useRef({});
  // Routes by "MANDO,DEP:SEÑAL" (from the ENCE configs), for the route preview.
  const [rutas, setRutas] = useState({});
  // Bumped when the layout SVG has been loaded and its elements indexed.
  const [layoutVersion, setLayoutVersion] = useState(0);
  // Route being previewed (destination hovered): { ruta, color } or null.
  const rutaResaltadaRef = useRef(null);
  const [opciones, setOpciones] = useState(cargarOpciones);
  // Mirrors for the SVG click handlers, registered once with the layout.
  const opcionesRef = useRef(opciones);
  opcionesRef.current = opciones;
  const cmdTextRef = useRef(cmdText);
  cmdTextRef.current = cmdText;
  const setOpcion = (clave, valor) => {
    setOpciones((prev) => {
      const next = { ...prev, [clave]: valor };
      try {
        localStorage.setItem(OPCIONES_KEY, JSON.stringify(next));
      } catch {
        // Storage unavailable: the option lasts until the page is reloaded.
      }
      return next;
    });
  };

  const wsRef = useRef(null);
  const panelRef = useRef(null);
  const layoutRef = useRef(null);
  const viewRef = useRef(null);
  const zoomRef = useRef(1);

  // --- SVG RENDERING ---
  // Repaints every layout element from the current refs. Calls are coalesced
  // so a burst of messages costs at most one repaint per animation frame.
  const renderFrameRef = useRef(0);
  const renderAll = () => {
    renderFrameRef.current = 0;
    const state = stateRef.current;
    const numerador = numeradorRef.current;
    const isBlinking = blinkRef.current;
    const atendidos = atendidosRef.current;
    for (const comps of Object.values(elementsRef.current)) {
      for (const el of comps) renderElement(el, state, numerador, isBlinking, atendidos);
    }
    const resaltada = rutaResaltadaRef.current;
    if (resaltada) pintarRuta(elementsRef.current, resaltada.ruta, resaltada.color);
  };
  const scheduleRender = () => {
    if (!renderFrameRef.current) renderFrameRef.current = requestAnimationFrame(renderAll);
  };

  useEffect(() => {
    // Synchronized blinking (500 ms on / 500 ms off). Handled outside React:
    // SVG elements are repainted directly and the status squares blink via
    // the "blink-off" CSS class, so App does not re-render on every tick.
    const blinkInterval = setInterval(() => {
      blinkRef.current = !blinkRef.current;
      document.body.classList.toggle("blink-off", !blinkRef.current);
      scheduleRender();
    }, 500);

    return () => {
      clearInterval(blinkInterval);
      cancelAnimationFrame(renderFrameRef.current);
      renderFrameRef.current = 0;
      document.body.classList.remove("blink-off");
    };
  }, []);
  // Width of the layout at 100 % zoom: the window's or, on a phone, the one
  // that fills the height of the panel. The latter is kept until the next
  // measure (medir), so that opening the log does not change the scale.
  const anchoAltoRef = useRef(null);
  const anchoBase = (medir = false) => {
    if (!ajustarAlto()) return window.innerWidth;
    if (medir || !anchoAltoRef.current) {
      const vista = layoutRef.current?.querySelector("svg")?.viewBox.baseVal;
      const alto = panelRef.current?.parentElement.clientHeight;
      if (!vista?.height || !alto) return window.innerWidth;
      anchoAltoRef.current = Math.max(window.innerWidth, (alto * vista.width) / vista.height);
    }
    return anchoAltoRef.current;
  };
  // Re-applies the layout width based on its base width and in-app zoom.
  const applyLayoutSize = (medir = false) => {
    const el = layoutRef.current;
    if (!el) return;
    el.style.width = `${Math.round(anchoBase(medir) * (zoomRef.current || 1))}px`;
  };

  // --- INITIALIZATION ---
  useEffect(() => {

    let retry = true;
    let reconnectTimer = null;
    let reconectarYa = false;

    function setupWs() {
      const wsProtocol = window.location.protocol === "https:" ? "wss" : "ws";
      const ws = new WebSocket(`${wsProtocol}://${window.location.host}${API_BASE}?banda=${encodeURIComponent(banda)}`);
      wsRef.current = ws;
      ws.onopen = () => {}
      ws.onclose = () => {
        // A replaced socket (closed by the cleanup: React StrictMode, hot
        // reload) may close after its successor got the state: ignore it.
        if (wsRef.current !== ws) return;
        console.error("WebSocket closed");
        stateRef.current = {};
        scheduleRender();
        // Without the server this client controls nothing.
        depComunicacionRef.current = {};
        setDepComunicacion({});
        setZonas((prev) => prev.map((z) => ({ ...z, Estado: "no_controlada", Propia: false, Tomar: false, Ceder: false, Ofrecer: false, Retirar: false, Anular: false, Destinatarios: [] })));
        if (retry) {
          reconnectTimer = setTimeout(setupWs, reconectarYa ? 0 : 1000);
          reconectarYa = false;
        }
      }
      ws.onerror = () => {
        // Log only a string: logging the event object keeps it alive in the
        // devtools console, which adds up during repeated reconnects.
        console.error("WebSocket error");
      }
      ws.onmessage = (msg) => {
        if (wsRef.current !== ws) return;
        const data = JSON.parse(msg.data);
        if (data.type === "zonas") {
          setZonas(data.zonas);
          return;
        }
        if (data.type === "usuario") {
          setUsuario({ Nombre: data.Nombre, Rol: data.Rol, Invitado: data.Invitado });
          if (data.Rol !== "Supervisor" && data.Rol !== "Operador") {
            cmdTextRef.current = "";
            setCmdText("");
            setNumeraTrenCv("");
            setMePendiente("");
          }
          return;
        }
        if (data.topic) {
          if (data.topic === "log") {
            const now = new Date();
            const time = now.toLocaleTimeString('es-ES')

            const entry = { id: ++logSeq, text: `[${time}] ${data.payload}` };
            setLog((prevLog) => [entry, ...prevLog].slice(0, MAX_LOG));
          }
          if (data.topic === "remota") {
            const j = JSON.parse(data.payload);
            if (j.Tipo === "CambioEstado" || j.Tipo === "EstadoCompleto") {
              const items = stateRef.current;
              let comunicacionCambiada = false;
              j.Mensaje.forEach(newItem => {
                items[`${newItem.Id},${newItem.Tipo}`] = newItem;
                if (newItem.Tipo === 17) {
                  const dep = String(newItem.Id).split(':')[0];
                  const ok = newItem.DEP_DAT === 1;
                  if (depComunicacionRef.current[dep] !== ok) {
                    depComunicacionRef.current[dep] = ok;
                    comunicacionCambiada = true;
                  }
                }
              });
              if (comunicacionCambiada) setDepComunicacion({ ...depComunicacionRef.current });
              scheduleRender();
            } else if (j.Tipo === "RespuestaÓrdenes") {
              if (j.Mensaje.Respuesta === 1 && j.Mensaje.Rechazo === 0 && puedeMandarRef.current) {
                setMePendiente(j.Mensaje.Comando);
              }
            }
          } else if (data.topic === "numerador") {
            const j = JSON.parse(data.payload);
            const updated = numeradorRef.current;
            j.forEach(cv => {
              updated[cv.Id] = cv.Trenes;
            });
            scheduleRender();
          } else if (data.topic === "enrutador") {
            atendidosRef.current = new Set((data.payload ?? []).map(String));
            scheduleRender();
          }
        }
      };
    }
    setupWs();
    reconectarRef.current = () => {
      const ws = wsRef.current;
      if (ws && ws.readyState !== WebSocket.CLOSED) {
        reconectarYa = true;
        ws.close();
      } else {
        clearTimeout(reconnectTimer);
        setupWs();
      }
    };

    // Cargar la lista de CVs para los contadores de ejes desde el servidor.
    let cancelledFetch = false;
    fetch(`${bandaApi}/cv`)
      .then((res) => res.json())
      .then((data) => {
        if (cancelledFetch) return;
        setCvs(data);
      })
      .catch((err) => console.error("Error fetching CV list:", err));

    fetch(`${bandaApi}/rutas`)
      .then((res) => res.json())
      .then((data) => {
        if (cancelledFetch) return;
        setRutas(indexarRutas(data));
      })
      .catch((err) => console.error("Error fetching rutas:", err));

    fetch(`${bandaApi}/cejes`)
      .then((res) => res.json())
      .then((data) => {
        if (cancelledFetch) return;
        setCejes(data);
      })
      .catch((err) => console.error("Error fetching contadores de ejes list:", err));

    return () => {
      retry = false;
      clearTimeout(reconnectTimer);
      cancelledFetch = true;
      const ws = wsRef.current;
      wsRef.current = null;
      ws?.close();
    }
  }, []);

  // --- LEFT CLICK HANDLER (select/deselect) ---
  const handleLeftClick = (element) => {
    if (!puedeMandarRef.current) return;
    if (!element.MandoPredeterminado && element.Tipo === "CV") {
      setNumeraTrenCv(`${element.Estación}:${element.Id}`);
      return;
    }
    const prev = String(cmdTextRef.current ?? "");
    let newCmd = prev;
    if (prev.length === 0) {
      if (!element.MandoPredeterminado) {
        setCmdText([]);
        return;
      }
      newCmd = [element.MandoPredeterminado, element.Estación].join(' ');
    }
    if (element.Tipo != 'Estación') {
      const dep0 = newCmd.split(' ')[1];
      if (dep0 !== element.Estación) newCmd = [newCmd, element.Estación, element.Id].join(' ');
      else newCmd = [newCmd, element.Id].join(' ');
    }
    completarMando(newCmd);
  };
  // Sets the command built by clicking; without "Requerir confirmación
  // mandos", a command with all its parts is sent straight away.
  const completarMando = (cmd) => {
    if (!opcionesRef.current.confirmarMandos && mandoCompleto(cmd)) {
      cmdTextRef.current = "";
      enviarMando(cmd);
    } else {
      cmdTextRef.current = cmd;
      setCmdText(cmd);
    }
  };
  const handleMiddleClick = (e, el) => {
    setCmdText([])
    e.preventDefault();
    if (!puedeMandarRef.current) return;
    if (!el.Mandos || el.Mandos.length === 0) return;

    const menuWidth = 150;
    const menuHeight = (el.Mandos?.length || 1) * 24 + 8;
  
    let x = e.clientX;
    let y = e.clientY;
    if (x + menuWidth > window.innerWidth) x = Math.max(0, window.innerWidth - menuWidth - 5);
    if (y + menuHeight > window.innerHeight) y = Math.max(0, window.innerHeight - menuHeight - 8);
    setContextMenu({ visible: true, x, y, element: el });
  }
  // Only uses refs and state setters: safe to call from the SVG handlers.
  const enviarMando = (texto) => {
    texto = String(texto ?? "").trim();
    if (!texto) return;
    console.log("Comando: ", texto);
    const payload = {
      type: "mando",
      message: texto,
    };

    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(payload));
    }
    setCmdHistory((prev) => {
      const updated = [texto, ...prev.filter((c) => c !== texto)];
      return updated.slice(0, 20);
    });
    setCmdText("");
  };
  const sendCommand = () => enviarMando(cmdText);

  // --- RIGHT CLICK HANDLER (send route) ---
  const handlePanelRightClick = (e) => {
    if (cmdText && cmdText !== "") {
      e.preventDefault();
      sendCommand();
    }
  };

  const handleCancelButton = () => {
    setCmdText("");
  };

  // Selección de un mando del menú contextual.
  const handleContextMenuOption = (el, mando) => {
    const newCmd = [mando, el.Estación];
    if (el.Tipo !== "Estación") newCmd.push(el.Id);
    completarMando(newCmd.join(' '));
    setContextMenu((prev) => ({ ...prev, visible: false }));
  };

  const handleME = () => {
    if (mePendiente !== "") {
      const payload = {
        type: "mando",
        message: "ME "+mePendiente.split(' ')[1],
      };
      setMePendiente("")
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify(payload));
      }
    }
  };

  const cancelME = () => {
    if (mePendiente !== "") {
      const payload = {
        type: "mando",
        message: "BL "+mePendiente.split(' ')[1],
      };
      setMePendiente("")
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify(payload));
      }
    }
  };

  const handleNumerarOk = () => {
    const payload = {
      type: "numerar",
      payload: {
        Id: numeraTrenCv,
        Tren: numeraTren
      }
    };
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(payload));
    }
    setNumeraTrenCv("");
    setNumeraTren("");
  };

  const handleNumerarCancel = () => {
    setNumeraTrenCv("");
    setNumeraTren("");
  };

  const renderElement = (el, state, numerador, isBlinking, atendidos) => {
    switch (el.Tipo) {
      case "Señal":
        return renderSeñal(el, state, isBlinking);
      case "Pantallas":
        return renderPantalla(el, state, isBlinking);
      case "Bloqueo":
        return renderBloqueo(el, state, isBlinking);
      case "IMV":
        return renderIMV(el, state, isBlinking);
      case "FMV":
        return renderFMV(el, state, isBlinking);
      case "Estación":
        return renderEstacion(el, state, isBlinking);
      case "CV":
        return renderCvLineal(el, state, numerador, isBlinking, atendidos);
      case "Aguja":
        return renderAguja(el, state, isBlinking);
      case "Cruzamientos":
        return renderCruzamiento(el, state, isBlinking);
      case "PN":
        return renderPN(el, state, isBlinking);
      case "IGA":
        return renderIGA(el, state, isBlinking);
    }
  };

  // Tomar / ceder / retirar una zona de control, o anular su oferta.
  // destinatario: user a Supervisor offers the zona to (null: anyone).
  const handleZonaAccion = (id, accion, destinatario = null) => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: "zona", accion, Id: id, Destinatario: destinatario }));
    }
  };

  // Change user: the server sets the session cookie, and the WebSocket is
  // reopened so the server sees the new user. Returns an error text or null.
  const handleLogin = async (nombre, password) => {
    try {
      const res = await fetch(`${API_BASE}/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ usuario: nombre, password }),
      });
      if (!res.ok) return (await res.json().catch(() => ({}))).error || `Error ${res.status}`;
    } catch {
      return "Sin conexión con el servidor";
    }
    reconectarRef.current();
    return null;
  };
  // Back to a guest user.
  const handleLogout = async () => {
    try {
      await fetch(`${API_BASE}/logout`, { method: "POST" });
    } catch {
      // The cookie stays: nothing else to do.
      return;
    }
    reconectarRef.current();
  };

  const handleCvAction = (ceje, par) => {
    const msg = {
      type: "mqtt",
      topic: `cv/${ceje.replace('/','_').replace(':', '/')}/field_state`,
      payload: JSON.stringify({ Estado: par ? "Ocupado" : "Libre"})
    };
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(msg));
    }
  };

  const handleCejeAction = (ceje, par) => {
    const msg = {
      type: "mqtt",
      topic: `cejes/${ceje.replace('/','_').replace(':', '/')}/event`,
      payload: par ? "Reverse" : "Nominal"
    };
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(msg));
    }
  };

  useEffect(() => {
    if (!panelRef.current) return;

    const handleClick = (event) => {
      // Detect click on any defined element
      const clickedElement = event.target.closest("g");

      const contextMenuEl = document.getElementById("context-menu");
      if (contextMenuEl && contextMenuEl.contains(event.target)) {
        return;
      }

      // Clear selection and hide context menu if empty space
      if (!clickedElement) {
        setCmdText([]);
        setContextMenu({ visible: false, x: 0, y: 0, element: null });
      }
    }
    panelRef.current.addEventListener("click", handleClick);

    let cancelled = false;
    const components = {}
    // Declared here (not inside the fetch callback) so the cleanup can see them.
    const handlers = new Map();
    const handlersc = new Map();
    fetch(`${bandaApi}/layout.svg`)
      .then(res => res.text())
      .then(svgText => {
        if (cancelled) return;
        layoutRef.current.innerHTML = svgText;
        const svg = layoutRef.current.querySelector("svg");

        svg.removeAttribute("width");
        svg.removeAttribute("height");
        svg.setAttribute("preserveAspectRatio", "xMidYMin meet");
        Object.assign(svg.style, {
          width: "100%",
          height: "auto",
          display: "block"
        });

        // Start at the full screen width as a fixed pixel size instead of using
        // the vw unit. The vw unit stays locked to the viewport and ignores page
        // zoom (so it never grows). Fixed pixels get multiplied by browser zoom,
        // Size to the current window width (x in-app zoom). Fixed pixels let
        // our own zoom enlarge it and produce internal scrollbars.
        applyLayoutSize(true);
        const layerNames = ["Destino", "Señal", "Bloqueo", "Estación", "CV", "Aguja", "IMV", "FMV", "PN", "IGA", "Pantallas", "Cruzamientos"]
        for (const i in layerNames) {
          const layerName = layerNames[i];
          const layer = svg.querySelector(
            `[inkscape\\:label="${layerName}"][inkscape\\:groupmode="layer"]`
          );
          if (!layer) {
            console.log(`layer not found: ${layerName}`)
            continue;
          }
          const groups = layer.querySelectorAll("g");
          for (const comp of groups) {
            const id = comp.getAttribute('inkscape:label');
            if (comp.parentElement !== layer || !id) continue;
            const idsep = id.split(':');
            if (layerName === "Estación" && idsep.length == 1) idsep.push("DEP");
            if (layerName === "IGA" && idsep.length == 1) idsep.push("IGA");
            const desc = comp.querySelector("desc");
            let Mandos = [];
            let MandoPredeterminado = undefined;
            if (desc) {
              const spl = desc.textContent.split(';');
              if (spl.length > 1 && spl[0].length > 0) MandoPredeterminado = spl[0];
              if (spl.length > 0) Mandos = spl[spl.length-1].split(',');
            } else {
              const mandosDefecto = ["CSP","I","B","RAL", undefined, "MAG", undefined, undefined, "CPN", undefined, "CS", undefined]
              const mandos = [["CSP","BD","ABD","AS","AAS","DEI"],["I","M","R","ID","DAI","DAB","CSEÑ","SA","ASA","BS","ABS","FAI","AFA"], ["B", "AB", "PB", "APB", "CSB", "NSB"], ["RAL", "C", "L", "ME","LD","LN","BCA","DCA"], ["LC", "BTV", "DTV"], ["MAG", "AN", "AI", "MAE", "ANE", "AIE", "BIA", "DIA", "BA", "ABA"], [], [], ["CPN", "APN"], [], ["CS", "NPS"], ["LC", "BIV", "DIV"]]
              Mandos = mandos[i]
              MandoPredeterminado = mandosDefecto[i]
            }
            if (!Array.isArray(components[`${id},${layerName}`])) {
              components[`${id},${layerName}`] = [];
            }
            components[`${id},${layerName}`].push({
              Estación: idsep[0],
              Id: idsep[1],
              Tipo: layerName,
              Componente: comp,
              MandoPredeterminado: MandoPredeterminado,
              Mandos: Mandos,
            });
          }
        }
        elementsRef.current = components;
        setLayoutVersion((v) => v + 1);
        scheduleRender();

        Object.values(components).forEach(comps => {
          comps.forEach(comp => {
            const g = comp.Componente;
            const handler = () => {
              handleLeftClick(comp)
            };
            const handlerc = (e) => {
              e.stopPropagation();
              handleMiddleClick(e, comp);
            };
            handlers.set(g, handler);
            handlersc.set(g, handlerc);
            g.addEventListener("click", handler);
            g.addEventListener("contextmenu", handlerc);
          });
        });
      });
    return () => {
      cancelled = true;
      Object.values(components).forEach(comps => {
        comps.forEach(comp => {
          const g = comp.Componente;
          const handler = handlers.get(g);
          if (handler) g.removeEventListener("click", handler);
          const handlerc = handlersc.get(g);
          if (handlerc) g.removeEventListener("contextmenu", handlerc);
        });
      });
      if (panelRef.current) panelRef.current.removeEventListener("click", handleClick);
    };
  }, []);

  // --- ROUTE PREVIEW ---
  // With a half-typed route mando ("MANDO DEP SEÑAL"), frame every possible
  // destination of that mando (I, A1, ERA, RA2, M...); hovering one paints its route sections.
  useEffect(() => {
    if (!opciones.marcarRutas) return;
    const pendiente = parseRutaPendiente(cmdText);
    if (!pendiente) return;
    const lista = rutas[`${pendiente.mando},${pendiente.inicio}`];
    if (!lista?.length) return;

    const limpiar = [];
    for (const ruta of lista) {
      for (const el of elementosDestino(elementsRef.current, ruta)) {
        const g = el.Componente;
        limpiar.push(enmarcar(el, pendiente.color));
        const onEnter = () => {
          rutaResaltadaRef.current = { ruta, color: pendiente.color };
          scheduleRender();
        };
        const onLeave = () => {
          if (rutaResaltadaRef.current?.ruta !== ruta) return;
          rutaResaltadaRef.current = null;
          scheduleRender();
        };
        g.addEventListener("mouseenter", onEnter);
        g.addEventListener("mouseleave", onLeave);
        limpiar.push(() => {
          g.removeEventListener("mouseenter", onEnter);
          g.removeEventListener("mouseleave", onLeave);
        });
      }
    }
    return () => {
      limpiar.forEach((f) => f());
      if (rutaResaltadaRef.current) {
        rutaResaltadaRef.current = null;
        scheduleRender();
      }
    };
  }, [cmdText, rutas, layoutVersion, opciones.marcarRutas]);

  // --- UI (delegada al componente de visualización) ---
  return (
    <VisorPanelView
      layoutRef={layoutRef}
      panelRef={panelRef}
      zoomRef={zoomRef}
      onPanelContextMenu={handlePanelRightClick}
      applyLayoutSize={applyLayoutSize}
      anchoBase={anchoBase}
      numeraTrenCv={numeraTrenCv}
      numeraTren={numeraTren}
      setNumeraTren={setNumeraTren}
      onNumerarOk={handleNumerarOk}
      onNumerarCancel={handleNumerarCancel}
      contextMenu={contextMenu}
      onMandoSelect={handleContextMenuOption}
      DEBUG_MODE={DEBUG_MODE}
      cvs={cvs}
      cejes={cejes}
      onCvAction={handleCvAction}
      onCejeAction={handleCejeAction}
      cmdText={cmdText}
      setCmdText={setCmdText}
      sendCommand={sendCommand}
      handleCancelButton={handleCancelButton}
      mePendiente={mePendiente}
      handleME={handleME}
      cancelME={cancelME}
      cmdHistory={cmdHistory}
      log={log}
      zonas={zonas}
      depComunicacion={depComunicacion}
      onZonaAccion={handleZonaAccion}
      usuario={usuario}
      puedeMandar={puedeMandar}
      onLogin={handleLogin}
      onLogout={handleLogout}
      apiBase={API_BASE}
      bandas={bandas}
      banda={banda}
      onBanda={onBanda}
      opciones={opciones}
      setOpcion={setOpcion}
    />
  );
}

export default App;

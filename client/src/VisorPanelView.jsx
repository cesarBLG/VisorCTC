import { useEffect, useLayoutEffect, useState, useRef } from "react";
import ContadoresEjes from "./cejes";
import IndicadoresZonas from "./zonas";
import MenuUsuario from "./usuario";
import { SelectorBanda } from "./bandas";
import { ajustarAlto, useApaisado, useCompacto, useTactil } from "./dispositivo";
import { instalarGestos } from "./gestos";

// Visualización de mandos especiales (se colorean en rojo en el menú contextual).
const MANDOS_ESPECIALES = {
  "U": "ITINERARIO ÚNICO",

  "REU": "REBASE AUTORIZADO ESPECIAL PARA UIC",
  "REC": "REBASE AUTORIZADO ESPECIAL PARA RC",
  "RU": "REBASE ÚNICO",

  "MEU": "MANIOBRA CENTRALIZADA ESPECIAL PARA UIC",
  "MEC": "MANIOBRA CENTRALIZADA ESPECIAL PARA RC",
  "MU": "MANIOBRA ÚNICA",

  "DEI": "DISOLUCIÓN POR EMERGENCIA DE ITINERARIO",
  "ABS": "ANULAR BLOQUEO DE SEÑAL",
  "DS": "ANULAR BLOQUEO DE SEÑAL",
  "ABDE": "ANULAR BLOQUEO DE DESTINO DE ENTRADA",
  "ABD": "ANULAR BLOQUEO DE DESTINO",

  "MAE": "MOVIMIENTO DE AGUJA POR EMERGENCIA",
  "ANE": "AGUJA A POSICIÓN NORMAL POR EMERGENCIA",
  "AIE": "AGUJA A POSICIÓN INVERTIDA POR EMERGENCIA",
  "EMA": "MOVIMIENTO DE AGUJA POR EMERGENCIA",

  "ABA": "ANULAR BLOQUEO DE AGUJA",
  "DIA": "DESBLOQUEO DE ESTABLECIMIENTO DE ITINERARIO O MANIOBRA CENTRALIZADA POR AGUJA",
  "AM": "AUTORIZACIÓN A MANTENIMIENTO",
  "AAM": "ANULAR AUTORIZACIÓN DE AGUJA A MANTENIMIENTO",
  "RTA": "RECONOCIMIENTO DE TALONAMIENTO DE AGUJA",

  "MCE": "CAMBIADOR DE HILO A POSICIÓN CONTRARIA POR EMERGENCIA",
  "CCE": "CAMBIADOR DE HILO A POSICIÓN PARA TRENES DE ANCHO RC POR EMERGENCIA",
  "CUE": "CAMBIADOR DE HILO A POSICIÓN PARA TRENES DE ANCHO UIC POR EMERGENCIA",
  "ABC": "ANULAR BLOQUEO DE CAMBIADOR DE HILO",
  "DIC": "DESBLOQUEO DE ESTABLECIMIENTO DE ITINERARIO O MANIOBRA CENTRALIZADA POR CAMBIADOR DE HILO",

  "NSB": "NORMALIZAR SEÑALES DE BLOQUEO",
  "APB": "ANULAR PROHIBICIÓN DE BLOQUEO",
  "ABE": "ANULAR ",
  "DEDB": "ANULAR DESLIZAMIENTO DE BLOQUEO",
  "NB": "NORMALIZACIÓN DE BLOQUEO",

  "ABDS": "ANULAR BLOQUEO DE DESTINO DE SALIDA",
  "TME": "TOMAR MANDO LOCAL POR EMERGENCIA",
  "RM": "REARME DE MOTORES",
  "LD": "LUZ DIA",
  "LN": "LUZ NOCHE",

  "DCA": "DESBLOQUEO DE MOVIMIENTO AUTOMÁTICO DE CONJUNTO DE AGUJAS POR ITINERARIO O MANIOBRA CENTRALIZADA",
  "LE": "LIBERACIÓN DE ELEMENTO",

  "ABV": "ANULAR BLOQUEO DE VÍA",
  "DIV": "ANULAR BLOQUEO DE VÍA",
  "ABTV": "ANULAR BLOQUEO DE CIRCUITO DE VÍA DE TRAYECTO",
  "DTV": "ANULAR BLOQUEO DE CIRCUITO DE VÍA DE TRAYECTO",
  "NPT": "NORMALIZAR PRESENCIA DE TREN",
  "LC": "LIBERAR (PRENORMALIZAR) CANTÓN",

  "AMLE": "ANULAR MANIOBRA LOCAL POR EMERGENCIA",
  "CONMUTAR": "REARMAR CONMUTACIÓN DE CV Y CONTADORES DE EJES QUE HAY EN EL BLOQUEO",
  "RC": "REARMAR CONMUTACIÓN DE CV Y CONTADORES DE EJES QUE HAY EN EL BLOQUEO"
};

// Mando under whose submenu m goes in the context menu: the alternativos of a
// route type (I: A, A1, ...; ER: ERA, ERA1, ...; R: RA, ...; M: MA, ...) and
// the aguja's AN and AI (under MAG) and ANE and AIE (under MAE). null for a
// mando of its own.
const mandoPadre = (m) => {
  if (m === "AN" || m === "AI") return "MAG";
  if (m === "ANE" || m === "AIE") return "MAE";
  const alt = /^(ER|R|M)?A\d*$/.exec(m);
  return alt ? (alt[1] ?? "I") : null;
};

// The element's mandos as context menu entries, in their order: { mando, hijos },
// hijos being those that go in its submenu. One whose parent is not in the
// list stays an entry of its own.
const agruparMandos = (mandos = []) => {
  const presentes = new Set(mandos);
  const hijos = new Map();
  for (const m of mandos) {
    const padre = mandoPadre(m);
    if (padre && presentes.has(padre)) hijos.set(padre, [...(hijos.get(padre) ?? []), m]);
  }
  return mandos
    .filter((m) => !presentes.has(mandoPadre(m)))
    .map((m) => ({ mando: m, hijos: hijos.get(m) ?? [] }));
};
const SUBMENU_MANDOS_WIDTH = 120;

// Cuadraditos de estado: colores primarios y secundarios puros.
const STATUS_COLORS = [
  "#00ff00", // verde
  "#ffffff", // blanco
  "#ff0000", // rojo
  "#ff00ff", // magenta
  "#ffff00", // amarillo
  "#0000ff", // azul
];

const statusSquare = (color) => ({
  width: 14,
  height: 14,
  display: "block",
  background: color
});

const zoomBtnStyle = {
  background: "#555",
  color: "#fff",
  border: "none",
  borderRadius: 4,
  padding: "2px 9px",
  cursor: "pointer",
  fontSize: 14,
  lineHeight: 1.3,
};
const zoomBtnCompacto = { ...zoomBtnStyle, padding: "8px 10px" };

// Date/time indicator. Kept in its own component so the 500 ms tick only
// re-renders this text, not the whole panel (log, menus, buttons...).
// Compact: only the time, as wide as the status squares.
function Clock({ compacto }) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 500);
    return () => clearInterval(t);
  }, []);
  return (
    <div style={{ fontSize: 11, fontFamily: "monospace", whiteSpace: "nowrap" }}>
      {now.toLocaleTimeString("es-ES", { hour12: false })}{!compacto && ` ${now.toLocaleDateString("es-ES")}`}
    </div>
  );
}

// Log lines that tell that something was not done (see rechazar in server.js),
// shown in red.
const RECHAZO = /rechaz|no permitid|no se puede/i;
const DURACION_AVISO = 3000; // ms

// Strip at the bottom of the layout while the command bar is hidden: the
// command being built and, for a few seconds, the last log message. Tapping it
// brings the bar in.
function TiraMandos({ mando, aviso, onAbrir }) {
  if (!mando && !aviso) return null;
  return (
    <div
      onClick={onAbrir}
      style={{
        position: "absolute",
        left: 0,
        right: 0,
        bottom: 0,
        zIndex: 50,
        display: "flex",
        alignItems: "stretch",
        color: "#fff",
        fontSize: 14,
        cursor: "pointer",
        userSelect: "none",
      }}
    >
      {mando && (
        <div style={{ flex: aviso ? "0 0 auto" : "1 1 0", padding: "6px 12px", background: "rgba(68,68,68,0.95)", fontFamily: "monospace", whiteSpace: "nowrap" }}>
          ▴ {mando}
        </div>
      )}
      {aviso && (
        <div style={{ flex: "1 1 0", minWidth: 0, padding: "6px 12px", background: RECHAZO.test(aviso) ? "rgba(150,30,30,0.95)" : "rgba(34,34,34,0.95)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {aviso}
        </div>
      )}
    </div>
  );
}

// User options shown in the "Opciones" menu.
const OPCIONES = [
  ["marcarRutas", "Marcar rutas posibles"],
  ["confirmarMandos", "Requerir confirmación mandos"],
];

// children: more controls shown below the options (compact: the zoom).
function MenuOpciones({ opciones, setOpcion, children }) {
  const compacto = useCompacto();
  const [abierto, setAbierto] = useState(false);
  const ref = useRef(null);
  // Close when clicking anywhere outside the menu.
  useEffect(() => {
    if (!abierto) return;
    const handler = (e) => {
      if (ref.current && !ref.current.contains(e.target)) setAbierto(false);
    };
    document.addEventListener("pointerdown", handler);
    return () => document.removeEventListener("pointerdown", handler);
  }, [abierto]);
  return (
    <div ref={ref} style={{ position: "relative" }}>
      <button onClick={() => setAbierto((a) => !a)} title="Opciones" style={compacto ? zoomBtnCompacto : zoomBtnStyle}>
        Opciones
      </button>
      {abierto && (
        <div
          style={{
            position: "absolute",
            right: 0,
            top: "calc(100% + 4px)",
            zIndex: 200,
            background: "#222",
            border: "1px solid #555",
            borderRadius: 6,
            padding: "6px 10px",
            whiteSpace: "nowrap",
            fontSize: compacto ? 15 : 13,
          }}
        >
          {OPCIONES.map(([clave, texto]) => (
            <label key={clave} style={{ display: "flex", alignItems: "center", gap: 6, padding: compacto ? "9px 0" : "3px 0", cursor: "pointer" }}>
              <input
                type="checkbox"
                checked={!!opciones[clave]}
                onChange={(e) => setOpcion(clave, e.target.checked)}
              />
              {texto}
            </label>
          ))}
          {children}
        </div>
      )}
    </div>
  );
}

export default function VisorPanelView(
  {
    // refs al DOM gestionado por App
    layoutRef,
    panelRef,
    zoomRef,
    // comportamiento del panel
    onPanelContextMenu,
    applyLayoutSize,
    anchoBase,
    // modal "numerar tren"
    numeraTrenCv,
    numeraTren,
    setNumeraTren,
    onNumerarOk,
    onNumerarCancel,
    // menú contextual de elementos
    contextMenu,
    onMandoSelect,
    // paneles de depuración (contadores de ejes)
    DEBUG_MODE,
    cvs,
    cejes,
    onCvAction,
    onCejeAction,
    // barra de comandos y registro
    cmdText,
    setCmdText,
    sendCommand,
    handleCancelButton,
    mePendiente,
    handleME,
    cancelME,
    cmdHistory,
    log,
    // indicadores de control de zonas
    zonas,
    depComunicacion,
    onZonaAccion,
    // usuario y rol
    usuario,
    puedeMandar,
    onLogin,
    onLogout,
    apiBase,
    // banda de regulación mostrada y selector
    bandas,
    banda,
    onBanda,
    // opciones de usuario
    opciones,
    setOpcion,
  }
) {
  const panelScrollRef = useRef(null);
  const compacto = useCompacto();
  const apaisado = useApaisado();
  const tactil = useTactil();
  // Compact: the log is a single line, the latest one, until it is tapped.
  const [logAbierto, setLogAbierto] = useState(false);
  // Phone held sideways: the command bar would take half of the height, so it
  // stays below the screen until one scrolls down to it...
  const barraOculta = apaisado && tactil;
  const visorRef = useRef(null);
  const [barraVisible, setBarraVisible] = useState(false);
  const mostrarBarra = () => {
    const el = visorRef.current;
    el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  };
  // ...or until there is something to confirm or cancel (ME / BL).
  useEffect(() => {
    if (barraOculta && mePendiente !== "") mostrarBarra();
  }, [barraOculta, mePendiente]);
  // Last log message, for the strip shown instead of the bar.
  const [aviso, setAviso] = useState(null);
  const ultimoMensaje = log[0];
  useEffect(() => {
    if (!ultimoMensaje) return;
    setAviso(ultimoMensaje.text);
    const t = setTimeout(() => setAviso(null), DURACION_AVISO);
    return () => clearTimeout(t);
  }, [ultimoMensaje]);

  // Menú contextual: tras renderizar se mide su tamaño real y se recoloca para
  // que quede siempre dentro de la ventana (si es más alto, hace scroll).
  const contextMenuRef = useRef(null);
  const [menuPos, setMenuPos] = useState(null);
  useLayoutEffect(() => {
    const el = contextMenuRef.current;
    if (!contextMenu.visible || !el) { setMenuPos(null); return; }
    const MARGIN = 4;
    const { width, height } = el.getBoundingClientRect();
    const left = Math.max(MARGIN, Math.min(contextMenu.x, window.innerWidth - width - MARGIN));
    const top = Math.max(MARGIN, Math.min(contextMenu.y, window.innerHeight - height - MARGIN));
    setMenuPos({ left, top });
  }, [contextMenu.visible, contextMenu.x, contextMenu.y, contextMenu.element]);
  // Open submenu of the context menu: { padre, top, left | right } beside its
  // entry; on a touch screen its mandos go inside the menu, below the entry.
  const [submenuMandos, setSubmenuMandos] = useState(null);
  useEffect(() => { setSubmenuMandos(null); }, [contextMenu.visible, contextMenu.element]);
  const abrirSubmenuMandos = (e, padre) => {
    const r = e.currentTarget.getBoundingClientRect();
    const top = Math.max(4, r.top - 5);
    setSubmenuMandos(r.right + SUBMENU_MANDOS_WIDTH > window.innerWidth
      ? { padre, top, right: window.innerWidth - r.left }
      : { padre, top, left: r.right });
  };

  const MIN_ZOOM = 0.25;
  const MAX_ZOOM = 8;
  const ZOOM_STEP = 0.2;

  // Mirrors zoomRef for the percentage label.
  const [zoomPct, setZoomPct] = useState(() => Math.round(zoomRef.current * 100));

  // Point of the layout (as fractions of its size) that is at {x, y}, in client
  // coordinates; null if there is no layout yet.
  const puntoLayout = ({ x, y }) => {
    const r = layoutRef.current?.getBoundingClientRect();
    if (!r || !(r.width > 0 && r.height > 0)) return null;
    return { fx: (x - r.left) / r.width, fy: (y - r.top) / r.height };
  };
  // Scrolls so that a point of the layout ends up at {x, y}.
  const llevarPunto = (punto, { x, y }) => {
    const scroller = panelScrollRef.current;
    if (!punto || !scroller) return;
    const r = layoutRef.current.getBoundingClientRect();
    scroller.scrollLeft += r.left + punto.fx * r.width - x;
    scroller.scrollTop += r.top + punto.fy * r.height - y;
  };
  const centroPanel = () => {
    const r = panelScrollRef.current.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  };

  // On a phone 100 % is much wider than the window (see anchoBase): it can
  // always be zoomed out until the whole layout fits.
  const limitarZoom = (zoom) =>
    Math.min(MAX_ZOOM, Math.max(Math.min(MIN_ZOOM, window.innerWidth / anchoBase()), zoom));
  const aplicarZoom = (zoom) => {
    zoomRef.current = zoom;
    setZoomPct(Math.round(zoom * 100));
    applyLayoutSize();
  };

  // anchor: optional {x, y} in client coordinates that must stay fixed on
  // screen while zooming (e.g. the mouse position for Ctrl+wheel).
  const changeZoom = (delta, anchor) => {
    const next = limitarZoom(+(zoomRef.current + delta).toFixed(2));
    if (next === zoomRef.current) return;
    // Fraction of the layout that is under the anchor before resizing.
    const punto = anchor && puntoLayout(anchor);
    aplicarZoom(next);
    if (punto) llevarPunto(punto, anchor);
  };

  const resetZoom = () => {
    zoomRef.current = 1;
    setZoomPct(100);
    applyLayoutSize(true);
  };

  // Touch: a long press is a right click, and two fingers zoom the layout
  // keeping the point between them under them.
  useEffect(() => {
    const el = panelScrollRef.current;
    if (!el) return;
    return instalarGestos(el, {
      esPlano: (t) => t === el || t === panelRef.current || !!layoutRef.current?.contains(t),
      onPellizco: (centro) => {
        const zoom = zoomRef.current;
        const punto = puntoLayout(centro);
        return (escala, nuevoCentro) => {
          aplicarZoom(limitarZoom(zoom * escala));
          llevarPunto(punto, nuevoCentro);
        };
      },
    });
  }, []);

  // Re-fit the SVG width only on real window resizes. Browser page-zoom also
  // fires "resize" while changing devicePixelRatio, so if the DPR changed we
  // treat it as a zoom and leave the enlarged size alone (otherwise zooming in
  // would be immediately undone).
  useEffect(() => {
    let lastDpr = window.devicePixelRatio;
    let lastAncho = window.innerWidth;
    let giro = null; // { punto, temporizador } while the phone is being rotated
    const handleResize = () => {
      if (ajustarAlto()) {
        // Phone: only when it is rotated, not when the keyboard or the address
        // bar change the height. A rotation gives several resizes, and the
        // bars adapt too: the panel is measured when all has settled.
        if (window.innerWidth === lastAncho && !giro) return;
        clearTimeout(giro?.temporizador);
        giro = {
          // What was at the centre: the panel already has its new width here.
          punto: giro ? giro.punto : puntoLayout({ ...centroPanel(), x: lastAncho / 2 }),
          temporizador: setTimeout(() => {
            const { punto } = giro;
            giro = null;
            applyLayoutSize(true);
            llevarPunto(punto, centroPanel());
          }, 150),
        };
        lastAncho = window.innerWidth;
        return;
      }
      lastAncho = window.innerWidth;
      const dprChanged =
        Math.round(window.devicePixelRatio * 100) !== Math.round(lastDpr * 100);
      if (dprChanged || !layoutRef.current) {
        lastDpr = window.devicePixelRatio;
        return;
      }
      applyLayoutSize();
    };
    window.addEventListener("resize", handleResize);
    return () => {
      clearTimeout(giro?.temporizador);
      window.removeEventListener("resize", handleResize);
    };
  }, []);

  // The zonas may arrive after the layout, and on a phone their row leaves less
  // height for it: fit it again, unless it has already been zoomed.
  const hayZonas = zonas.length > 0;
  useLayoutEffect(() => {
    if (ajustarAlto() && zoomRef.current === 1) applyLayoutSize(true);
  }, [hayZonas]);

  // Use the mouse wheel for HORIZONTAL scrolling over the layout only.
  useEffect(() => {
    const el = panelScrollRef.current;
    if (!el) return;
    const handler = (e) => {
      // Ctrl/Cmd + wheel -> zoom the layout in/out
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        changeZoom(Math.sign(e.deltaY) < 0 ? ZOOM_STEP : -ZOOM_STEP, { x: e.clientX, y: e.clientY });
        return;
      }
      // Shift + wheel -> vertical scroll over the panel
      /*if (e.shiftKey) {
        e.preventDefault();
        el.scrollTop += e.deltaY || e.deltaX;
        return;
      }
      // Plain wheel -> horizontal scroll over the layout
      e.preventDefault();
      el.scrollLeft += e.deltaY || e.deltaX;*/
    };
    el.addEventListener("wheel", handler, { passive: false });
    return () => el.removeEventListener("wheel", handler);
  }, []);

  // Compact: they do not fit in the top bar, so they go in the options menu
  // (on a phone the layout is zoomed with two fingers).
  const botonesZoom = (
    <>
      <button onClick={() => changeZoom(-ZOOM_STEP, compacto ? centroPanel() : undefined)} title="Alejar" style={compacto ? zoomBtnCompacto : zoomBtnStyle}>−</button>
      <span style={{ color: "#fff", fontSize: 12, minWidth: 46, textAlign: "center" }}>{zoomPct}%</span>
      <button onClick={() => changeZoom(ZOOM_STEP, compacto ? centroPanel() : undefined)} title="Acercar" style={compacto ? zoomBtnCompacto : zoomBtnStyle}>+</button>
      <button
        onClick={resetZoom}
        title="Restablecer"
        style={{ ...(compacto ? zoomBtnCompacto : zoomBtnStyle), whiteSpace: "nowrap" }}
      >
        Reset
      </button>
    </>
  );

  // Compact: the buttons of the command bar share its width.
  const botonBarra = compacto ? { flex: "1 1 auto", padding: "9px 8px" } : null;

  return (
    <div
      ref={visorRef}
      className={barraOculta ? "visor visor-deslizable" : "visor"}
      onScroll={(e) => {
        const { scrollTop, scrollHeight, clientHeight } = e.currentTarget;
        setBarraVisible(scrollTop > (scrollHeight - clientHeight) / 2);
      }}
      style={{
        display: "flex",
        flexDirection: "column",
        width: "100vw",
        boxSizing: "border-box",
        background: "#000",
        overflowX: "hidden",
        overflowY: barraOculta ? "auto" : "hidden",
      }}
    >
      {/* Top bar and layout: with the command bar hidden, they fill the screen. */}
      <div
        style={barraOculta
          ? { flex: "0 0 100%", minHeight: 0, display: "flex", flexDirection: "column", scrollSnapAlign: "start", position: "relative" }
          : { display: "contents" }}
      >
      {/* Barra superior: estado + fecha/hora, zonas de control y zoom */}
      <div
        style={{
          flex: "0 0 auto",
          display: "flex",
          alignItems: "center",
          gap: compacto ? 8 : 12,
          padding: compacto ? "4px 8px" : "2px 12px",
          ...(compacto && { position: "relative", flexWrap: apaisado ? "nowrap" : "wrap" }),
          background: "#000",
          color: "#fff",
          userSelect: "none",
        }}
      >
        {/* Cuadraditos de estado + fecha/hora (izquierda) y, a su derecha, el usuario y la banda */}
        <div
          style={{
            flex: compacto && apaisado ? "0 1 auto" : "1 1 0",
            display: "flex",
            justifyContent: "flex-start",
            alignItems: "center",
            gap: compacto ? 8 : 12,
            ...(compacto && { minWidth: 0 }),
          }}
        >
          <div style={compacto ? { flex: "0 0 auto" } : undefined}>
            <Clock compacto={compacto} />
            <div style={{ display: "flex" }}>
              {STATUS_COLORS.map((color) => (
                <span key={`fixed-${color}`} style={statusSquare(color)} />
              ))}
            </div>
            <div style={{ display: "flex" }}>
              {STATUS_COLORS.map((color) => (
                <span
                  key={`blink-${color}`}
                  className="blink"
                  style={statusSquare(color)}
                />
              ))}
            </div>
          </div>
          <MenuUsuario usuario={usuario} onLogin={onLogin} onLogout={onLogout} apiBase={apiBase} />
          <SelectorBanda bandas={bandas} banda={banda} onBanda={onBanda} />
        </div>

        {/* Indicadores de control de zonas (centro) */}
        {zonas.length > 0 && (
          <IndicadoresZonas zonas={zonas} depComunicacion={depComunicacion} onAccion={onZonaAccion} />
        )}

        {/* Opciones y zoom (derecha) */}
        <div style={{ flex: compacto ? "0 0 auto" : "1 1 0", display: "flex", justifyContent: "flex-end", alignItems: "center", gap: 6 }}>
          <MenuOpciones opciones={opciones} setOpcion={setOpcion}>
            {compacto && (
              <div style={{ display: "flex", alignItems: "center", gap: 6, padding: "8px 0 4px", borderTop: "1px solid #444" }}>
                {botonesZoom}
              </div>
            )}
          </MenuOpciones>
          {!compacto && botonesZoom}
        </div>
      </div>
      <div
        id="panel-container"
        className="plano"
        ref={panelScrollRef}
        style={{
          flexGrow: 1,
          display: "flex",
          minHeight: compacto ? 120 : 300,
          position: "relative",
          overflow: "auto",
          borderTop: "2px solid #555",
        }}
        onContextMenu={onPanelContextMenu}
      >

        {/* Aviso de ME pendiente (blanco sobre rojo, centrado) */}
        {mePendiente !== "" && (
          <div
            style={{
              position: "fixed",
              top: "50%",
              left: "50%",
              transform: "translate(-50%, -50%)",
              zIndex: 1000,
              background: "#f00",
              color: "#fff",
              padding: "16px 28px",
              borderRadius: 8,
              fontSize: 18,
              fontWeight: 600,
              textAlign: "center",
              maxWidth: "80vw",
              boxShadow: "0 6px 24px rgba(0,0,0,0.7)",
            }}
          >
            {mePendiente.split(' ')[1]+ ": " + MANDOS_ESPECIALES[mePendiente.split(' ')[0]] || mePendiente}
          </div>
        )}

        <div
          ref={panelRef}
          className="panel"
          style={{ margin: "auto" }}
        >
          {numeraTrenCv && (
            <div style={{
              position: "fixed",
              top: 0,
              left: 0,
              right: 0,
              zIndex: 300,
              display: "flex",
              justifyContent: "center",
              pointerEvents: "none",
            }}>
              <div style={{
                marginTop: 20,
                background: "#1b1b1f",
                border: "1px solid #555",
                borderRadius: 8,
                padding: 16,
                minWidth: 280,
                boxShadow: "0 6px 24px rgba(0,0,0,0.7)",
                color: "#fff",
                pointerEvents: "auto",
              }}>
                <div style={{ fontWeight: 600, marginBottom: 10, fontSize: 14 }}>
                  Número de tren en {numeraTrenCv}
                </div>
                <input
                  type="text"
                  value={numeraTren}
                  onChange={(e) => setNumeraTren(e.target.value)}
                  autoFocus
                  style={{
                    width: "100%",
                    boxSizing: "border-box",
                    padding: "8px 10px",
                    borderRadius: 6,
                    border: "1px solid rgba(255,255,255,0.15)",
                    background: "#2a2a2e",
                    color: "#fff",
                    marginBottom: 12,
                  }}
                />
                <div style={{ display: "flex", gap: 8 }}>
                  <button
                    onClick={onNumerarOk}
                    style={{ flex: 1, padding: "7px 10px", borderRadius: 6, border: "none", background: "#0a84ff", color: "#fff", cursor: "pointer" }}
                  >
                    OK
                  </button>
                  <button
                    onClick={onNumerarCancel}
                    style={{ flex: 1, padding: "7px 10px", borderRadius: 6, border: "none", background: "#666", color: "#fff", cursor: "pointer" }}
                  >
                    Cancelar
                  </button>
                </div>
              </div>
            </div>
          )}
          <div ref={layoutRef} style={{height: "auto"}}/>
          {contextMenu.visible && contextMenu.element && (
          <div
            id="context-menu"
            ref={contextMenuRef}
            style={{
              position: "fixed",
              top: menuPos ? menuPos.top : contextMenu.y,
              left: menuPos ? menuPos.left : contextMenu.x,
              visibility: menuPos ? "visible" : "hidden",
              maxHeight: "calc(100dvh - 8px)",
              overflowY: "auto",
              boxSizing: "border-box",
              background: "#222",
              color: "#fff",
              border: "1px solid #555",
              borderRadius: 6,
              zIndex: 100,
              padding: 4,
              minWidth: 120,
            }}
          >
            <div
              style={{
                padding: "4px 8px",
                fontWeight: "bold",
                fontSize: "14px",
                color: "#fff",
              }}
            >
              {contextMenu.element.Estación} {contextMenu.element.Id}
            </div>
            <hr
              style={{
                margin: "4px 0",
                border: "none",
                borderTop: "1px solid #444",
              }}
            />
            {agruparMandos(contextMenu.element.Mandos).map(({ mando, hijos }) => {
              const estilo = (m) => ({
                padding: tactil ? "10px 14px" : "4px 10px",
                whiteSpace: "nowrap",
                cursor: "pointer",
                borderRadius: 3,
                color: MANDOS_ESPECIALES[m] ? '#f00' : '#fff',
              });
              const resaltar = (e) => { e.currentTarget.style.background = "rgba(255,255,255,0.12)"; };
              const quitarResalte = (e) => { e.currentTarget.style.background = "transparent"; };
              const opcion = (m, extra = {}) => (
                <div
                  key={m}
                  style={{ ...estilo(m), ...extra }}
                  onMouseEnter={resaltar}
                  onMouseLeave={quitarResalte}
                  onClick={() => onMandoSelect(contextMenu.element, m)}
                >
                  {m}
                </div>
              );
              if (hijos.length === 0) {
                return (
                  <div key={mando} onMouseEnter={() => setSubmenuMandos(null)}>
                    {opcion(mando)}
                  </div>
                );
              }
              // The entry sets its own mando; its alternativos are in the
              // submenu: beside it when hovered, or below it after a tap
              // on the arrow on a touch screen.
              const abierto = submenuMandos?.padre === mando;
              return (
                <div key={mando}>
                  <div
                    style={{
                      ...estilo(mando),
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: 12,
                      background: abierto ? "rgba(255,255,255,0.12)" : "transparent",
                    }}
                    onMouseEnter={(e) => { if (!tactil) abrirSubmenuMandos(e, mando); }}
                    onClick={() => onMandoSelect(contextMenu.element, mando)}
                  >
                    <span>{mando}</span>
                    <span
                      style={tactil ? { padding: "0 4px 0 16px", margin: "-10px -14px -10px 0", alignSelf: "stretch", display: "flex", alignItems: "center" } : undefined}
                      onClick={(e) => {
                        if (!tactil) return;
                        e.stopPropagation();
                        setSubmenuMandos(abierto ? null : { padre: mando });
                      }}
                    >
                      {tactil && abierto ? "▾" : "▸"}
                    </span>
                  </div>
                  {abierto && tactil && hijos.map((m) => opcion(m, { paddingLeft: 30 }))}
                  {abierto && !tactil && (
                    <div
                      style={{
                        position: "fixed",
                        top: submenuMandos.top,
                        left: submenuMandos.left,
                        right: submenuMandos.right,
                        maxHeight: `calc(100dvh - ${submenuMandos.top}px - 8px)`,
                        overflowY: "auto",
                        boxSizing: "border-box",
                        background: "#222",
                        color: "#fff",
                        border: "1px solid #555",
                        borderRadius: 6,
                        zIndex: 101,
                        padding: 4,
                        minWidth: 80,
                        maxWidth: SUBMENU_MANDOS_WIDTH,
                      }}
                    >
                      {hijos.map((m) => opcion(m))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
        </div>
      </div>
      {barraOculta && !barraVisible && (
        <TiraMandos mando={String(cmdText ?? "").trim()} aviso={aviso} onAbrir={mostrarBarra} />
      )}
      </div>
      {DEBUG_MODE && cvs.length > 0 && (
        <div
          style={{
            width: "100vw",
            boxSizing: "border-box",
            flex: "0 0 auto",
            display: "flex",
            alignItems: "center",
            background: "#333",
            padding: "8px 16px",
            minHeight: 40,
            borderTop: "1px solid rgba(255,255,255,0.08)",
            overflowX: "auto",
          }}
        >
          {cvs.length > 0 && (
            <ContadoresEjes columns={cvs} labels={["liberar", "ocupar"]} onAction={onCvAction}/>
          )}
        </div>
      )}
      {DEBUG_MODE && cejes.length > 0 && (
        <div
          style={{
            width: "100vw",
            boxSizing: "border-box",
            flex: "0 0 auto",
            display: "flex",
            alignItems: "center",
            background: "#2b2b2b",
            padding: "8px 16px",
            minHeight: 40,
            borderTop: "1px solid rgba(255,255,255,0.08)",
            overflowX: "auto",
          }}
        >
          <ContadoresEjes columns={cejes} onAction={onCejeAction}/>
        </div>
      )}
      {/* Barra de mandos y registro. Compact: the log on top, then the input
          and the buttons, in one or two rows depending on the width. */}
      <div
        style={{
          width: "100vw",
          boxSizing: "border-box",
          flex: "0 0 auto",
          display: "flex",
          flexWrap: compacto ? "wrap" : "nowrap",
          alignItems: "stretch",
          gap: compacto ? 8 : 20,
          background: "#444",
          padding: compacto ? "6px 8px" : "12px 16px",
          minHeight: 52,
          borderTop: "1px solid rgba(255,255,255,0.15)",
          scrollSnapAlign: barraOculta ? "end" : undefined,
        }}
      >
        <div style={compacto ? { display: "contents" } : { display: "flex", flexDirection: "column", alignItems: "flex-start" }}>
          <input
            list="cmd-history"
            value={cmdText}
            onChange={(e) => setCmdText(e.target.value)}
            disabled={!puedeMandar}
            placeholder={puedeMandar ? "Introducir comando..." : "Solo visualización"}
            style={{
              ...(compacto
                ? { flex: "1 1 240px", minWidth: 0, boxSizing: "border-box" }
                : { width: 260, maxWidth: "60vw" }),
              padding: "8px 10px",
              borderRadius: 6,
              border: "1px solid rgba(255,255,255,0.12)",
              background: "#222",
              color: "#fff",
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                sendCommand();
              }
              if (e.key === "F1" && mePendiente !== "") {
                e.preventDefault();
                handleME();
              }
            }}
          />
          <datalist id="cmd-history">
            {cmdHistory.map((cmd, i) => (
              <option key={i} value={cmd} />
            ))}
          </datalist>
          <div style={compacto ? { flex: "1 1 auto", display: "flex", gap: 8 } : { marginTop: 10, display: "flex", gap: 10 }}>
            <button onClick={handleCancelButton} disabled={!puedeMandar} style={{ background: "#666", color: "#fff", ...botonBarra }}>
              Cancelar
            </button>
            <button onClick={sendCommand} disabled={!puedeMandar} style={{ background: "#0a84ff", color: "#fff", ...botonBarra }}>
              Ejecutar
            </button>
          </div>
        </div>
        <div style={compacto ? { flex: "1 1 auto", display: "flex", gap: 8 } : { display: "flex", flexDirection: "column", alignItems: "flex-start" }}>
          <div style={compacto ? { flex: 1, display: "flex" } : undefined}>
            <button
              style={{
                ...botonBarra,
                background: mePendiente !== "" ? "#f00" : "#c8c8c8",
                color: "#000",
                cursor: mePendiente !== "" ? "pointer" : "not-allowed"
              }}
              onClick={handleME}
              disabled={mePendiente === ""}
            >
              ME
            </button>
          </div>
          <div style={compacto ? { flex: 1, display: "flex" } : undefined}>
            <button
              style={{
                ...botonBarra,
                background: mePendiente !== "" ? "#00f" : "#c8c8c8",
                color: "#000",
                cursor: mePendiente !== "" ? "pointer" : "not-allowed"
              }}
              onClick={cancelME}
              disabled={mePendiente === ""}
            >
              BL
            </button>
          </div>
        </div>

        {compacto ? (
          <div
            onClick={() => setLogAbierto((a) => !a)}
            style={{
              order: -1,
              flex: "1 1 100%",
              minWidth: 0,
              boxSizing: "border-box",
              display: "flex",
              gap: 6,
              color: "#fff",
              fontSize: 13,
              background: "rgba(0,0,0,0.5)",
              padding: "5px 8px",
              borderRadius: 6,
              cursor: "pointer",
              overflowY: "auto",
              maxHeight: "30dvh",
            }}
          >
            <span>{logAbierto ? "▾" : "▸"}</span>
            <div style={{ flex: "1 1 0", minWidth: 0 }}>
              {log.length === 0 && <div style={{ color: "#aaa" }}>Registro</div>}
              {(logAbierto ? log : log.slice(0, 1)).map((item) => (
                <div
                  key={item.id}
                  style={logAbierto ? undefined : { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
                >
                  {item.text}
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div
            style={{
              flex: "1 1 auto",
              minWidth: 160,
              color: "#fff",
              fontSize: 14,
              background: "rgba(0,0,0,0.5)",
              padding: "4px 8px",
              borderRadius: 6,
              overflowY: 'auto',
              maxHeight: "10vh"
            }}
          >
            {log.map((item) => (
              <div key={item.id}>{item.text}</div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

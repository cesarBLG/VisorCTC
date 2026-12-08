import { useEffect, useLayoutEffect, useState, useRef } from "react";
import ContadoresEjes from "./cejes";
import IndicadoresZonas from "./zonas";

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

// Date/time indicator. Kept in its own component so the 500 ms tick only
// re-renders this text, not the whole panel (log, menus, buttons...).
function Clock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 500);
    return () => clearInterval(t);
  }, []);
  return (
    <div style={{ fontSize: 11, fontFamily: "monospace", whiteSpace: "nowrap" }}>
      {now.toLocaleTimeString("es-ES", { hour12: false })} {now.toLocaleDateString("es-ES")}
    </div>
  );
}

// User options shown in the "Opciones" menu.
const OPCIONES = [
  ["marcarRutas", "Marcar rutas posibles"],
  ["confirmarMandos", "Requerir confirmación mandos"],
];

function MenuOpciones({ opciones, setOpcion }) {
  const [abierto, setAbierto] = useState(false);
  const ref = useRef(null);
  // Close when clicking anywhere outside the menu.
  useEffect(() => {
    if (!abierto) return;
    const handler = (e) => {
      if (ref.current && !ref.current.contains(e.target)) setAbierto(false);
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [abierto]);
  return (
    <div ref={ref} style={{ position: "relative" }}>
      <button onClick={() => setAbierto((a) => !a)} title="Opciones" style={zoomBtnStyle}>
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
            fontSize: 13,
          }}
        >
          {OPCIONES.map(([clave, texto]) => (
            <label key={clave} style={{ display: "flex", alignItems: "center", gap: 6, padding: "3px 0", cursor: "pointer" }}>
              <input
                type="checkbox"
                checked={!!opciones[clave]}
                onChange={(e) => setOpcion(clave, e.target.checked)}
              />
              {texto}
            </label>
          ))}
        </div>
      )}
    </div>
  );
}

const inputStyle = {
  width: "100%",
  boxSizing: "border-box",
  padding: "6px 8px",
  borderRadius: 4,
  border: "1px solid rgba(255,255,255,0.15)",
  background: "#2a2a2e",
  color: "#fff",
  marginBottom: 6,
};

// Current user and role; its menu changes to another user (or back to a guest).
function MenuUsuario({ usuario, onLogin, onLogout }) {
  const [abierto, setAbierto] = useState(false);
  const [nombre, setNombre] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState(null);
  const [enviando, setEnviando] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!abierto) return;
    const handler = (e) => {
      if (ref.current && !ref.current.contains(e.target)) setAbierto(false);
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [abierto]);

  const entrar = async (e) => {
    e.preventDefault();
    setEnviando(true);
    const err = await onLogin(nombre.trim(), password);
    setEnviando(false);
    setPassword("");
    setError(err);
    if (!err) {
      setNombre("");
      setAbierto(false);
    }
  };

  return (
    <div ref={ref} style={{ position: "relative" }}>
      <button
        onClick={() => { setAbierto((a) => !a); setError(null); }}
        title="Cambiar de usuario"
        style={{ ...zoomBtnStyle, whiteSpace: "nowrap" }}
      >
        {usuario ? `${usuario.Nombre} · ${usuario.Rol}` : "Sin conexión"}
      </button>
      {abierto && (
        <form
          onSubmit={entrar}
          style={{
            position: "absolute",
            left: 0,
            top: "calc(100% + 4px)",
            zIndex: 200,
            background: "#222",
            border: "1px solid #555",
            borderRadius: 6,
            padding: 10,
            width: 200,
            fontSize: 13,
          }}
        >
          <div style={{ fontWeight: 600, marginBottom: 8 }}>Cambiar de usuario</div>
          <input
            placeholder="Usuario"
            autoComplete="username"
            value={nombre}
            onChange={(e) => setNombre(e.target.value)}
            autoFocus
            style={inputStyle}
          />
          <input
            type="password"
            placeholder="Contraseña"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            style={inputStyle}
          />
          {error && <div style={{ color: "#f66", marginBottom: 6 }}>{error}</div>}
          <div style={{ display: "flex", gap: 6 }}>
            <button
              type="submit"
              disabled={enviando || !nombre.trim()}
              style={{ flex: 1, background: "#0a84ff", color: "#fff", border: "none", borderRadius: 4, padding: "5px 8px", cursor: "pointer" }}
            >
              Entrar
            </button>
            {usuario && !usuario.Invitado && (
              <button
                type="button"
                onClick={() => { setAbierto(false); onLogout(); }}
                style={{ flex: 1, background: "#666", color: "#fff", border: "none", borderRadius: 4, padding: "5px 8px", cursor: "pointer", whiteSpace: "nowrap" }}
              >
                Cerrar sesión
              </button>
            )}
          </div>
        </form>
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
    // opciones de usuario
    opciones,
    setOpcion,
  }
) {
  const panelScrollRef = useRef(null);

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

  const MIN_ZOOM = 0.25;
  const MAX_ZOOM = 8;
  const ZOOM_STEP = 0.2;

  // Mirrors zoomRef for the percentage label.
  const [zoomPct, setZoomPct] = useState(() => Math.round(zoomRef.current * 100));

  const changeZoom = (delta) => {
    const next = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, +(zoomRef.current + delta).toFixed(2)));
    zoomRef.current = next;
    setZoomPct(Math.round(next * 100));
    applyLayoutSize();
  };

  const resetZoom = () => {
    zoomRef.current = 1;
    setZoomPct(100);
    applyLayoutSize();
  };

  // Re-fit the SVG width only on real window resizes. Browser page-zoom also
  // fires "resize" while changing devicePixelRatio, so if the DPR changed we
  // treat it as a zoom and leave the enlarged size alone (otherwise zooming in
  // would be immediately undone).
  useEffect(() => {
    let lastDpr = window.devicePixelRatio;
    const handleResize = () => {
      const dprChanged =
        Math.round(window.devicePixelRatio * 100) !== Math.round(lastDpr * 100);
      if (dprChanged || !layoutRef.current) {
        lastDpr = window.devicePixelRatio;
        return;
      }
      applyLayoutSize();
    };
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  // Use the mouse wheel for HORIZONTAL scrolling over the layout only.
  useEffect(() => {
    const el = panelScrollRef.current;
    if (!el) return;
    const handler = (e) => {
      // Ctrl/Cmd + wheel -> zoom the layout in/out
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        changeZoom(Math.sign(e.deltaY) < 0 ? ZOOM_STEP : -ZOOM_STEP);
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

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        width: "100vw",
        height: "100vh",
        boxSizing: "border-box",
        background: "#000",
        overflowX: "hidden",
        overflowY: "hidden",
      }}
    >
      {/* Barra superior: estado + fecha/hora, zonas de control y zoom */}
      <div
        style={{
          flex: "0 0 auto",
          display: "flex",
          alignItems: "center",
          gap: 12,
          padding: "2px 12px",
          background: "#000",
          color: "#fff",
          userSelect: "none",
        }}
      >
        {/* Cuadraditos de estado + fecha/hora (izquierda) y, a su derecha, el usuario */}
        <div style={{ flex: "1 1 0", display: "flex", justifyContent: "flex-start", alignItems: "center", gap: 12 }}>
          <div>
            <Clock />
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
          <MenuUsuario usuario={usuario} onLogin={onLogin} onLogout={onLogout} />
        </div>

        {/* Indicadores de control de zonas (centro) */}
        {zonas.length > 0 && (
          <IndicadoresZonas zonas={zonas} depComunicacion={depComunicacion} onAccion={onZonaAccion} />
        )}

        {/* Opciones y zoom (derecha) */}
        <div style={{ flex: "1 1 0", display: "flex", justifyContent: "flex-end", alignItems: "center", gap: 6 }}>
          <MenuOpciones opciones={opciones} setOpcion={setOpcion} />
          <button onClick={() => changeZoom(-ZOOM_STEP)} title="Alejar" style={zoomBtnStyle}>−</button>
          <span style={{ color: "#fff", fontSize: 12, minWidth: 46, textAlign: "center" }}>{zoomPct}%</span>
          <button onClick={() => changeZoom(ZOOM_STEP)} title="Acercar" style={zoomBtnStyle}>+</button>
          <button
            onClick={resetZoom}
            title="Restablecer"
            style={{ ...zoomBtnStyle, whiteSpace: "nowrap" }}
          >
            Reset
          </button>
        </div>
      </div>
      <div
        id="panel-container"
        ref={panelScrollRef}
        style={{
          flexGrow: 1,
          display: "flex",
          minHeight: "300px",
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
              maxHeight: "calc(100vh - 8px)",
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
            {contextMenu.element.Mandos?.map((mando) => (
              <div
                key={mando}
                style={{
                  padding: "4px 10px",
                  whiteSpace: "nowrap",
                  cursor: "pointer",
                  borderRadius: 3,
                  color: MANDOS_ESPECIALES[mando] ? '#f00' : '#fff',
                }}
                onMouseEnter={(e) => { e.currentTarget.style.background = "rgba(255,255,255,0.12)"; }}
                onMouseLeave={(e) => { e.currentTarget.style.background = "transparent"; }}
                onClick={() => onMandoSelect(contextMenu.element, mando)}
              >
                {mando}
              </div>
            ))}
          </div>
        )}
        </div>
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
      <div
        style={{
          width: "100vw",
          boxSizing: "border-box",
          flex: "0 0 auto",
          display: "flex",
          alignItems: "stretch",
          gap: 20,
          background: "#444",
          padding: "12px 16px",
          minHeight: 52,
          borderTop: "1px solid rgba(255,255,255,0.15)",
        }}
      >
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start" }}>
          <input
            list="cmd-history"
            value={cmdText}
            onChange={(e) => setCmdText(e.target.value)}
            disabled={!puedeMandar}
            placeholder={puedeMandar ? "Introducir comando..." : "Solo visualización"}
            style={{
              width: 260,
              maxWidth: "60vw",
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
          <div style={{ marginTop: 10, display: "flex", gap: 10 }}>
            <button onClick={handleCancelButton} disabled={!puedeMandar} style={{ background: "#666", color: "#fff" }}>
              Cancelar
            </button>
            <button onClick={sendCommand} disabled={!puedeMandar} style={{ background: "#0a84ff", color: "#fff" }}>
              Ejecutar
            </button>
          </div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start" }}>
          <div>
            <button
              style={{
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
          <div>
            <button
              style={{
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
      </div>
    </div>
  );
}

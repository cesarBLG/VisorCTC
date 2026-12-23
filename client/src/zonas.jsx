import { useEffect, useRef, useState } from "react";
import { useApaisado, useCompacto, useTactil } from "./dispositivo";

// Indicadores de control de zonas (parte superior de la ventana).
// Fondo: estado de control de la zona por parte de este operador.
const CONTROL_COLORS = {
  no_controlada: "#000",
  controlada: "#f00",
  cedida: "#00f",
  ofrecida: "#f26a21",
};
// Barras inferiores: numeración (arriba) y enrutamiento (abajo).
const MODO_COLORS = {
  manual: "#000",
  SGR: "#00f",
  CTC: "#0f0",
};

const menuItemStyle = {
  padding: "4px 10px",
  whiteSpace: "nowrap",
  cursor: "pointer",
  borderRadius: 3,
};

const menuStyle = {
  position: "fixed",
  background: "#222",
  color: "#fff",
  border: "1px solid #555",
  borderRadius: 6,
  zIndex: 1100,
  padding: 4,
  minWidth: 120,
  overflowY: "auto",
  boxSizing: "border-box",
};
const SUBMENU_WIDTH = 180;
const MENU_TACTIL_WIDTH = 240;

const resaltar = (e) => { e.currentTarget.style.background = "rgba(255,255,255,0.12)"; };
const quitarResalte = (e) => { e.currentTarget.style.background = "transparent"; };

// Who controls the zona and to whom it is offered, as plain text.
const descripcionControl = (zona) => {
  const control = zona.Controlador ? `Controlada por ${zona.Controlador}` : "Libre";
  if (!zona.Ofrecida) return control;
  return `${control}, ofrecida a ${zona.Destinatario ?? "todos"}`;
};
const descripcionEnrutador = (zona) => (zona.Enrutamiento === "CTC" ? "Enrutador activo" : "Enrutamiento manual");

// zonas: as sent by the server ({ Id, Nombre, Dependencias, Estado, Controlador,
// Ofrecida, Destinatario, Tomar, Ceder, Ofrecer, Retirar, Anular, Destinatarios,
// Numeracion, Enrutamiento, ActivarEnrutador, DesactivarEnrutador }).
// Destinatarios: active users this user may offer the zona to by name.
// depComunicacion: dependencia -> true while its data is valid (DEP_DAT = 1).
// onAccion(id, accion, destinatario): accion is tomar, ceder, retirar, anular,
// activar_enrutador or desactivar_enrutador.
export default function IndicadoresZonas({ zonas, depComunicacion, onAccion }) {
  const [menu, setMenu] = useState(null); // { x, y, zona }
  // "Ofrecer a" / "Ceder a" submenu, placed beside its item: { top, left | right }.
  // On a touch screen its names go inside the menu, below the item.
  const [submenu, setSubmenu] = useState(null);
  const compacto = useCompacto();
  const apaisado = useApaisado();
  const tactil = useTactil();
  // Pointer of the last press on a zona: a tap opens the menu, as a right click does.
  const punteroRef = useRef("mouse");
  const menuRef = useRef(null);
  const itemStyle = tactil ? { ...menuItemStyle, padding: "10px 12px" } : menuItemStyle;

  // Any click elsewhere (or Escape) closes the menu.
  useEffect(() => {
    if (!menu) return;
    const close = () => { setMenu(null); setSubmenu(null); };
    const onKey = (e) => { if (e.key === "Escape") close(); };
    // Phones send no click for a tap on something that is not clickable.
    const onPointerDown = (e) => {
      if (e.pointerType !== "mouse" && !menuRef.current?.contains(e.target)) close();
    };
    window.addEventListener("click", close);
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("click", close);
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [menu]);

  // Keep the menu showing the zona's current state.
  const zonaMenu = menu && zonas.find((z) => z.Id === menu.zona);

  const openMenu = (e, zona) => {
    e.preventDefault();
    e.stopPropagation();
    const x = Math.max(4, Math.min(e.clientX, window.innerWidth - (tactil ? MENU_TACTIL_WIDTH + 4 : 160)));
    setMenu({ x, y: e.clientY, zona: zona.Id });
    setSubmenu(null);
  };

  const cerrar = () => {
    setMenu(null);
    setSubmenu(null);
  };

  // Open the submenu to the right of its item, or to the left if it does not fit.
  const abrirSubmenu = (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    const top = Math.max(4, r.top - 5);
    setSubmenu(r.right + SUBMENU_WIDTH > window.innerWidth
      ? { top, right: window.innerWidth - r.left }
      : { top, left: r.right });
  };

  return (
    <div
      style={{
        // Compact: a row of their own, or the free space if held sideways.
        flex: !compacto ? "0 1 auto" : apaisado ? "1 1 0" : "1 1 100%",
        order: compacto && !apaisado ? 1 : 0,
        minWidth: 0,
        boxSizing: "border-box",
        display: "flex",
        justifyContent: "safe center",
        alignItems: "flex-start",
        gap: 2,
        padding: "2px 0",
        overflowX: "auto",
        userSelect: "none",
      }}
      onContextMenu={(e) => e.preventDefault()}
    >
      {zonas.map((zona) => {
        const sinComunicacion = zona.Dependencias.some((dep) => !depComunicacion[dep]);
        return (
          <div
            key={zona.Id}
            title={`Zona ${zona.Nombre}: ${zona.Dependencias.join(", ")}\n${descripcionControl(zona)}\n${descripcionEnrutador(zona)}`}
            style={{ flex: "0 0 auto", minWidth: compacto ? 72 : 96, display: "flex", flexDirection: "column", cursor: "context-menu" }}
            onPointerDown={(e) => { punteroRef.current = e.pointerType; }}
            onClick={(e) => { if (punteroRef.current !== "mouse") openMenu(e, zona); }}
            onContextMenu={(e) => openMenu(e, zona)}
          >
            <div
              style={{
                height: 32,
                padding: "0 10px",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                background: CONTROL_COLORS[zona.Estado] ?? "#000",
                fontFamily: "monospace",
                fontSize: compacto ? 18 : 22,
              }}
            >
              <span
                className={sinComunicacion ? "blink" : undefined}
                style={{ color: sinComunicacion ? "#ff0" : "#fff" }}
              >
                {zona.Nombre}
              </span>
            </div>
            <div style={{ height: compacto ? 5 : 8, background: MODO_COLORS[zona.Numeracion] ?? "#000" }} />
            <div style={{ height: compacto ? 5 : 8, background: MODO_COLORS[zona.Enrutamiento] ?? "#000" }} />
          </div>
        );
      })}
      {zonaMenu && (() => {
        // A Supervisor offers its zona to anyone or to any user; an Operador
        // cedes its zona to anyone or to a Supervisor.
        const ofrecer = zonaMenu.Ofrecer || zonaMenu.Ceder;
        const verbo = zonaMenu.Ofrecer ? "Ofrecer" : "Ceder";
        const nombres = ofrecer ? zonaMenu.Destinatarios ?? [] : [];
        const items = [
          zonaMenu.Tomar && ["tomar", "Tomar zona"],
          zonaMenu.Retirar && ["retirar", "Retirar zona"],
          zonaMenu.Anular && ["anular", "Anular oferta"],
          ofrecer && ["ceder", zonaMenu.Ofrecer ? "Ofrecer a todos" : "Ceder zona"],
          zonaMenu.ActivarEnrutador && ["activar_enrutador", "Activar enrutador"],
          zonaMenu.DesactivarEnrutador && ["desactivar_enrutador", "Desactivar enrutador"],
        ].filter(Boolean);
        const accion = (accion, destinatario = null) => {
          onAccion(zonaMenu.Id, accion, destinatario);
          cerrar();
        };
        const listaNombres = nombres.map((nombre) => (
          <div
            key={nombre}
            style={{ ...itemStyle, overflow: "hidden", textOverflow: "ellipsis", ...(tactil && { paddingLeft: 28 }) }}
            title={nombre}
            onMouseEnter={resaltar}
            onMouseLeave={quitarResalte}
            onClick={() => accion("ceder", nombre)}
          >
            {nombre}
          </div>
        ));
        return (
          <div
            ref={menuRef}
            style={{
              ...menuStyle,
              top: menu.y,
              left: menu.x,
              maxHeight: `calc(100dvh - ${menu.y}px - 8px)`,
              ...(tactil && { width: MENU_TACTIL_WIDTH }),
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ padding: "4px 8px", fontWeight: "bold", fontSize: 14 }}>Zona {zonaMenu.Nombre}</div>
            <hr style={{ margin: "4px 0", border: "none", borderTop: "1px solid #444" }} />
            <div style={{ ...menuItemStyle, cursor: "default", color: "#aaa", fontSize: 13, ...(tactil && { whiteSpace: "normal" }) }}>{descripcionControl(zonaMenu)}<br />{descripcionEnrutador(zonaMenu)}</div>
            {items.map(([id, texto]) => (
              <div
                key={id}
                style={itemStyle}
                onMouseEnter={(e) => { resaltar(e); setSubmenu(null); }}
                onMouseLeave={quitarResalte}
                onClick={() => accion(id)}
              >
                {texto}
              </div>
            ))}
            {nombres.length > 0 && (
              <div
                style={{
                  ...itemStyle,
                  display: "flex",
                  justifyContent: "space-between",
                  gap: 12,
                  background: submenu ? "rgba(255,255,255,0.12)" : "transparent",
                }}
                onMouseEnter={abrirSubmenu}
                onClick={abrirSubmenu}
              >
                <span>{verbo} a</span>
                <span>{tactil && submenu ? "▾" : "▸"}</span>
              </div>
            )}
            {submenu && tactil && listaNombres}
            {submenu && !tactil && nombres.length > 0 && (
              <div
                style={{
                  ...menuStyle,
                  top: submenu.top,
                  left: submenu.left,
                  right: submenu.right,
                  maxWidth: SUBMENU_WIDTH,
                  maxHeight: `calc(100dvh - ${submenu.top}px - 8px)`,
                }}
              >
                {listaNombres}
              </div>
            )}
          </div>
        );
      })()}
    </div>
  );
}

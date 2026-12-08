import { useEffect, useState } from "react";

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

const resaltar = (e) => { e.currentTarget.style.background = "rgba(255,255,255,0.12)"; };
const quitarResalte = (e) => { e.currentTarget.style.background = "transparent"; };

// Who controls the zona and to whom it is offered, as plain text.
const descripcionControl = (zona) => {
  const control = zona.Controlador ? `Controlada por ${zona.Controlador}` : "Libre";
  if (!zona.Ofrecida) return control;
  return `${control}, ofrecida a ${zona.Destinatario ?? "todos"}`;
};

// zonas: as sent by the server ({ Id, Nombre, Dependencias, Estado, Controlador,
// Ofrecida, Destinatario, Tomar, Ceder, Ofrecer, Retirar, Anular, Destinatarios,
// Numeracion, Enrutamiento }). Destinatarios: active users this user may offer
// the zona to by name.
// depComunicacion: dependencia -> true while its data is valid (DEP_DAT = 1).
// onAccion(id, accion, destinatario): accion is tomar, ceder, retirar or anular.
export default function IndicadoresZonas({ zonas, depComunicacion, onAccion }) {
  const [menu, setMenu] = useState(null); // { x, y, zona }
  // "Ofrecer a" / "Ceder a" submenu, placed beside its item: { top, left | right }.
  const [submenu, setSubmenu] = useState(null);

  // Any click elsewhere (or Escape) closes the menu.
  useEffect(() => {
    if (!menu) return;
    const close = () => { setMenu(null); setSubmenu(null); };
    const onKey = (e) => { if (e.key === "Escape") close(); };
    window.addEventListener("click", close);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("click", close);
      window.removeEventListener("keydown", onKey);
    };
  }, [menu]);

  // Keep the menu showing the zona's current state.
  const zonaMenu = menu && zonas.find((z) => z.Id === menu.zona);

  const openMenu = (e, zona) => {
    e.preventDefault();
    e.stopPropagation();
    const x = Math.min(e.clientX, window.innerWidth - 160);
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
        flex: "0 1 auto",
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
            title={`Zona ${zona.Nombre}: ${zona.Dependencias.join(", ")}\n${descripcionControl(zona)}`}
            style={{ flex: "0 0 auto", minWidth: 96, display: "flex", flexDirection: "column", cursor: "context-menu" }}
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
                fontSize: 22,
              }}
            >
              <span
                className={sinComunicacion ? "blink" : undefined}
                style={{ color: sinComunicacion ? "#ff0" : "#fff" }}
              >
                {zona.Nombre}
              </span>
            </div>
            <div style={{ height: 8, background: MODO_COLORS[zona.Numeracion] ?? "#000" }} />
            <div style={{ height: 8, background: MODO_COLORS[zona.Enrutamiento] ?? "#000" }} />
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
        ].filter(Boolean);
        const accion = (accion, destinatario = null) => {
          onAccion(zonaMenu.Id, accion, destinatario);
          cerrar();
        };
        return (
          <div
            style={{ ...menuStyle, top: menu.y, left: menu.x, maxHeight: `calc(100vh - ${menu.y}px - 8px)` }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ padding: "4px 8px", fontWeight: "bold", fontSize: 14 }}>Zona {zonaMenu.Nombre}</div>
            <hr style={{ margin: "4px 0", border: "none", borderTop: "1px solid #444" }} />
            <div style={{ ...menuItemStyle, cursor: "default", color: "#aaa", fontSize: 13 }}>{descripcionControl(zonaMenu)}</div>
            {items.map(([id, texto]) => (
              <div
                key={id}
                style={menuItemStyle}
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
                  ...menuItemStyle,
                  display: "flex",
                  justifyContent: "space-between",
                  gap: 12,
                  background: submenu ? "rgba(255,255,255,0.12)" : "transparent",
                }}
                onMouseEnter={abrirSubmenu}
                onClick={abrirSubmenu}
              >
                <span>{verbo} a</span>
                <span>▸</span>
              </div>
            )}
            {submenu && nombres.length > 0 && (
              <div
                style={{
                  ...menuStyle,
                  top: submenu.top,
                  left: submenu.left,
                  right: submenu.right,
                  maxWidth: SUBMENU_WIDTH,
                  maxHeight: `calc(100vh - ${submenu.top}px - 8px)`,
                }}
              >
                {nombres.map((nombre) => (
                  <div
                    key={nombre}
                    style={{ ...menuItemStyle, overflow: "hidden", textOverflow: "ellipsis" }}
                    title={nombre}
                    onMouseEnter={resaltar}
                    onMouseLeave={quitarResalte}
                    onClick={() => accion("ceder", nombre)}
                  >
                    {nombre}
                  </div>
                ))}
              </div>
            )}
          </div>
        );
      })()}
    </div>
  );
}

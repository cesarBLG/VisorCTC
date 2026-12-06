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

// zonas: as sent by the server ({ Id, Nombre, Dependencias, Estado, Tomar, Ceder, Numeracion, Enrutamiento }).
// depComunicacion: dependencia -> true while its data is valid (DEP_DAT = 1).
export default function IndicadoresZonas({ zonas, depComunicacion, onAccion }) {
  const [menu, setMenu] = useState(null); // { x, y, zona }

  // Any click elsewhere (or Escape) closes the menu.
  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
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
            title={`Zona ${zona.Nombre}: ${zona.Dependencias.join(", ")}`}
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
      {zonaMenu && (
        <div
          style={{
            position: "fixed",
            top: menu.y,
            left: menu.x,
            background: "#222",
            color: "#fff",
            border: "1px solid #555",
            borderRadius: 6,
            zIndex: 1100,
            padding: 4,
            minWidth: 120,
          }}
          onClick={(e) => e.stopPropagation()}
        >
          <div style={{ padding: "4px 8px", fontWeight: "bold", fontSize: 14 }}>Zona {zonaMenu.Nombre}</div>
          <hr style={{ margin: "4px 0", border: "none", borderTop: "1px solid #444" }} />
          {[
            zonaMenu.Tomar && ["tomar", "Tomar zona"],
            zonaMenu.Ceder && ["ceder", "Ceder zona"],
          ].filter(Boolean).map(([accion, texto]) => (
            <div
              key={accion}
              style={menuItemStyle}
              onMouseEnter={(e) => { e.currentTarget.style.background = "rgba(255,255,255,0.12)"; }}
              onMouseLeave={(e) => { e.currentTarget.style.background = "transparent"; }}
              onClick={() => {
                onAccion(zonaMenu.Id, accion);
                setMenu(null);
              }}
            >
              {texto}
            </div>
          ))}
          {!zonaMenu.Tomar && !zonaMenu.Ceder && (
            <div style={{ ...menuItemStyle, cursor: "default", color: "#888" }}>Controlada por otro puesto</div>
          )}
        </div>
      )}
    </div>
  );
}

import { useEffect, useRef, useState } from "react";
import { useCompacto, useTactil } from "./dispositivo";

// Botón de usuario (barra superior): muestra el usuario y su rol, y abre un
// menú para cambiar de usuario, cambiar la contraseña, cerrar la sesión y,
// para los supervisores, gestionar los operadores.

const botonStyle = {
  background: "#555",
  color: "#fff",
  border: "none",
  borderRadius: 4,
  padding: "2px 9px",
  cursor: "pointer",
  fontSize: 14,
  lineHeight: 1.3,
  whiteSpace: "nowrap",
};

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

const accionStyle = (color) => ({
  flex: 1,
  background: color,
  color: "#fff",
  border: "none",
  borderRadius: 4,
  padding: "5px 8px",
  cursor: "pointer",
  whiteSpace: "nowrap",
});

const itemStyle = {
  padding: "5px 8px",
  borderRadius: 3,
  cursor: "pointer",
  whiteSpace: "nowrap",
};

const resaltar = (e) => { e.currentTarget.style.background = "rgba(255,255,255,0.12)"; };
const quitarResalte = (e) => { e.currentTarget.style.background = "transparent"; };

// JSON request to the users API. Returns the answer, or throws an Error with
// the server's message.
async function peticion(url, metodo = "GET", cuerpo) {
  let res;
  try {
    res = await fetch(url, {
      method: metodo,
      headers: cuerpo ? { "Content-Type": "application/json" } : undefined,
      body: cuerpo ? JSON.stringify(cuerpo) : undefined,
    });
  } catch {
    throw new Error("Sin conexión con el servidor");
  }
  const datos = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(datos.error || `Error ${res.status}`);
  return datos;
}

const Titulo = ({ children }) => <div style={{ fontWeight: 600, marginBottom: 8 }}>{children}</div>;
const MensajeError = ({ texto }) => (texto ? <div style={{ color: "#f66", marginBottom: 6 }}>{texto}</div> : null);
const Aviso = ({ texto }) => (texto ? <div style={{ color: "#6c6", marginBottom: 6 }}>{texto}</div> : null);

function FormLogin({ onLogin, onHecho, onVolver }) {
  const [nombre, setNombre] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState(null);
  const [enviando, setEnviando] = useState(false);
  const entrar = async (e) => {
    e.preventDefault();
    setEnviando(true);
    const err = await onLogin(nombre.trim(), password);
    setEnviando(false);
    setPassword("");
    setError(err);
    if (!err) onHecho();
  };
  return (
    <form onSubmit={entrar}>
      <Titulo>Cambiar de usuario</Titulo>
      <input placeholder="Usuario" autoComplete="username" value={nombre} onChange={(e) => setNombre(e.target.value)} autoFocus style={inputStyle} />
      <input type="password" placeholder="Contraseña" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} style={inputStyle} />
      <MensajeError texto={error} />
      <div style={{ display: "flex", gap: 6 }}>
        <button type="submit" disabled={enviando || !nombre.trim()} style={accionStyle("#0a84ff")}>Entrar</button>
        <button type="button" onClick={onVolver} style={accionStyle("#666")}>Volver</button>
      </div>
    </form>
  );
}

function FormPassword({ apiBase, onVolver }) {
  const [actual, setActual] = useState("");
  const [nueva, setNueva] = useState("");
  const [repetida, setRepetida] = useState("");
  const [error, setError] = useState(null);
  const [hecho, setHecho] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const cambiar = async (e) => {
    e.preventDefault();
    setHecho(false);
    if (nueva !== repetida) return setError("Las contraseñas nuevas no coinciden");
    setEnviando(true);
    try {
      await peticion(`${apiBase}/password`, "POST", { actual, nueva });
      setError(null);
      setHecho(true);
      setActual("");
      setNueva("");
      setRepetida("");
    } catch (err) {
      setError(err.message);
    }
    setEnviando(false);
  };
  return (
    <form onSubmit={cambiar}>
      <Titulo>Cambiar contraseña</Titulo>
      <input type="password" placeholder="Contraseña actual" autoComplete="current-password" value={actual} onChange={(e) => setActual(e.target.value)} autoFocus style={inputStyle} />
      <input type="password" placeholder="Contraseña nueva" autoComplete="new-password" value={nueva} onChange={(e) => setNueva(e.target.value)} style={inputStyle} />
      <input type="password" placeholder="Repita la contraseña nueva" autoComplete="new-password" value={repetida} onChange={(e) => setRepetida(e.target.value)} style={inputStyle} />
      <MensajeError texto={error} />
      <Aviso texto={hecho && "Contraseña cambiada"} />
      <div style={{ display: "flex", gap: 6 }}>
        <button type="submit" disabled={enviando || !actual || !nueva} style={accionStyle("#0a84ff")}>Cambiar</button>
        <button type="button" onClick={onVolver} style={accionStyle("#666")}>Volver</button>
      </div>
    </form>
  );
}

function GestionOperadores({ apiBase, onVolver }) {
  const [operadores, setOperadores] = useState(null);
  const [nombre, setNombre] = useState("");
  const [password, setPassword] = useState("");
  const [repetida, setRepetida] = useState("");
  const [error, setError] = useState(null);
  const [aviso, setAviso] = useState(null);
  const [enviando, setEnviando] = useState(false);

  const cargar = async () => {
    try {
      setOperadores(await peticion(`${apiBase}/operadores`));
    } catch (err) {
      setError(err.message);
    }
  };
  useEffect(() => { cargar(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const crear = async (e) => {
    e.preventDefault();
    setAviso(null);
    if (password !== repetida) return setError("Las contraseñas no coinciden");
    setEnviando(true);
    try {
      await peticion(`${apiBase}/operadores`, "POST", { usuario: nombre.trim(), password });
      setError(null);
      setAviso(`Operador ${nombre.trim()} creado`);
      setNombre("");
      setPassword("");
      setRepetida("");
      await cargar();
    } catch (err) {
      setError(err.message);
    }
    setEnviando(false);
  };

  const borrar = async (op) => {
    if (!window.confirm(`¿Eliminar el operador ${op}?`)) return;
    setAviso(null);
    try {
      await peticion(`${apiBase}/operadores/${encodeURIComponent(op)}`, "DELETE");
      setError(null);
      setAviso(`Operador ${op} eliminado`);
      await cargar();
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <div>
      <Titulo>Operadores</Titulo>
      <div style={{ maxHeight: 180, overflowY: "auto", marginBottom: 8 }}>
        {operadores === null && !error && <div style={{ color: "#aaa" }}>Cargando…</div>}
        {operadores?.length === 0 && <div style={{ color: "#aaa" }}>No hay operadores</div>}
        {operadores?.map((op) => (
          <div key={op} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, padding: "2px 0" }}>
            <span style={{ overflow: "hidden", textOverflow: "ellipsis" }} title={op}>{op}</span>
            <button onClick={() => borrar(op)} style={{ ...botonStyle, background: "#a33", fontSize: 12 }}>Eliminar</button>
          </div>
        ))}
      </div>
      <form onSubmit={crear}>
        <div style={{ fontWeight: 600, margin: "4px 0 6px" }}>Nuevo operador</div>
        <input placeholder="Usuario" autoComplete="off" value={nombre} onChange={(e) => setNombre(e.target.value)} style={inputStyle} />
        <input type="password" placeholder="Contraseña" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} style={inputStyle} />
        <input type="password" placeholder="Repita la contraseña" autoComplete="new-password" value={repetida} onChange={(e) => setRepetida(e.target.value)} style={inputStyle} />
        <MensajeError texto={error} />
        <Aviso texto={aviso} />
        <div style={{ display: "flex", gap: 6 }}>
          <button type="submit" disabled={enviando || !nombre.trim() || !password} style={accionStyle("#0a84ff")}>Crear</button>
          <button type="button" onClick={onVolver} style={accionStyle("#666")}>Volver</button>
        </div>
      </form>
    </div>
  );
}

// usuario: { Nombre, Rol, Invitado } or null while disconnected.
// onLogin(nombre, password) -> error text or null; onLogout().
// apiBase: base URL of the server API.
export default function MenuUsuario({ usuario, onLogin, onLogout, apiBase }) {
  // null (closed) | "menu" | "login" | "password" | "operadores"
  const [vista, setVista] = useState(null);
  const compacto = useCompacto();
  const tactil = useTactil();
  const ref = useRef(null);
  useEffect(() => {
    if (!vista) return;
    const handler = (e) => {
      if (ref.current && !ref.current.contains(e.target)) setVista(null);
    };
    const onKey = (e) => { if (e.key === "Escape") setVista(null); };
    document.addEventListener("pointerdown", handler);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", handler);
      window.removeEventListener("keydown", onKey);
    };
  }, [vista]);

  const registrado = usuario && !usuario.Invitado;
  const volver = () => setVista("menu");
  const opciones = [
    ["login", "Cambiar de usuario"],
    registrado && ["password", "Cambiar contraseña"],
    usuario?.Rol === "Supervisor" && registrado && ["operadores", "Gestionar operadores"],
    registrado && ["logout", "Cerrar sesión"],
  ].filter(Boolean);

  return (
    // Compact: the button shrinks, and the menu hangs from the whole top bar.
    <div ref={ref} style={compacto ? { flex: "0 1 auto", minWidth: 48 } : { position: "relative" }}>
      <button
        onClick={() => setVista((v) => (v ? null : "menu"))}
        title="Usuario"
        style={compacto
          ? { ...botonStyle, display: "block", maxWidth: "100%", overflow: "hidden", textOverflow: "ellipsis", padding: "8px 10px" }
          : botonStyle}
      >
        {usuario ? `${usuario.Nombre} · ${usuario.Rol}` : "Sin conexión"}
      </button>
      {vista && (
        <div
          style={{
            position: "absolute",
            left: compacto ? 8 : 0,
            top: "calc(100% + 4px)",
            zIndex: 200,
            background: "#222",
            border: "1px solid #555",
            borderRadius: 6,
            padding: vista === "menu" ? 4 : 10,
            width: vista === "menu" ? undefined : 220,
            minWidth: 160,
            fontSize: tactil ? 16 : 13,
            ...(compacto && { maxHeight: "calc(100dvh - 120px)", overflowY: "auto" }),
          }}
        >
          {vista === "menu" && opciones.map(([id, texto]) => (
            <div
              key={id}
              style={tactil ? { ...itemStyle, padding: "10px 12px" } : itemStyle}
              onMouseEnter={resaltar}
              onMouseLeave={quitarResalte}
              onClick={() => {
                if (id === "logout") {
                  setVista(null);
                  onLogout();
                } else {
                  setVista(id);
                }
              }}
            >
              {texto}
            </div>
          ))}
          {vista === "login" && <FormLogin onLogin={onLogin} onHecho={() => setVista(null)} onVolver={volver} />}
          {vista === "password" && <FormPassword apiBase={apiBase} onVolver={volver} />}
          {vista === "operadores" && <GestionOperadores apiBase={apiBase} onVolver={volver} />}
        </div>
      )}
    </div>
  );
}

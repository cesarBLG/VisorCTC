import { useEffect, useState } from "react";
import App from "./App.jsx";
import { useCompacto } from "./dispositivo";

// The client is served at the root and shows one banda de regulación, picked
// with the selector of the top bar. The banda is kept in the URL (?banda=...,
// so a bookmark or a reload opens the same one) and, for the next visit
// without it, in localStorage.

const BANDA_KEY = "visorctc.banda";

const bandaUrl = () => new URLSearchParams(window.location.search).get("banda");
const bandaGuardada = () => {
  try {
    return localStorage.getItem(BANDA_KEY);
  } catch {
    return null;
  }
};

// Browser tab: "CTC - <Nombre of the banda>".
const tituloBanda = (nombre) => { document.title = nombre ? `CTC - ${nombre}` : "CTC"; };

// Loads the bandas from the server and shows the selected one. App is keyed by
// the banda, so changing it starts a fresh panel (layout, data, WebSocket).
export default function Raiz() {
  // [{ Id, Nombre }], or null until the server answers.
  const [bandas, setBandas] = useState(null);
  const [banda, setBanda] = useState(null);

  useEffect(() => {
    let cancelado = false;
    let reintento = null;
    const cargar = () => {
      fetch("/api/bandas")
        .then((res) => {
          if (!res.ok) throw new Error(`Error ${res.status}`);
          return res.json();
        })
        .then((lista) => {
          if (cancelado) return;
          setBandas(lista);
          const ids = lista.map((b) => b.Id);
          const elegida = [bandaUrl(), bandaGuardada()].find((id) => id && ids.includes(id)) ?? ids[0] ?? null;
          setBanda(elegida);
        })
        .catch((err) => {
          console.error("Error fetching bandas:", err);
          if (!cancelado) reintento = setTimeout(cargar, 2000);
        });
    };
    cargar();
    return () => {
      cancelado = true;
      clearTimeout(reintento);
    };
  }, []);

  // Keep the URL, the tab title and localStorage in step with the banda.
  useEffect(() => {
    if (!banda) return;
    tituloBanda(bandas?.find((b) => b.Id === banda)?.Nombre ?? banda);
    const url = new URL(window.location.href);
    if (url.searchParams.get("banda") !== banda) {
      url.searchParams.set("banda", banda);
      window.history.replaceState(null, "", url);
    }
    try {
      localStorage.setItem(BANDA_KEY, banda);
    } catch {
      // Storage unavailable: the URL still keeps it.
    }
  }, [banda, bandas]);

  if (!bandas) {
    return <div style={{ color: "#aaa", padding: 16 }}>Conectando con el servidor…</div>;
  }
  if (!banda) {
    return <div style={{ color: "#aaa", padding: 16 }}>No hay bandas de regulación configuradas.</div>;
  }
  return <App key={banda} banda={banda} bandas={bandas} onBanda={setBanda} />;
}

const selectStyle = {
  background: "#555",
  color: "#fff",
  border: "none",
  borderRadius: 4,
  padding: "2px 6px",
  cursor: "pointer",
  fontSize: 14,
  lineHeight: 1.3,
};

// Selector of the banda shown (top bar, right of the user button). Hidden
// when there is a single banda.
export function SelectorBanda({ bandas, banda, onBanda }) {
  const compacto = useCompacto();
  if (!bandas || bandas.length < 2) return null;
  return (
    <select
      value={banda}
      onChange={(e) => onBanda(e.target.value)}
      title="Banda de regulación"
      style={compacto ? { ...selectStyle, flex: "0 1 auto", minWidth: 48, padding: "8px 6px" } : selectStyle}
    >
      {bandas.map((b) => (
        <option key={b.Id} value={b.Id}>{b.Nombre}</option>
      ))}
    </select>
  );
}

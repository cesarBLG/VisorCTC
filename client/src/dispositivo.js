import { useCallback, useSyncExternalStore } from "react";

// Kind of screen the client runs on.

// Phones (either orientation), small tablets and very small windows: compact bars.
const COMPACTO = "(max-width: 900px), (max-height: 500px)";
// Phone held sideways: height is scarce, so every bar takes a single row.
const APAISADO = "(max-height: 500px)";
// The main pointer is a finger: bigger menus.
const TACTIL = "(pointer: coarse)";

const cumple = (query) => window.matchMedia(query).matches;

// Follows a media query (e.g. when the phone is rotated).
function useMedia(query) {
  const suscribir = useCallback((aviso) => {
    const media = window.matchMedia(query);
    media.addEventListener("change", aviso);
    return () => media.removeEventListener("change", aviso);
  }, [query]);
  return useSyncExternalStore(suscribir, () => cumple(query));
}

export const useCompacto = () => useMedia(COMPACTO);
export const useApaisado = () => useMedia(APAISADO);
export const useTactil = () => useMedia(TACTIL);

// On a phone the layout starts fitted to the height of the panel: fitted to
// the width, as on a desktop, it would be too small to read or touch.
export const ajustarAlto = () => cumple(TACTIL) && cumple(COMPACTO);

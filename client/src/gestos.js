// Touch gestures over the layout: a long press acts as a right click and two
// fingers zoom. Dragging with one finger is the browser's own scrolling (see
// .plano in index.css). The mouse is not affected.

const PULSACION_LARGA = 500; // ms
const TOLERANCIA = 10; // px a finger may move during a long press

const distancia = (a, b) => Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
const centro = (a, b) => ({ x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2 });

// el: scrolling container of the layout.
// esPlano(target): whether a touch there is on the layout (not on a dialog or menu).
// onPellizco(centro): two fingers down; returns the function called while they
// move with (escala, centro), escala being relative to the start.
// Returns a function that removes the gestures.
export function instalarGestos(el, { esPlano, onPellizco }) {
  let dedos = 0;
  let temporizador = null;
  let inicio = null; // { x, y, target } of the finger that may become a long press
  let disparada = false; // this touch has already been a long press
  let pellizco = null; // { distancia, mover }
  let pendiente = null; // last pinch position, applied once per frame
  let frame = 0;

  const cancelarPulsacion = () => {
    clearTimeout(temporizador);
    temporizador = null;
    inicio = null;
  };

  // iPhones have no "contextmenu" event, so the long press sends one to the
  // element under the finger, whose usual right-click handler then runs.
  const pulsacionLarga = (target, x, y) => {
    cancelarPulsacion();
    if (disparada) return;
    disparada = true;
    target.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: x, clientY: y }));
  };

  const aplicarPellizco = () => {
    frame = 0;
    if (pellizco && pendiente) pellizco.mover(pendiente.escala, pendiente.centro);
    pendiente = null;
  };

  const onTouchStart = (e) => {
    dedos = e.touches.length;
    cancelarPulsacion();
    if (dedos === 1) {
      disparada = false;
      if (!esPlano(e.target)) return;
      const { clientX: x, clientY: y } = e.touches[0];
      inicio = { x, y };
      temporizador = setTimeout(() => pulsacionLarga(e.target, x, y), PULSACION_LARGA);
    } else if (dedos === 2 && !disparada && [...e.touches].every((t) => esPlano(t.target))) {
      if (e.cancelable) e.preventDefault();
      const [a, b] = e.touches;
      pellizco = { distancia: Math.max(1, distancia(a, b)), mover: onPellizco(centro(a, b)) };
    }
  };

  const onTouchMove = (e) => {
    if (pellizco && e.touches.length >= 2) {
      if (e.cancelable) e.preventDefault();
      const [a, b] = e.touches;
      pendiente = { escala: distancia(a, b) / pellizco.distancia, centro: centro(a, b) };
      if (!frame) frame = requestAnimationFrame(aplicarPellizco);
      return;
    }
    if (disparada) {
      // The menu is open: do not drag the layout away from under it.
      if (e.cancelable) e.preventDefault();
      return;
    }
    const t = e.touches[0];
    if (inicio && Math.hypot(t.clientX - inicio.x, t.clientY - inicio.y) > TOLERANCIA) cancelarPulsacion();
  };

  const onTouchEnd = (e) => {
    dedos = e.touches.length;
    cancelarPulsacion();
    if (dedos < 2 && pellizco) {
      cancelAnimationFrame(frame);
      aplicarPellizco();
      pellizco = null;
    }
  };

  // Android and Windows do send their own "contextmenu" on a long press: it is
  // replaced by ours, so that it opens only once and never reaches the panel,
  // where a right click sends the command.
  const onContextMenuCapture = (e) => {
    const tactil = e.pointerType ? e.pointerType !== "mouse" : dedos > 0;
    if (!e.isTrusted || !tactil || !esPlano(e.target)) return;
    e.preventDefault();
    e.stopPropagation();
    if (!pellizco) pulsacionLarga(e.target, e.clientX, e.clientY);
  };
  // Ours stops here too when no element has handled it (empty space).
  const onContextMenu = (e) => {
    if (!e.isTrusted) e.stopPropagation();
  };

  // Lifting the finger after a long press must not click on what is under it
  // (an element, or the menu just opened).
  const onClickCapture = (e) => {
    if (!disparada) return;
    disparada = false;
    e.preventDefault();
    e.stopPropagation();
  };
  // Any new press, inside the panel or not, is a different one.
  const onPointerDown = () => { disparada = false; };

  const activo = { passive: false };
  el.addEventListener("touchstart", onTouchStart, activo);
  el.addEventListener("touchmove", onTouchMove, activo);
  el.addEventListener("touchend", onTouchEnd);
  el.addEventListener("touchcancel", onTouchEnd);
  el.addEventListener("contextmenu", onContextMenuCapture, true);
  el.addEventListener("contextmenu", onContextMenu);
  window.addEventListener("click", onClickCapture, true);
  window.addEventListener("pointerdown", onPointerDown, true);
  return () => {
    cancelarPulsacion();
    cancelAnimationFrame(frame);
    el.removeEventListener("touchstart", onTouchStart, activo);
    el.removeEventListener("touchmove", onTouchMove, activo);
    el.removeEventListener("touchend", onTouchEnd);
    el.removeEventListener("touchcancel", onTouchEnd);
    el.removeEventListener("contextmenu", onContextMenuCapture, true);
    el.removeEventListener("contextmenu", onContextMenu);
    window.removeEventListener("click", onClickCapture, true);
    window.removeEventListener("pointerdown", onPointerDown, true);
  };
}

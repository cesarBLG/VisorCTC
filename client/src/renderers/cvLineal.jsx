import { q, qs, qa } from './q';
export const renderCvLineal = (el, state, numerador, isBlinking) => {
  const est = state[`${el.Estación}:${el.Id},4`] ?? {};
  let color = '#f00';

  switch (est.CV_EST ?? 3) {
    case 0: color = '#ff0'; break;
    case 1: color = '#0f0'; break;
    case 2: color = '#00f'; break;
  }

  const comp = el.Componente;
  q(comp, 'track').style.fill = isBlinking || (est.CV_DAT ?? 0) == 1 ? color : 'transparent';
  q(comp, 'track').style.stroke = isBlinking || (est.CV_DAT ?? 0) == 1 ? color : 'transparent';
  q(comp, 'track').style.strokeWidth = 0.2;
  q(comp, 'bar_up').style.visibility = ((est.CV_CEJES_PREN ?? 0) == 1 && isBlinking) ? 'visible' : 'hidden';
  q(comp, 'bar_down').style.visibility = ((est.CV_CEJES_PREN ?? 0) == 1 && isBlinking) ? 'visible' : 'hidden';
  q(comp, 'me_up').style.visibility = (est.CV_ME ?? 0) == 1 ? 'visible' : 'hidden';
  q(comp, 'me_down').style.visibility = (est.CV_ME ?? 0) == 1 ? 'visible' : 'hidden';
  const nom = q(comp, 'nombre');
  if (nom) {
    qs(nom, 'tspan').style.fill = '#ff0';
    q(comp, 'fondo_nombre').style.fill = '#000';
  }
  const bvs = qa(comp, '[inkscape\\:label="bv"]');
  bvs.forEach(bv => {
    bv.style.visibility = (est.CV_BV ?? 0) == 1 ? 'visible' : 'hidden';
  });
  const av = q(comp, 'averia')
  if (av) av.style.visibility = ((est.CV_CEJES_AV ?? 0) == 1 && isBlinking) ? 'visible' : 'hidden';

  // Use the layout's own numerador group if it has one; otherwise create it.
  // The result is kept on the element (not in the lookup cache, which would
  // remember a miss) so the lookup/creation happens only once.
  if (!el.gNumerador) {
    const existing = comp.querySelector('[inkscape\\:label="numerador"]');
    if (existing) {
      el.gNumerador = existing;
      el.numText = existing.querySelector("text");
      el.numRect = existing.querySelector("rect");
    }
  }
  let gNumerador = el.gNumerador;
  if (!gNumerador) {
    // getBBox forces a layout: only needed once, when creating the group.
    const bbox = comp.getBBox();
    const centerX = bbox.x + bbox.width / 2;
    const centerY = bbox.y + bbox.height / 2;

    gNumerador = document.createElementNS('http://www.w3.org/2000/svg', "g");
    gNumerador.setAttribute("inkscape:label", "numerador");

    const rect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    rect.setAttribute('x', centerX-30);
    rect.setAttribute('y', centerY-10);
    rect.setAttribute('width', '60');
    rect.setAttribute('height', '20');
    rect.setAttribute('fill', 'black');
    gNumerador.appendChild(rect);

    const text = document.createElementNS("http://www.w3.org/2000/svg", "text");
    text.setAttribute("x", centerX);
    text.setAttribute("y", centerY);
    text.setAttribute("text-anchor", "middle");
    text.setAttribute("dominant-baseline", "middle");
    text.setAttribute("font-size", "20");
    text.style.pointerEvents = "none";
    gNumerador.appendChild(text);


    comp.appendChild(gNumerador);
    el.gNumerador = gNumerador;
    el.numText = text;
    el.numRect = rect;
  }
  const text = el.numText;
  const rect = el.numRect;
  text.setAttribute("fill", color);
  const trenes = numerador[`${el.Estación}:${el.Id}`];
  if (trenes && trenes.length > 0) {
    text.textContent = trenes[0].Id;
    if (trenes.length > 1) text.textContent = text.textContent + "+" + trenes[1].Id;
    rect.style.visibility = 'visible';
    rect.style.fill = "#000";
  } else {
    text.textContent = "";
    rect.style.visibility = 'hidden';
  }
};

export const renderIGA = (el, state, isBlinking) => {
  const iga = state[`${el.Estación}:${el.Id},24`] ?? {};
  const comp = el.Componente;
  const setInd = (name, color, state, display=undefined) => 
  {
    const text = comp.querySelector(`[inkscape\\:label="${name}"]`);
    if (!text) return;
    text.style.visibility = state === 2 || (state === 1 && isBlinking) ? 'visible' : 'hidden';
    const tspan = text.querySelector('tspan');
    if (!tspan) return;
    if (display)
      tspan.textContent = display;
    tspan.style.fill = color;
  };
  setInd("rm", "#f00", iga.IGA_RM ? 2 : 0);
  setInd("ov", "#f00", iga.IGA_OV);
  setInd("ba", "#ff0", iga.IGA_BA ? 2 : 0);
  setInd("ma", iga.IGA_MA > 1 ? "#f00" : "#ff0", (iga.IGA_MA === 1 || iga.IGA_MA === 2) ? 1 : (iga.IGA_MA === 3 ? 2 : 0));
  setInd("ag", "#f00", iga.IGA_AG);
  if (iga.IGA_SE_R > 0) {
    setInd("se", "#f00", iga.IGA_SE_R);
  } else {
    setInd("se", "#ff0", iga.IGA_SE_A);
  }
  setInd("lum", "#0f0", iga.IGA_LUM > 0 ? 2 : 0, iga.IGA_LUM === 2 ? "LN" : "LD");
  setInd("re", "#f00", iga.IGA_RE);
  setInd("en", iga.IGA_EN === 2 ? "#f00" : "#ff0", iga.IGA_EN > 0 ? 1 : 2);
  setInd("pn", iga.IGA_PN < 3 ? "#f00" : "#ff0", (iga.IGA_PN === 1 || iga.IGA_PN === 3) ? 1 : (iga.IGA_PN > 0 ? 2 : 0));
  if (iga.IGA_DE_AL > 0) {
    setInd("de", "#f00", iga.IGA_DE_AL);
  } else {
    setInd("de", "#ff0", iga.IGA_DE_FS);
  }
  setInd("em", "#f00", iga.IGA_EM);
  setInd("cb", "#f00", iga.IGA_CB);
  setInd("nb", "#f00", iga.IGA_NB);
  setInd("fi", iga.IGA_FI > 2 ? "#0f0" : "#f00", iga.IGA_FI === 1 ? 1 : (iga.IGA_FI > 0 ? 2 : 0));
  setInd("ei", "#0f0", iga.IGA_EI ? 2 : 0);
  setInd("or", iga.IGA_OR < 3 ? "#ff0" : "#f00", (iga.IGA_OR === 1 || iga.IGA_OR === 3) ? 1 : (iga.IGA_OR > 0 ? 2 : 0));
  setInd("el", iga.IGA_EL < 3 ? "#ff0" : "#f00", (iga.IGA_EL === 1 || iga.IGA_EL === 3) ? 1 : (iga.IGA_EL > 0 ? 2 : 0));
  setInd("eag", "#f00", iga.IGA_EAG);
  setInd("cf", iga.IGA_CF > 2 ? "#f00" : (iga.IGA_CF === 2 ? "#0f0" : "#ff0"), iga.IGA_CF === 3 ? 1 : (iga.IGA_CF > 0 ? 2 : 0));
  setInd("ce", "#f00", iga.IGA_CE);
  setInd("si", "#ff0", 0);
};

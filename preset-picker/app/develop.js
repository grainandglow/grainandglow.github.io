/* Develop tab: the Lightroom-style raw editor. Sliders use Lightroom's own setting names, so edits
   go into the .xmp sidecar for Lightroom too. Python (develop.py) does the rendering; this file
   builds the panels, keeps the edits and asks for a new render whenever something changes.
   Uses app.js globals (state, api, $, $$, el, show, cardOf, refresh) and Library. */
"use strict";

const Develop = (() => {
  const BANDS = ["Red", "Orange", "Yellow", "Green", "Aqua", "Blue", "Purple", "Magenta"];
  const BAND_COLORS = ["#d9534f", "#e8913a", "#e6c93c", "#5cae4a", "#4bb6c4", "#4a78d0", "#8a5cc8", "#cf4fa8"];
  // [key, label, min, max, step, default]
  const BASIC = [
    ["Exposure2012", "Exposure", -5, 5, 0.05, 0], ["Contrast2012", "Contrast", -100, 100, 1, 0],
    ["Highlights2012", "Highlights", -100, 100, 1, 0], ["Shadows2012", "Shadows", -100, 100, 1, 0],
    ["Whites2012", "Whites", -100, 100, 1, 0], ["Blacks2012", "Blacks", -100, 100, 1, 0],
    ["Texture", "Texture", -100, 100, 1, 0], ["Clarity2012", "Clarity", -100, 100, 1, 0],
    ["Dehaze", "Dehaze", -100, 100, 1, 0], ["Vibrance", "Vibrance", -100, 100, 1, 0],
    ["Saturation", "Saturation", -100, 100, 1, 0],
  ];
  const GRADING = [
    ["ColorGradeShadowHue", "Shadows hue", 0, 359, 1, 0], ["ColorGradeShadowSat", "Shadows amount", 0, 100, 1, 0],
    ["ColorGradeMidtoneHue", "Midtones hue", 0, 359, 1, 0], ["ColorGradeMidtoneSat", "Midtones amount", 0, 100, 1, 0],
    ["ColorGradeHighlightHue", "Highlights hue", 0, 359, 1, 0], ["ColorGradeHighlightSat", "Highlights amount", 0, 100, 1, 0],
    ["ColorGradeBlending", "Blending", 0, 100, 1, 50],
  ];
  const EFFECTS = [
    ["PostCropVignetteAmount", "Vignette", -100, 100, 1, 0], ["PostCropVignetteMidpoint", "Vignette midpoint", 0, 100, 1, 50],
    ["GrainAmount", "Grain", 0, 100, 1, 0], ["GrainSize", "Grain size", 0, 100, 1, 25],
  ];
  const CROP_KEYS = ["CropLeft", "CropTop", "CropRight", "CropBottom", "CropAngle"];
  const ASPECTS = [["Free", 0], ["Original", -1], ["1:1", 1], ["4:5", 4 / 5], ["3:2", 3 / 2], ["16:9", 16 / 9]];

  const D = {
    i: -1, raw: true, asShot: 5500, over: {}, preset: {}, presetName: "",
    busy: false, dirty: false, view: "after", cropping: false, aspect: 0,
    hsl: "Hue", clipboard: null, saveTimer: 0, last: null, before: null, imgW: 3, imgH: 2,
  };
  const available = () => !!(window.pywebview && api && api.develop_open);
  const num = (v, d = 0) => (v === undefined || v === null || v === "" || isNaN(Number(v)) ? d : Number(v));

  // The value a slider shows: your edit, else the preset's value, else the default.
  function value(key, def = 0) {
    if (key in D.over) return num(D.over[key], def);
    if (key in D.preset) return num(D.preset[key], def);
    return def;
  }
  const wbKeys = () => (D.raw ? ["Temperature", "Tint"] : ["IncrementalTemperature", "IncrementalTint"]);
  const wbDefs = () => (D.raw
    ? [["Temperature", "Temperature", 2000, 12000, 50, D.asShot], ["Tint", "Tint", -150, 150, 1, 0]]
    : [["IncrementalTemperature", "Temperature", -100, 100, 1, 0], ["IncrementalTint", "Tint", -100, 100, 1, 0]]);

  /* ----------------------------------------------------------- sliders */

  const sliders = {};    // key -> {input, out, def}

  function fmt(key, v) {
    if (key === "Exposure2012") return (v > 0 ? "+" : "") + v.toFixed(2);
    if (key === "Temperature") return `${Math.round(v)} K`;
    if (key === "CropAngle") return `${v.toFixed(1)}°`;
    const min = (BASIC.concat(EFFECTS).find(s => s[0] === key) || [])[2];
    return (min < 0 && v > 0 ? "+" : "") + Math.round(v);
  }

  function slider([key, label, min, max, step, def], color) {
    const row = el("label", "slider");
    const name = el("span", "s-name", label);
    if (color) name.style.setProperty("--dot", color);
    const out = el("output", "s-val");
    const input = Object.assign(el("input"), { type: "range", min, max, step });
    input.oninput = () => { set(key, Number(input.value)); out.textContent = fmt(key, Number(input.value)); };
    row.ondblclick = () => { set(key, def, true); sync(); };            // double-click: reset this slider
    row.title = "Double-click to reset";
    row.append(name, out, input);
    sliders[key] = { input, out, def };
    return row;
  }

  function sync() {
    for (const [key, s] of Object.entries(sliders)) {
      const v = value(key, key === "Temperature" ? D.asShot : s.def);
      s.input.value = v;
      s.out.textContent = fmt(key, v);
    }
    drawCurve();
  }

  function set(key, v, remove = false) {
    const presetDefault = key in D.preset ? num(D.preset[key]) : undefined;
    if (remove && presetDefault === undefined) delete D.over[key];
    else D.over[key] = v;
    changed();
  }

  function buildPanels() {
    $("#wbSliders").replaceChildren(...wbDefs().map(d => slider(d)));
    $("#basicSliders").replaceChildren(...BASIC.map(d => slider(d)));
    $("#gradingSliders").replaceChildren(...GRADING.map(d => slider(d)));
    $("#effectSliders").replaceChildren(...EFFECTS.map(d => slider(d)));
    $("#angleSlider").replaceChildren(slider(["CropAngle", "Straighten", -45, 45, 0.1, 0]));
    buildHsl();
  }

  function buildHsl() {
    for (const k of Object.keys(sliders)) if (/Adjustment/.test(k)) delete sliders[k];
    $("#hslSliders").replaceChildren(...BANDS.map((b, n) =>
      slider([`${D.hsl}Adjustment${b}`, b, -100, 100, 1, 0], BAND_COLORS[n])));
    $$("#hslMode button").forEach(x => x.classList.toggle("on", x.dataset.m === D.hsl));
    sync();
  }

  /* ------------------------------------------------------------ render */

  function changed() {
    D.dirty = true;
    if (!D.busy) pump();
    clearTimeout(D.saveTimer);
    D.saveTimer = setTimeout(save, 600);
  }

  async function pump() {
    D.busy = true;
    $("#devStage").classList.add("loading");
    while (D.dirty) {
      D.dirty = false;
      const i = D.i;
      const r = await api.develop_render(i, D.over, D.cropping ? "safe" : "crop");
      if (i !== D.i) continue;
      D.last = r;
      if (D.view === "after" || D.cropping) showImage(r);
      drawHistogram(r.histogram);
    }
    $("#devStage").classList.remove("loading");
    D.busy = false;
  }

  function showImage(r) {
    D.imgW = r.w; D.imgH = r.h;
    $("#devImg").src = r.image;
    placeCrop();
  }

  async function save() {
    clearTimeout(D.saveTimer);
    if (D.i < 0) return;
    const i = D.i;
    const r = await api.develop_save(i, D.over);
    const p = state.photos[i];
    if (p) { p.edited = r.edited; Library.paintCard(p); refresh(); }
  }

  function drawHistogram(h) {
    const c = $("#histo"), g = c.getContext("2d");
    const W = c.width, H = c.height;
    g.clearRect(0, 0, W, H);
    g.globalCompositeOperation = "lighter";
    for (const [ch, col] of [["r", "rgba(217,83,79,.75)"], ["g", "rgba(92,174,74,.75)"], ["b", "rgba(74,120,208,.75)"]]) {
      const v = h[ch];
      g.beginPath();
      g.moveTo(0, H);
      v.forEach((y, k) => g.lineTo((k / (v.length - 1)) * W, H - y * (H - 4)));
      g.lineTo(W, H);
      g.closePath();
      g.fillStyle = col;
      g.fill();
    }
    g.globalCompositeOperation = "source-over";
  }

  /* -------------------------------------------------------- tone curve */

  const CURVE = "ToneCurvePV2012";
  const curvePts = () => {
    const pts = D.over[CURVE] || D.preset[CURVE] || [[0, 0], [255, 255]];
    return pts.map(p => [Number(p[0]), Number(p[1])]).sort((a, b) => a[0] - b[0]);
  };
  let dragPt = -1;

  function drawCurve() {
    const c = $("#curve"), g = c.getContext("2d"), S = c.width;
    g.clearRect(0, 0, S, S);
    g.strokeStyle = "rgba(127,127,127,.25)";
    g.lineWidth = 1;
    for (let k = 1; k < 4; k++) {
      g.beginPath(); g.moveTo((k * S) / 4, 0); g.lineTo((k * S) / 4, S); g.stroke();
      g.beginPath(); g.moveTo(0, (k * S) / 4); g.lineTo(S, (k * S) / 4); g.stroke();
    }
    g.beginPath(); g.moveTo(0, S); g.lineTo(S, 0); g.strokeStyle = "rgba(127,127,127,.35)"; g.stroke();
    const pts = curvePts();
    g.beginPath();
    pts.forEach(([x, y], k) => (k ? g.lineTo : g.moveTo).call(g, (x / 255) * S, S - (y / 255) * S));
    g.strokeStyle = getComputedStyle(document.body).getPropertyValue("--amber") || "#E0A458";
    g.lineWidth = 2;
    g.stroke();
    for (const [x, y] of pts) {
      g.beginPath(); g.arc((x / 255) * S, S - (y / 255) * S, 4.5, 0, Math.PI * 2);
      g.fillStyle = "#F3EDE2"; g.fill(); g.strokeStyle = "#1E1B18"; g.lineWidth = 1.5; g.stroke();
    }
  }

  function curveXY(e) {
    const c = $("#curve"), r = c.getBoundingClientRect();
    return [Math.max(0, Math.min(255, ((e.clientX - r.left) / r.width) * 255)),
            Math.max(0, Math.min(255, (1 - (e.clientY - r.top) / r.height) * 255))];
  }

  function bindCurve() {
    const c = $("#curve");
    c.addEventListener("pointerdown", e => {
      const [x, y] = curveXY(e);
      const pts = curvePts();
      dragPt = pts.findIndex(([px, py]) => Math.hypot(px - x, py - y) < 12);
      if (dragPt < 0) {                                   // click on the line: add a point
        pts.push([Math.round(x), Math.round(y)]);
        pts.sort((a, b) => a[0] - b[0]);
        dragPt = pts.findIndex(p => p[0] === Math.round(x));
        D.over[CURVE] = pts;
        changed(); drawCurve();
      }
      c.setPointerCapture(e.pointerId);
    });
    c.addEventListener("pointermove", e => {
      if (dragPt < 0) return;
      const pts = curvePts();
      let [x, y] = curveXY(e);
      const lo = dragPt > 0 ? pts[dragPt - 1][0] + 1 : 0, hi = dragPt < pts.length - 1 ? pts[dragPt + 1][0] - 1 : 255;
      if (dragPt === 0) x = 0; else if (dragPt === pts.length - 1) x = 255; else x = Math.max(lo, Math.min(hi, x));
      pts[dragPt] = [Math.round(x), Math.round(y)];
      D.over[CURVE] = pts;
      changed(); drawCurve();
    });
    c.addEventListener("pointerup", () => { dragPt = -1; });
    c.addEventListener("dblclick", e => {                // double-click a middle point to remove it
      const [x, y] = curveXY(e);
      const pts = curvePts();
      const k = pts.findIndex(([px, py]) => Math.hypot(px - x, py - y) < 12);
      if (k > 0 && k < pts.length - 1) { pts.splice(k, 1); D.over[CURVE] = pts; changed(); drawCurve(); }
    });
    $("#curveReset").onclick = () => { D.over[CURVE] = [[0, 0], [255, 255]]; changed(); drawCurve(); };
  }

  /* -------------------------------------------------------------- crop */

  const rect = () => ({
    l: value("CropLeft", 0), t: value("CropTop", 0), r: value("CropRight", 1), b: value("CropBottom", 1),
  });

  function placeCrop() {
    const box = $("#cropBox");
    box.hidden = !D.cropping;
    if (!D.cropping) return;
    const { l, t, r, b } = rect();
    Object.assign(box.style, { left: `${l * 100}%`, top: `${t * 100}%`, width: `${(r - l) * 100}%`, height: `${(b - t) * 100}%` });
  }

  function setRect({ l, t, r, b }) {
    const c = v => Math.max(0, Math.min(1, v));
    l = c(l); t = c(t); r = c(r); b = c(b);
    if (r - l < 0.05 || b - t < 0.05) return;
    Object.assign(D.over, { CropLeft: +l.toFixed(6), CropTop: +t.toFixed(6), CropRight: +r.toFixed(6), CropBottom: +b.toFixed(6) });
    placeCrop();
    clearTimeout(D.saveTimer);
    D.saveTimer = setTimeout(save, 600);
  }

  // Fit a rect of the chosen aspect ratio (in pixels) inside the current crop, centred.
  function applyAspect(a) {
    D.aspect = a;
    $$("#aspects button").forEach(b => b.classList.toggle("on", Number(b.dataset.a) === a));
    if (!a) return;
    const ratio = (a === -1 ? D.imgW / D.imgH : a) * (D.imgH / D.imgW);   // in 0..1 units
    const { l, t, r, b } = rect();
    let w = r - l, h = b - t;
    if (w / h > ratio) w = h * ratio; else h = w / ratio;
    const cx = (l + r) / 2, cy = (t + b) / 2;
    setRect({ l: cx - w / 2, t: cy - h / 2, r: cx + w / 2, b: cy + h / 2 });
  }

  function bindCrop() {
    const box = $("#cropBox"), canvas = $("#devCanvas");
    let drag = null;
    box.addEventListener("pointerdown", e => {
      e.preventDefault();
      const cr = canvas.getBoundingClientRect();
      drag = { h: e.target.dataset.h || "move", x: e.clientX, y: e.clientY, W: cr.width, H: cr.height, r0: rect() };
      box.setPointerCapture(e.pointerId);
    });
    box.addEventListener("pointermove", e => {
      if (!drag) return;
      const dx = (e.clientX - drag.x) / drag.W, dy = (e.clientY - drag.y) / drag.H;
      let { l, t, r, b } = drag.r0;
      if (drag.h === "move") {
        const w = r - l, h = b - t;
        l = Math.max(0, Math.min(1 - w, l + dx)); t = Math.max(0, Math.min(1 - h, t + dy));
        r = l + w; b = t + h;
      } else {
        if (drag.h.includes("l")) l += dx;
        if (drag.h.includes("r")) r += dx;
        if (drag.h.includes("t")) t += dy;
        if (drag.h.includes("b")) b += dy;
        if (D.aspect) {                                  // keep the chosen shape while resizing
          const ratio = (D.aspect === -1 ? D.imgW / D.imgH : D.aspect) * (D.imgH / D.imgW);
          const w = Math.max(0.05, r - l);
          const h = w / ratio;
          if (drag.h.includes("t")) t = b - h; else b = t + h;
        }
      }
      setRect({ l, t, r, b });
    });
    box.addEventListener("pointerup", () => { drag = null; });
    $$("#aspects button").forEach(b => b.onclick = () => applyAspect(Number(b.dataset.a)));
    $("#cropReset").onclick = () => { for (const k of CROP_KEYS) delete D.over[k]; applyAspect(0); sync(); changed(); };
  }

  function toggleCrop(on = !D.cropping) {
    D.cropping = on;
    $("#toolCrop").classList.toggle("on", on);
    $("#toolCrop").textContent = on ? "Done" : "Crop";
    $("#cropPanel").open = on || $("#cropPanel").open;
    placeCrop();
    changed();
  }

  /* --------------------------------------------------------- open / nav */

  async function open(i) {
    if (!available() || i < 0) return;
    if (D.i >= 0 && D.i !== i) await save();
    D.i = i;
    D.before = null;
    show("develop");
    document.body.classList.add("in-develop");
    const p = state.photos[i];
    $("#devName").textContent = p.name;
    $("#devMeta").textContent = `${p.ext} · ${p.time}`;
    $("#devError").hidden = true;
    $("#devStage").classList.add("loading");
    markFilm();
    const r = await api.develop_open(i);
    if (D.i !== i) return;
    $("#devStage").classList.remove("loading");
    if (r.error) { $("#devError").textContent = r.error; $("#devError").hidden = false; $("#devImg").removeAttribute("src"); return; }
    Object.assign(D, { raw: r.raw, asShot: r.as_shot, over: { ...r.develop }, preset: r.preset || {}, presetName: r.preset_name });
    $("#devPreset").textContent = r.preset_name ? `Preset: ${r.preset_name}` : "";
    buildPanels();
    sync();
    setView("after");
    D.last = r;
    showImage(r);
    drawHistogram(r.histogram);
    if (D.cropping) changed();
  }

  async function close() {
    await save();
    if (D.cropping) toggleCrop(false);
    document.body.classList.remove("in-develop");
    show("grid");
    const card = cardOf(D.i);
    if (card && D.last) {
      const img = card.querySelector("img.before");                 // show the edit on the card
      if (state.photos[D.i]?.edited && D.last.image) img.src = D.last.image;
      card.scrollIntoView({ block: "nearest" });
    }
    Library.setActive(D.i);
  }

  function step(d) {
    const list = Library.visible();
    const k = list.indexOf(D.i);
    if (k + d >= 0 && k + d < list.length) open(list[k + d]);
  }

  function buildFilm() {
    const film = $("#filmstrip");
    film.replaceChildren();
    for (const i of Library.visible()) {
      const b = el("button", "film");
      b.dataset.i = i;
      const img = el("img");
      const src = cardOf(i)?.querySelector("img.before")?.src;
      if (src) img.src = src; else api.thumb(i).then(u => { if (u) img.src = u; });
      b.append(img);
      b.onclick = () => open(i);
      film.append(b);
    }
  }

  function markFilm() {
    if (!$("#filmstrip").children.length) buildFilm();
    $$("#filmstrip .film").forEach(b => b.classList.toggle("on", Number(b.dataset.i) === D.i));
    $(`#filmstrip .film[data-i="${D.i}"]`)?.scrollIntoView({ inline: "center", block: "nearest" });
  }

  async function setView(v) {
    D.view = v;
    $$("#devView button").forEach(b => b.classList.toggle("on", b.dataset.v === v));
    if (v === "before") {
      D.before ||= await api.develop_render(D.i, { Orientation: D.over.Orientation || 1 }, "before");
      if (D.view === "before") $("#devImg").src = D.before.image;
    } else if (D.last) {
      $("#devImg").src = D.last.image;
    }
  }

  async function exportJpeg() {
    await save();
    const ids = $$(".card.sel").map(c => Number(c.dataset.i));
    const list = ids.length > 1 ? ids : [D.i];
    const btn = $("#devExport");
    btn.disabled = true;
    const begin = await api.jpeg_export_begin();
    if (begin.error) { btn.disabled = false; Library.toast(begin.error); return; }
    let ok = 0, fail = "";
    for (const [k, i] of list.entries()) {
      btn.textContent = `Exporting ${k + 1}/${list.length}…`;
      const r = await api.jpeg_export_one(i, begin.folder);
      if (r.error) fail = r.error; else ok++;
    }
    btn.disabled = false;
    btn.textContent = "Export JPEG";
    Library.toast(`Saved ${ok} JPEG${ok === 1 ? "" : "s"}` + (fail ? ` · ${fail}` : ""), () => api.reveal(begin.folder), "Show folder");
  }

  function onKey(e) {
    if ($("#develop").hidden) return false;
    if (e.target.tagName === "INPUT" && e.target.type !== "range") return false;
    if (e.key === "Escape" || e.key.toLowerCase() === "g") { if (D.cropping && e.key === "Escape") toggleCrop(false); else close(); }
    else if (e.key === "\\") setView(D.view === "before" ? "after" : "before");
    else if (e.key === "ArrowLeft" && e.target.type !== "range") step(-1);
    else if (e.key === "ArrowRight" && e.target.type !== "range") step(1);
    else if (e.key.toLowerCase() === "r" && !e.metaKey && !e.ctrlKey) toggleCrop();
    else if (Library.available() && !e.metaKey && !e.ctrlKey && /^[0-5pxu]$/i.test(e.key)) {
      const k = e.key.toLowerCase();
      Library.setMarks([D.i], /\d/.test(k) ? { rating: Number(k) } : { flag: k === "p" ? 1 : k === "x" ? -1 : 0 });
    } else return false;
    e.preventDefault();
    return true;
  }

  function bind() {
    if (!available()) { document.documentElement.classList.add("no-develop"); return; }
    $("#devBack").onclick = close;
    $$("#devView button").forEach(b => b.onclick = () => setView(b.dataset.v));
    $("#devReset").onclick = () => {                     // keeps the photo's rotation
      D.over = D.over.Orientation ? { Orientation: D.over.Orientation } : {};
      sync(); changed();
    };
    $("#devCopy").onclick = () => {
      D.clipboard = Object.fromEntries(Object.entries(D.over).filter(([k]) => !k.startsWith("Crop") && k !== "Orientation"));
      $("#devPaste").disabled = false;
      Library.toast("Settings copied (without the crop). Open another photo and click Paste.");
    };
    $("#devPaste").onclick = () => { if (D.clipboard) { Object.assign(D.over, structuredClone(D.clipboard)); sync(); changed(); } };
    $("#devExport").onclick = exportJpeg;
    $("#toolCrop").onclick = () => toggleCrop();
    $$("#hslMode button").forEach(b => b.onclick = () => { D.hsl = b.dataset.m; buildHsl(); });
    $$("#modules button").forEach(b => b.onclick = () => {
      if (b.dataset.m === "develop") {
        const t = $$(".card.sel").map(c => Number(c.dataset.i));
        open(t[0] ?? (state.active >= 0 ? state.active : Library.visible()[0]));
      }
    });
    bindCurve();
    bindCrop();
  }

  function reset() { D.i = -1; $("#filmstrip").replaceChildren(); }

  return { open, close, bind, onKey, available, reset, buildFilm };
})();

/* Library tab: the Bridge-style side of the app. Star ratings, colour labels, pick/reject flags,
   filters and sorting, an info panel with camera details, and copy / move / batch rename.
   Uses app.js globals (state, api, $, $$, el, cardOf, refresh, show). */
"use strict";

const Library = (() => {
  const LABELS = ["Red", "Yellow", "Green", "Blue", "Purple"];
  const F = { rating: 0, labels: new Set(), flag: "all", type: "all", camera: "", sort: "time" };
  let cameras = [];
  const available = () => !!(window.pywebview && api && api.marks_set);
  const byI = i => state.photos[i];

  /* ---------------------------------------------------------- card marks */

  function marksEl(p) {
    const box = el("div", "marks");
    const stars = el("span", "stars");
    for (let n = 1; n <= 5; n++) {
      const s = el("button", "star", "★");
      s.title = `${n} star${n > 1 ? "s" : ""} (${n})`;
      s.onclick = e => { e.stopPropagation(); setMarks([p.i], { rating: byI(p.i).rating === n ? 0 : n }); };
      stars.append(s);
    }
    const label = el("button", "label-dot");
    label.title = "Colour label (6–9)";
    label.onclick = e => { e.stopPropagation(); cycleLabel(p.i); };
    const flag = el("button", "flag");
    flag.onclick = e => { e.stopPropagation(); setMarks([p.i], { flag: byI(p.i).flag === 1 ? -1 : byI(p.i).flag === -1 ? 0 : 1 }); };
    flag.title = "Pick (P) · Reject (X) · Unflag (U)";
    box.append(stars, label, flag, el("span", "edited-tag", "Edited"));
    return box;
  }

  function paintCard(p) {
    const card = cardOf(p.i);
    if (!card) return;
    card.dataset.label = p.label || "";
    card.classList.toggle("picked", p.flag === 1);
    card.classList.toggle("rejected", p.flag === -1);
    card.classList.toggle("edited", !!p.edited);
    card.querySelectorAll(".star").forEach((s, k) => s.classList.toggle("on", k < p.rating));
    const f = card.querySelector(".flag");
    if (f) f.textContent = p.flag === 1 ? "⚑" : p.flag === -1 ? "✕" : "⚐";
  }

  function cycleLabel(i) {
    const k = LABELS.indexOf(byI(i).label);
    setMarks([i], { label: k === LABELS.length - 1 ? "" : LABELS[k + 1] });
  }

  async function setMarks(indices, fields) {
    if (!available() || !indices.length) return;
    const out = await api.marks_set(indices, fields);
    for (const [i, m] of Object.entries(out)) Object.assign(byI(Number(i)), m);
    indices.forEach(i => paintCard(byI(i)));
    refresh();
    if (indices.includes(state.active)) renderInfo();
  }

  // Turn photos a quarter left (-1) or right (+1); kept with the photo, like Bridge.
  async function rotate(indices, turn) {
    if (!available() || !indices.length) return;
    const out = await api.rotate(indices, turn);
    for (const [k, r] of Object.entries(out)) {
      const i = Number(k);
      const { thumb, ...marks } = r;
      Object.assign(byI(i), marks);
      const img = cardOf(i)?.querySelector("img.before");
      if (img && thumb) img.src = thumb;
      for (const key of Object.keys(lookCache)) if (key.startsWith(i + "|")) delete lookCache[key];
      if (state.choices[i]) showOnCard(i, state.choices[i]);
      paintCard(byI(i));
    }
    refresh();
  }

  /* -------------------------------------------------------- filter & sort */

  function passes(p) {
    if (!available()) return true;
    if (F.rating === -1 ? p.rating > 0 : p.rating < F.rating) return false;
    if (F.labels.size && !F.labels.has(p.label || "none")) return false;
    if (F.flag === "picked" && p.flag !== 1) return false;
    if (F.flag === "unflagged" && p.flag !== 0) return false;
    if (F.flag === "rejected" && p.flag !== -1) return false;
    if (F.flag === "all" && p.flag === -1 && $("#hideRejected")?.checked) return false;
    if (F.type === "raw" && !p.raw) return false;
    if (F.type === "other" && p.raw) return false;
    if (F.camera && cameras[p.i] !== F.camera) return false;
    return true;
  }

  function sortCards() {
    const key = {
      time: p => p.stamp, newest: p => p.stamp, name: p => p.name.toLowerCase(), rating: p => -p.rating,
    }[F.sort] || (p => p.stamp);
    const list = [...state.photos].sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));
    if (F.sort === "newest") list.reverse();
    const box = $("#photos");
    for (const p of list) { const c = cardOf(p.i); if (c) box.append(c); }
    state.order = list.map(p => p.i);
  }

  // Photos currently visible in the grid, in grid order.
  function visible() {
    const order = state.order || state.photos.map(p => p.i);
    return order.filter(i => cardOf(i)?.style.display !== "none");
  }

  /* ----------------------------------------------------------- info panel */

  async function renderInfo() {
    const box = $("#info");
    if (!box || !available()) return;
    const i = state.active;
    if (i == null || i < 0 || !byI(i)) {
      box.replaceChildren(el("p", "info-empty", "Click a photo to see its details."));
      return;
    }
    const p = byI(i);
    const m = await api.info(i);
    if (state.active !== i) return;
    const rows = [["Camera", m.camera], ["Lens", m.lens], ["Exposure", [m.shutter, m.aperture, m.iso].filter(Boolean).join(" · ")],
      ["Focal length", m.focal], ["Taken", m.date], ["Size", [m.pixels, m.file].filter(Boolean).join(" · ")], ["Type", m.type], ["Folder", m.folder]];
    const dl = el("dl");
    for (const [k, v] of rows) if (v) dl.append(el("dt", null, k), el("dd", null, v));

    const stars = el("div", "info-stars");
    for (let n = 1; n <= 5; n++) {
      const s = el("button", "star" + (n <= p.rating ? " on" : ""), "★");
      s.onclick = () => setMarks([i], { rating: p.rating === n ? 0 : n });
      stars.append(s);
    }
    const labels = el("div", "info-labels");
    for (const L of ["", ...LABELS]) {
      const b = el("button", "swatch" + ((p.label || "") === L ? " on" : ""));
      b.dataset.label = L;
      b.title = L || "No label";
      b.onclick = () => setMarks([i], { label: L });
      labels.append(b);
    }
    const flags = el("div", "seg info-flags");
    for (const [v, t] of [[1, "Pick"], [0, "Unflagged"], [-1, "Reject"]]) {
      const b = el("button", p.flag === v ? "on" : "", t);
      b.onclick = () => setMarks([i], { flag: v });
      flags.append(b);
    }
    const turns = el("div", "info-rotate");
    const left = el("button", null, "↺ Rotate left");
    left.onclick = () => rotate([i], -1);
    const right = el("button", null, "Rotate right ↻");
    right.onclick = () => rotate([i], 1);
    turns.append(left, right);
    const edit = el("button", "primary", "Edit in Develop");
    edit.onclick = () => window.Develop && Develop.open(i);
    edit.hidden = !window.Develop?.available();
    box.replaceChildren(el("h3", null, p.name), stars, labels, flags, turns, dl, edit);
  }

  function setActive(i) {
    state.active = i;
    $$(".card.active").forEach(c => c.classList.remove("active"));
    cardOf(i)?.classList.add("active");
    renderInfo();
  }

  /* ----------------------------------------------------------- keyboard */

  function targets() {
    const sel = $$(".card.sel").map(c => Number(c.dataset.i));
    return sel.length ? sel : state.active >= 0 ? [state.active] : [];
  }

  function onKey(e) {
    if (!available() || e.altKey) return false;
    const t = targets();
    if (!t.length) return false;
    const k = e.key.toLowerCase();
    if (k === "[" || k === "]") { rotate(t, k === "]" ? 1 : -1); e.preventDefault(); return true; }   // also Cmd+[ / Cmd+] like Bridge
    if (e.metaKey || e.ctrlKey) return false;
    if (/^[0-5]$/.test(k)) setMarks(t, { rating: Number(k) });
    else if (/^[6-9]$/.test(k)) setMarks(t, { label: LABELS[Number(k) - 6] });
    else if (k === "p") setMarks(t, { flag: 1 });
    else if (k === "x") setMarks(t, { flag: -1 });
    else if (k === "u") setMarks(t, { flag: 0 });
    else if (k === "d" && window.Develop?.available()) Develop.open(t[0]);
    else return false;
    e.preventDefault();
    return true;
  }

  /* ---------------------------------------------------- copy / move dialog */

  function transferTargets() {
    const sel = $$(".card.sel").map(c => Number(c.dataset.i));
    return sel.length ? sel : visible();
  }

  function example() {
    const p = byI(transferTargets()[0]);
    if (!p) return "";
    const d = p.stamp.slice(0, 10), n = String(Number($("#xStart").value) || 1).padStart(3, "0");
    const ext = "." + p.name.split(".").pop();
    const name = { keep: p.name, date: `${d}_${n}${ext}`, custom: `${($("#xText").value || "Photo").trim()}_${n}${ext}` }[$("#xRename").value];
    const folder = { none: "", date: d + "/", year: `${d.slice(0, 4)}/${d}/` }[$("#xFolders").value];
    return folder + name;
  }

  function openTransfer() {
    const n = transferTargets().length;
    if (!n) return;
    $("#xCount").textContent = `${n} photo${n === 1 ? "" : "s"} (${$$(".card.sel").length ? "selected" : "shown"})`;
    $("#xDest").textContent = state.settings.transfer || "No folder chosen";
    $("#xGo").disabled = !state.settings.transfer;
    updateTransfer();
    $("#xfer").hidden = false;
  }

  function updateTransfer() {
    $("#xText").hidden = $("#xRename").value !== "custom";
    $("#xStartLabel").hidden = $("#xRename").value === "keep";
    $("#xExample").textContent = example();
    $("#xGo").textContent = $("#xMode").value === "move" ? "Move" : "Copy";
  }

  async function runTransfer() {
    const ids = transferTargets();
    $("#xGo").disabled = true;
    $("#xGo").textContent = $("#xMode").value === "move" ? "Moving…" : "Copying…";
    const r = await api.transfer(ids, {
      mode: $("#xMode").value, folders: $("#xFolders").value, rename: $("#xRename").value,
      text: $("#xText").value, start: Number($("#xStart").value) || 1,
    });
    $("#xfer").hidden = true;
    $("#xGo").disabled = false;
    if (r.error) { toast(r.error); return; }
    for (const [i, p] of Object.entries(r.paths || {})) {
      Object.assign(byI(Number(i)), p);
      const b = cardOf(i)?.querySelector(".row b");
      if (b) { b.textContent = p.name; b.title = p.path; }
    }
    const verb = $("#xMode").value === "move" ? "Moved" : "Copied";
    toast(`${verb} ${r.done} photo${r.done === 1 ? "" : "s"}` + (r.errors.length ? ` · ${r.errors.length} failed: ${r.errors[0]}` : ""),
      () => api.reveal(r.folder), "Show folder");
  }

  /* --------------------------------------------------------------- toast */

  let toastTimer;
  function toast(text, action, actionText) {
    const t = $("#toast");
    t.replaceChildren(el("span", null, text));
    if (action) { const b = el("button", "link", actionText); b.onclick = action; t.append(b); }
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.hidden = true; }, 6000);
  }

  /* --------------------------------------------------------------- setup */

  async function afterLoad() {
    state.active = -1;
    state.order = null;
    if (!available()) return;
    state.photos.forEach(paintCard);
    sortCards();
    renderInfo();
    cameras = await api.cameras();
    const names = [...new Set(cameras.filter(Boolean))].sort();
    const sel = $("#fCamera");
    sel.replaceChildren(new Option("All cameras", ""), ...names.map(n => new Option(n, n)));
    sel.value = names.includes(F.camera) ? F.camera : "";
    F.camera = sel.value;
    sel.hidden = names.length < 2;
  }

  function bind() {
    if (!available()) { document.documentElement.classList.add("no-library"); return; }
    $("#fRating").onchange = e => { F.rating = Number(e.target.value); refresh(); };
    $("#fFlag").onchange = e => {
      F.flag = e.target.value;
      // "Hide rejected" only means something while every flag is shown.
      $("#hideRejected").disabled = F.flag !== "all";
      $("#hideRejected").closest("label").classList.toggle("off", F.flag !== "all");
      refresh();
    };
    $("#fType").onchange = e => { F.type = e.target.value; refresh(); };
    $("#fCamera").onchange = e => { F.camera = e.target.value; refresh(); };
    $("#fSort").onchange = e => { F.sort = e.target.value; sortCards(); };
    $("#hideRejected").onchange = () => refresh();
    $$("#fLabels button").forEach(b => b.onclick = () => {
      const L = b.dataset.label;
      F.labels.has(L) ? F.labels.delete(L) : F.labels.add(L);
      b.classList.toggle("on", F.labels.has(L));
      refresh();
    });
    // bulk bar
    $$("#bulkStars .star").forEach((s, k) => s.onclick = () => setMarks($$(".card.sel").map(c => Number(c.dataset.i)), { rating: k + 1 }));
    $("#bulkLabel").onchange = e => { setMarks($$(".card.sel").map(c => Number(c.dataset.i)), { label: e.target.value }); e.target.value = "-"; };
    $("#bulkPick").onclick = () => setMarks($$(".card.sel").map(c => Number(c.dataset.i)), { flag: 1 });
    $("#bulkReject").onclick = () => setMarks($$(".card.sel").map(c => Number(c.dataset.i)), { flag: -1 });
    $("#bulkMove").onclick = openTransfer;
    $("#bulkLeft").onclick = () => rotate($$(".card.sel").map(c => Number(c.dataset.i)), -1);
    $("#bulkRight").onclick = () => rotate($$(".card.sel").map(c => Number(c.dataset.i)), 1);
    $("#transferBtn").onclick = openTransfer;
    // copy / move dialog
    for (const id of ["#xMode", "#xFolders", "#xRename"]) $(id).onchange = updateTransfer;
    for (const id of ["#xText", "#xStart"]) $(id).oninput = updateTransfer;
    $("#xChoose").onclick = async () => {
      const s = await api.choose_folder("transfer");
      if (s) { state.settings = s; $("#xDest").textContent = s.transfer; $("#xGo").disabled = false; }
    };
    $("#xCancel").onclick = () => { $("#xfer").hidden = true; };
    $("#xGo").onclick = runTransfer;
  }

  return { marksEl, paintCard, passes, setActive, onKey, afterLoad, bind, visible, toast, setMarks, rotate, available };
})();

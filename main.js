// Downloads come straight from the latest GitHub release of grainandglow/preset-picker.
// /releases/latest/download/<file> always points at the newest version, so the links work even
// if GitHub's API is unavailable; the API only adds the version number and file sizes.
"use strict";
const REPO = "grainandglow/preset-picker";
const latest = name => `https://github.com/${REPO}/releases/latest/download/${name}`;

for (const a of document.querySelectorAll("[data-asset]")) a.href = latest(a.dataset.asset);

const mb = bytes => `${(bytes / 1048576).toFixed(0)} MB`;
fetch(`https://api.github.com/repos/${REPO}/releases/latest`)
  .then(r => (r.ok ? r.json() : Promise.reject(r.status)))
  .then(rel => {
    const version = (rel.tag_name || "").replace(/^v/, "");
    const date = rel.published_at ? new Date(rel.published_at).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" }) : "";
    document.getElementById("version").textContent = `Version ${version}${date ? " · " + date : ""}`;
    const sizes = Object.fromEntries((rel.assets || []).map(a => [a.name, a.size]));
    for (const a of document.querySelectorAll("a.btn[data-asset]")) {
      const s = sizes[a.dataset.asset];
      if (s) a.querySelector(".size").textContent = mb(s);
    }
  })
  .catch(() => { /* links still work without the extras */ });

// Point the hero button at this visitor's download.
const ua = navigator.userAgent, platform = (navigator.userAgentData?.platform || navigator.platform || "");
const phone = /iPhone|iPad|Android/i.test(ua) || (platform === "MacIntel" && navigator.maxTouchPoints > 1);
const mac = !phone && /Mac/i.test(platform);
const win = !phone && /Win/i.test(platform);
const hero = document.getElementById("heroDownload");
if (mac || win) {
  const row = document.getElementById(mac ? "dl-mac" : "dl-win");
  row.classList.add("mine");
  hero.textContent = `Download for ${mac ? "Mac" : "Windows"}`;
  hero.href = row.querySelector("a.btn").href;
  document.getElementById(mac ? "guide-mac" : "guide-win").parentElement.prepend(document.getElementById(mac ? "guide-mac" : "guide-win"));
} else if (phone) {
  // Phones: the browser version is the way in (the iPhone app is coming), so one button is enough.
  hero.textContent = "Try it in your browser";
  hero.href = "preset-picker/app/";
  document.querySelector(".hero-actions .btn.glass").remove();
}

// The usual way / with Preset Picker toggle.
const tabs = [...document.querySelectorAll(".toggle [role=tab]")];
for (const tab of tabs) {
  tab.addEventListener("click", () => {
    for (const t of tabs) {
      const on = t === tab;
      t.setAttribute("aria-selected", on);
      document.getElementById(t.getAttribute("aria-controls")).hidden = !on;
    }
  });
}

document.getElementById("year").textContent = new Date().getFullYear();

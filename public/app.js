import { columns, esc, line } from "./chart.js";

const view = document.getElementById("view"), tabs = document.getElementById("tabs");
const isDemo = new URLSearchParams(location.search).has("demo");
const demo = isDemo ? (await import("./demo.js")).demo : null;

// Copie de la connexion, au cas où le téléphone perdrait le cookie.
const saved = {
  get() { try { return localStorage.getItem("session"); } catch { return null; } },
  set(t) { try { t ? localStorage.setItem("session", t) : localStorage.removeItem("session"); } catch { /* stockage bloqué : le cookie suffit */ } },
};

async function api(path, body) {
  if (demo) return demo(path);
  const headers = saved.get() ? { "x-session": saved.get() } : {};
  const res = await fetch(path, body === undefined ? { headers } : { method: "POST", headers: { ...headers, "content-type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({ error: `Erreur ${res.status}` }));
  if (res.status === 401 && path !== "/api/login") { loginView(); throw new Error("Session expirée."); }
  if (!res.ok) throw new Error(data.error || `Erreur ${res.status}`);
  if (data.token) saved.set(data.token);
  return data;
}

// ---- Mise en forme ----
const nf = (d) => new Intl.NumberFormat("fr-FR", { minimumFractionDigits: 0, maximumFractionDigits: d });
const n0 = (v) => nf(0).format(v), n1 = (v) => nf(1).format(v);
const has = (v) => v !== null && v !== undefined;
const time = (t) => new Date(t).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
const day = (t) => new Date(t).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });
const shortDay = (t) => new Date(t).toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "2-digit" });
const duration = (ms) => { const m = Math.max(1, Math.round(ms / 60000)); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")}`; };
const ago = (t) => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? "à l'instant" : `il y a ${m > 2880 ? `${Math.round(m / 1440)} jours` : duration(m * 60000)}`; };
const money = (v) => new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" }).format(v);
const monthName = (m) => new Date(`${m}-15T12:00`).toLocaleDateString("fr-FR", { month: "short" });
const cell = (k, v) => `<div><span class="k">${k}</span><span class="v">${v}</span></div>`;
const chargeType = (c) => (c.fast === null ? "Type inconnu" : c.fast ? "Rapide (DC)" : "Lente (AC)");
const chargeDot = (c) => `<i class="dot ${c.fast === null ? "" : c.fast ? "fast" : "slow"}"></i>`;
const spot = (name, lat, lon) => esc(name || (has(lat) ? `${lat.toFixed(4)}, ${lon.toFixed(4)}` : "Lieu inconnu"));
const note = (t, bad) => `<p class="note ${bad ? "bad" : ""}" ${bad ? 'role="alert"' : ""}>${esc(t)}</p>`;

// ---- Carte ----
let map;
function drawMap(pts, track) {
  const el = document.getElementById("map");
  if (!el || !pts.length) return;
  map?.remove();
  map = L.map(el, { zoomControl: false, scrollWheelZoom: false, dragging: !L.Browser.mobile || track, attributionControl: true });
  map.attributionControl.setPrefix(false);
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "© OpenStreetMap" }).addTo(map);
  const css = getComputedStyle(document.documentElement), blue = css.getPropertyValue("--s1").trim();
  if (track && pts.length > 1) {
    L.polyline(pts, { color: "#fff", weight: 8, opacity: 0.9 }).addTo(map);
    const l = L.polyline(pts, { color: blue, weight: 4 }).addTo(map);
    L.circleMarker(pts[0], { radius: 6, color: blue, weight: 3, fillColor: "#fff", fillOpacity: 1 }).addTo(map).bindTooltip("Départ");
    map.fitBounds(l.getBounds(), { padding: [24, 24] });
  } else map.setView(pts.at(-1), 15);
  L.circleMarker(pts.at(-1), { radius: 8, color: "#fff", weight: 3, fillColor: blue, fillOpacity: 1 }).addTo(map).bindTooltip(track ? "Arrivée" : "Voiture");
}

// ---- Onglets ----
const ICONS = {
  car: ["Voiture", '<path d="M4 16v-4l2-5h12l2 5v4M4 12h16M4 16h16v2h-3v-2M7 16v2H4v-2"/>'],
  drives: ["Trajets", '<circle cx="6" cy="18" r="2"/><circle cx="18" cy="6" r="2"/><path d="M8 18h7a3 3 0 0 0 0-6H9a3 3 0 0 1 0-6h7"/>'],
  charges: ["Charges", '<path d="M13 3 6 13h5l-1 8 8-11h-6z"/>'],
  battery: ["Batterie", '<rect x="3" y="8" width="16" height="9" rx="2"/><path d="M21.5 11v3M6.5 11v3M10 11v3"/>'],
  settings: ["Réglages", '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>'],
};
let tab = "car", timer, seq = 0;
function drawTabs() {
  tabs.hidden = false;
  tabs.innerHTML = Object.entries(ICONS).map(([k, [t, i]]) => `<button data-tab="${k}" ${k === tab ? 'aria-current="page"' : ""}><svg viewBox="0 0 24 24" aria-hidden="true">${i}</svg>${t}</button>`).join("");
}
tabs.onclick = (e) => { const b = e.target.closest("[data-tab]"); if (b) go(b.dataset.tab); };
const PAGES = { car: carView, drives: drivesView, charges: chargesView, battery: batteryView, settings: settingsView };

async function go(t, quiet) {
  tab = t;
  clearTimeout(timer);
  drawTabs();
  const mine = ++seq;
  if (!quiet) { view.innerHTML = '<p class="muted">Chargement…</p>'; scrollTo(0, 0); }
  try {
    await PAGES[t](() => mine === seq);
  } catch (e) {
    if (mine === seq && !tabs.hidden && !quiet) view.innerHTML = note(e.message, true) + '<button class="soft" data-retry>Réessayer</button>';
  }
  if (mine === seq && t === "car") timer = setTimeout(() => (document.hidden ? null : go("car", true)), 60_000);
}
view.addEventListener("click", (e) => { if (e.target.closest("[data-retry]")) go(tab); });
document.addEventListener("visibilitychange", () => { if (!document.hidden && !tabs.hidden && tab === "car" && !document.querySelector("[data-back]")) go("car", true); });

const busy = (btn, fn) => async (...a) => {
  btn.disabled = true;
  try { await fn(...a); } catch (e) { alert(e.message); } finally { btn.disabled = false; }
};

// ---- Voiture ----
const STATES = { online: "En ligne", asleep: "En veille", offline: "Hors ligne" };
async function carView(ok) {
  const d = await api("/api/summary");
  if (!ok()) return;
  const s = d.last;
  if (!s) {
    view.innerHTML = `<h1>Carnet EV</h1>${d.error ? note(d.error, true) : ""}<div class="card"><p><b>En attente du premier relevé.</b></p>
      <p class="muted">État de la voiture : ${esc(STATES[d.state] || "inconnu")}. Elle n'est jamais réveillée exprès : ouvre l'app Tesla ou une portière pour déclencher le premier relevé.</p>
      <button data-retry class="wide">Vérifier</button></div>`;
    return;
  }
  const charging = !!d.charge, status = d.driving ? "En route" : charging ? "En charge" : STATES[d.state] || "";
  view.innerHTML = `<div class="head"><div><h1>${esc(s.name || "Ma Tesla")}</h1><p class="muted">${esc(status)} · relevé ${ago(s.ts)}</p></div>
      <button class="soft" id="refresh">Actualiser</button></div>
    ${d.error ? note(d.error, true) : ""}${d.noLocation ? note("La position n'est pas autorisée. Reconnecte Tesla dans Réglages et coche « Localisation du véhicule ».") : ""}
    <div class="card"><div class="hero"><b>${n0(s.level)} %</b><span>${has(s.range) ? `${n0(s.range)} km d'autonomie` : ""}</span></div>
      <div class="meter" role="img" aria-label="Batterie ${s.level} %, limite ${s.limit ?? "?"} %"><i style="width:${s.level}%"></i>${has(s.limit) ? `<u style="left:calc(${s.limit}% - 1px)"></u>` : ""}</div>
      ${charging ? `<p>${chargeDot(d.charge)}<b>Charge ${d.charge.fast ? "rapide (DC)" : "lente (AC)"}</b> · ${n0(s.chargerPower ?? 0)} kW · ${n1(s.energy ?? 0)} kWh ajoutés</p>
        ${s.minutesLeft ? `<p class="muted small">${s.limit} % dans ${duration(s.minutesLeft * 60000)}</p>` : ""}` : `<p class="muted small">Limite de charge ${s.limit ?? "–"} %</p>`}</div>
    <div class="card grid">${cell("Kilométrage", has(s.odo) ? `${n0(s.odo)} km` : "–")}${cell("Santé batterie", d.battery ? (d.battery.refKnown ? `≈ ${n1(d.battery.soh)} %` : "À régler") : "–")}
      ${cell("Intérieur", has(s.inside) ? `${n1(s.inside)} °C` : "–")}${cell("Extérieur", has(s.outside) ? `${n1(s.outside)} °C` : "–")}
      ${cell("Portières", s.locked === null ? "–" : s.locked ? "Verrouillées" : "Ouvertes")}${cell("Mode Sentinelle", s.sentry ? "Actif" : "Inactif")}</div>
    ${has(s.lat) ? `<div class="card"><div id="map" class="map"></div><p><b>${spot(d.place, s.lat, s.lon)}</b></p>
      <a class="btn soft wide" href="https://maps.apple.com/?ll=${s.lat},${s.lon}&q=Voiture" target="_blank" rel="noopener">Ouvrir dans Plans</a></div>` : ""}
    <div class="card grid">${cell("Pneus avant (G / D)", has(s.tires[0]) ? `${n1(s.tires[0])} / ${n1(s.tires[1])} bar` : "–")}${cell("Pneus arrière (G / D)", has(s.tires[2]) ? `${n1(s.tires[2])} / ${n1(s.tires[3])} bar` : "–")}
      ${cell("Logiciel", esc(s.version || "–"))}${cell("Suivi", `${n0(d.totals.n)} trajet${d.totals.n > 1 ? "s" : ""}`)}</div>`;
  if (has(s.lat)) drawMap([[s.lat, s.lon]]);
  const b = document.getElementById("refresh");
  b.onclick = busy(b, async () => {
    if (!isDemo) {
      const r = await api("/api/refresh", {});
      if (r.state && r.state !== "online") alert("La voiture dort. Je ne la réveille pas pour préserver sa batterie : ce sont les dernières valeurs connues.");
    }
    await go("car", true);
  });
}

// ---- Listes ----
function pager(kind, rows, draw) {
  const all = [...rows];
  const box = document.getElementById("list");
  const paint = (more) => {
    let last = "";
    box.innerHTML = all.length ? "" : '<div class="card muted">Rien pour l\'instant. L\'historique commence à la connexion : Tesla ne fournit pas le passé.</div>';
    let html = "";
    for (const x of all) {
      const k = day(x.start_ts);
      if (k !== last) { html += `${last ? "</div>" : ""}<div class="day">${esc(k)}</div><div class="card list">`; last = k; }
      html += draw(x);
    }
    if (html) box.innerHTML = `${html}</div>${more ? '<button class="soft wide" id="more">Afficher la suite</button>' : ""}`;
    const m = document.getElementById("more");
    if (m) m.onclick = busy(m, async () => { const next = await api(`/api/${kind}?before=${all.at(-1).id}`); all.push(...next); paint(next.length === 50); });
  };
  paint(rows.length === 50);
  box.onclick = (e) => { const r = e.target.closest("[data-id]"); if (r) detail(kind, r.dataset.id); };
}
const tz = () => -new Date().getTimezoneOffset();

async function drivesView(ok) {
  const [rows, m] = await Promise.all([api("/api/drives"), api(`/api/months?tz=${tz()}`)]);
  if (!ok()) return;
  view.innerHTML = `<h1>Trajets</h1>${m.drives.length ? `<h2>Kilomètres par mois</h2><div class="card">${columns({ title: "Kilomètres par mois", labels: m.drives.map((x) => monthName(x.m)), series: [{ name: "Distance", color: "--s1", values: m.drives.map((x) => x.km) }], fmt: n0, unit: "km" })}</div>` : ""}<div id="list"></div>`;
  pager("drives", rows, (d) => `<button class="row" data-id="${d.id}"><b>${spot(d.end_place, d.end_lat, d.end_lon)}</b><b class="r">${d.approx ? "≈ " : ""}${n1(d.distance)} km</b>
    <span class="muted small">${time(d.start_ts)} – ${d.open ? "en cours" : time(d.end_ts)} · depuis ${spot(d.start_place, d.start_lat, d.start_lon)}</span><span class="muted small r">${has(d.whkm) ? `${n0(d.whkm)} Wh/km` : `${n0(d.start_level ?? 0)} → ${n0(d.end_level ?? 0)} %`}</span></button>`);
}

async function chargesView(ok) {
  const [rows, m] = await Promise.all([api("/api/charges"), api(`/api/months?tz=${tz()}`)]);
  if (!ok()) return;
  const val = (k) => m.charges.map((x) => x[k] || 0);
  const series = [{ name: "Lente (AC)", color: "--s1", values: val("slow") }, { name: "Rapide (DC)", color: "--s2", values: val("fast") }];
  if (val("unknown").some(Boolean)) series.push({ name: "Type inconnu", color: "--s3", values: val("unknown") });
  view.innerHTML = `<h1>Charges</h1>${m.charges.length ? `<h2>Énergie ajoutée par mois</h2><div class="card">${columns({ title: "Énergie ajoutée par mois", labels: m.charges.map((x) => monthName(x.m)), series, fmt: n0, unit: "kWh" })}</div>` : ""}<div id="list"></div>`;
  pager("charges", rows, (c) => `<button class="row" data-id="${c.id}"><b>${spot(c.place, c.lat, c.lon)}</b><b class="r">${has(c.energy) ? `${n1(c.energy)} kWh` : "–"}</b>
    <span class="muted small">${chargeDot(c)}${chargeType(c)} · ${c.open ? "en cours" : duration(c.end_ts - c.start_ts)}</span><span class="muted small r">${n0(c.start_level)} → ${n0(c.end_level)} %</span></button>`);
}

async function detail(kind, id) {
  const mine = ++seq, back = scrollY;
  clearTimeout(timer);
  const x = await api(`/api/${kind}/${id}`).catch((e) => alert(e.message));
  if (!x || mine !== seq) return;
  const isDrive = kind === "drives", dur = x.end_ts - x.start_ts, ends = [time(x.start_ts), time(x.end_ts)];
  const curve = (f, o) => { const p = x.points.filter((q) => has(q[f])).map((q) => ({ x: q.ts, y: q[f], label: time(q.ts) })); return p.length > 1 ? `<h2>${o.title}</h2><div class="card">${line({ points: p, ends, fmt: n0, ...o })}</div>` : ""; };
  const place = (l, name, lat, lon) => `<button class="row" data-place="${has(lat) ? `${lat},${lon}` : ""}" ${has(lat) ? "" : "disabled"}><span><span class="k">${l}</span><b>${spot(name, lat, lon)}</b></span>${has(lat) ? '<span class="r small muted">Renommer</span>' : ""}</button>`;
  view.innerHTML = `<button class="soft" data-back>‹ Retour</button><h1 style="margin-top:14px">${isDrive ? `${x.approx ? "≈ " : ""}${n1(x.distance)} km` : has(x.energy) ? `${n1(x.energy)} kWh` : "Charge"}</h1>
    <p class="muted">${day(x.start_ts)}, ${ends.join(" – ")}</p>
    ${x.approx ? note(isDrive ? "Trajet reconstitué grâce au compteur : l'heure de départ est estimée." : "Charge reconstituée : elle a eu lieu entre deux relevés.") : ""}
    ${has(isDrive ? x.end_lat : x.lat) ? '<div id="map" class="map big"></div>' : ""}
    <div class="card list">${isDrive ? place("Départ", x.start_place, x.start_lat, x.start_lon) + place("Arrivée", x.end_place, x.end_lat, x.end_lon) : place("Lieu", x.place, x.lat, x.lon)}</div>
    <div class="card grid">${isDrive
      ? cell("Durée", duration(dur)) + cell("Vitesse moyenne", `${n0(x.distance / (Math.max(dur, 60000) / 3600000))} km/h`) + cell("Vitesse max relevée", has(x.max_speed) ? `${n0(x.max_speed)} km/h` : "–") + cell("Batterie", `${n0(x.start_level ?? 0)} → ${n0(x.end_level ?? 0)} %`) + cell("Consommation", has(x.whkm) ? `≈ ${n0(x.whkm)} Wh/km` : "–") + cell("Énergie", has(x.kwh) ? `≈ ${n1(x.kwh)} kWh` : "–")
      : cell("Type", chargeType(x)) + cell("Durée", duration(dur)) + cell("Batterie", `${n0(x.start_level)} → ${n0(x.end_level)} %`) + cell("Puissance max", has(x.max_power) ? `${n0(x.max_power)} kW` : "–") + cell("Coût estimé", has(x.cost) ? money(x.cost) : "–") + cell("Borne", esc(x.charger || "–"))}</div>
    ${isDrive ? curve("speed", { title: "Vitesse", unit: "km/h", zero: true }) + curve("level", { title: "Niveau de batterie", unit: "%" }) : curve("power", { title: "Puissance de charge", unit: "kW", zero: true, color: x.fast ? "--s2" : "--s1" }) + curve("level", { title: "Niveau de batterie", unit: "%" })}`;
  scrollTo(0, 0);
  if (isDrive) { const p = x.points.filter((q) => has(q.lat)).map((q) => [q.lat, q.lon]); drawMap(p.length ? p : has(x.end_lat) ? [[x.end_lat, x.end_lon]] : [], true); }
  else if (has(x.lat)) drawMap([[x.lat, x.lon]]);
  view.querySelector("[data-back]").onclick = async () => { await go(kind); scrollTo(0, back); };
  view.querySelectorAll("[data-place]").forEach((b) => (b.onclick = busy(b, async () => {
    const [lat, lon] = b.dataset.place.split(",").map(Number);
    const name = prompt("Nom de ce lieu (laisse vide pour revenir à l'adresse) :", b.querySelector("b").textContent);
    if (name === null) return;
    await api("/api/places", { lat, lon, name });
    detail(kind, id);
  })));
}

// ---- Batterie ----
async function batteryView(ok) {
  const d = await api("/api/summary");
  if (!ok()) return;
  const b = d.battery;
  if (!b) { view.innerHTML = '<h1>Batterie</h1><div class="card muted">Pas encore de relevé de batterie.</div>'; return; }
  const pts = d.batteryHistory.filter((x) => x.level >= 50).map((x) => ({ x: Date.parse(x.day), y: x.projected, label: shortDay(x.day) }));
  view.innerHTML = `<h1>Batterie</h1><div class="card" style="margin-top:14px">${b.refKnown
      ? `<div class="hero"><b>${n1(b.soh)} %</b><span>de santé (SOH) estimée</span></div><div class="meter"><i style="width:${b.soh}%"></i></div><p class="muted small">${n0(b.range)} km à 100 % aujourd'hui, ${n0(b.refRange)} km à neuf.</p>`
      : `<p><b>Indique l'autonomie de ta voiture neuve</b></p><p class="muted">C'est l'autonomie affichée à 100 % à la livraison. Sans elle, impossible de calculer une vraie santé de batterie : je ne connais que ce que j'ai relevé depuis l'installation.</p><button class="wide" id="toset">La renseigner</button>`}</div>
    <div class="card grid">${cell("Autonomie à 100 %", `${n0(b.range)} km`)}${cell("Capacité utile", b.capacity ? `≈ ${n1(b.capacity)} kWh` : "Après 2 charges")}
      ${cell("Kilométrage", has(d.last?.odo) ? `${n0(d.last.odo)} km` : "–")}${cell("Jours relevés", n0(b.samples))}</div>
    ${pts.length > 1 ? `<h2>Autonomie à 100 % dans le temps</h2><div class="card">${line({ title: "Autonomie à 100 %", points: pts, fmt: n0, unit: "km", ends: [pts[0].label, pts.at(-1).label], ref: b.refKnown ? { name: "À neuf", value: b.refRange } : null })}</div>` : ""}
    <p class="muted small">Estimation à 1 ou 2 points près, calculée à partir de l'autonomie affichée et du niveau de batterie. Le froid et l'étalonnage la font varier. Le test de batterie du menu Service de la voiture reste la mesure de référence.</p>`;
  const t = document.getElementById("toset");
  if (t) t.onclick = () => go("settings");
}

// ---- Réglages ----
async function settingsView(ok) {
  const [d, w] = await Promise.all([api("/api/summary"), api("/api/widget/script").catch(() => null)]);
  const s = d.settings, v = (x) => (has(x) ? String(x).replace(".", ",") : "");
  if (!ok()) return;
  view.innerHTML = `<h1>Réglages</h1><form class="card" id="f" style="margin-top:14px">
      <label>Autonomie à 100 % quand la voiture était neuve (km)<input name="newRange" inputmode="decimal" value="${v(s.newRange)}" placeholder="ex. 435"></label>
      <label>Prix de la charge lente (€/kWh)<input name="priceSlow" inputmode="decimal" value="${v(s.priceSlow)}" placeholder="ex. 0,20"></label>
      <label>Prix de la charge rapide (€/kWh)<input name="priceFast" inputmode="decimal" value="${v(s.priceFast)}" placeholder="ex. 0,40"></label>
      <label>Relevés Tesla maximum par mois<input name="cap" inputmode="numeric" value="${v(s.cap)}"></label>
      <button class="wide primary">Enregistrer</button></form>
    <div class="card"><b>Relevés ce mois-ci : ${n0(d.budget.used)} sur ${n0(d.budget.cap)}</b><div class="meter"><i style="width:${Math.min(100, (d.budget.used / d.budget.cap) * 100)}%"></i></div>
      <p class="muted small">Tesla offre 10 $ par mois, soit 5 000 relevés (500 pour 1 $). L'app s'arrête à ton plafond, et ralentit avant si le mois va vite.${d.budget.slow > 1 ? " <b>Elle est ralentie en ce moment.</b>" : ""} Vérifie la consommation réelle sur developer.tesla.com.</p></div>
    ${w ? `<div class="card"><b>Widget iPhone</b><ol class="small"><li>Installe l'app gratuite <a href="https://apps.apple.com/app/scriptable/id1405459188" target="_blank" rel="noopener">Scriptable</a>.</li><li>Copie le script, puis colle-le dans un nouveau script Scriptable (+) nommé « Carnet EV ».</li><li>Ajoute un widget Scriptable à l'écran d'accueil, garde le doigt dessus, puis Modifier le widget › Script › Carnet EV.</li></ol>
      <button class="wide primary" data-copy="${esc(w.script)}">Copier le script</button><p class="muted small">Ne le partage pas : il contient une clé qui donne accès à la batterie et au kilométrage, pas à la position. Si tu changes de mot de passe, il faudra le recopier.</p></div>` : ""}
    <div class="card"><b>Exporter mes données</b><p style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:10px"><a class="btn soft" href="/api/export/drives.csv">Trajets</a><a class="btn soft" href="/api/export/charges.csv">Charges</a></p></div>
    <div class="card" style="display:grid;gap:10px"><button class="soft" id="redo">Reconnecter Tesla ou changer de voiture</button><button class="soft" id="out">Verrouiller l'app</button></div>`;
  const f = document.getElementById("f");
  f.onsubmit = (e) => {
    e.preventDefault();
    busy(f.querySelector("button"), async () => {
      await api("/api/settings", Object.fromEntries([...new FormData(f)].map(([k, x]) => [k, x.replace(/\s/g, "").replace(",", ".")])));
      go("car");
    })();
  };
  document.getElementById("redo").onclick = () => (isDemo ? null : setupView(true));
  document.getElementById("out").onclick = async () => { if (!isDemo) { await api("/api/logout", {}); saved.set(null); loginView(); } };
}

// ---- Première utilisation ----
function plain(html) {
  seq++;
  clearTimeout(timer);
  tabs.hidden = true;
  view.innerHTML = html;
  scrollTo(0, 0);
}
function loginView() {
  plain(`<h1>Carnet EV</h1><form class="card" id="f" style="margin-top:14px"><input name="username" value="Carnet EV" autocomplete="username" readonly hidden><label>Mot de passe<input type="password" name="password" autocomplete="current-password" required></label><button class="wide primary">Ouvrir</button></form><p class="muted small"><a href="?demo=1">Voir la démo avec des données fictives</a></p>`);
  const f = document.getElementById("f");
  f.onsubmit = (e) => { e.preventDefault(); busy(f.querySelector("button"), async () => { await api("/api/login", { password: f.password.value }); start(); })(); };
}
const copy = (l, t) => `<span class="k">${l}</span><div class="copy"><code>${esc(t)}</code><button type="button" class="soft" data-copy="${esc(t)}">Copier</button></div>`;

async function setupView(force) {
  const s = await api("/api/setup");
  const err = new URLSearchParams(location.search).get("erreur");
  const top = `<h1>Connexion à Tesla</h1>${err ? note(err, true) : ""}`;
  const quit = force ? '<button class="soft" id="quit">‹ Retour</button>' : "";
  if (s.connected && s.registered.length && (!force || s.vin)) {
    plain(`${quit}${top}<div class="card"><b>Quelle voiture suivre ?</b><div id="cars" class="muted">Recherche…</div></div><div class="card"><button class="soft wide" id="re">Se reconnecter à Tesla</button></div>`);
    document.getElementById("re").onclick = () => (location.href = "/auth/start");
    const box = document.getElementById("cars");
    api("/api/vehicles").then((cars) => {
      box.innerHTML = cars.map((c) => `<button class="row" data-vin="${esc(c.vin)}"><b>${esc(c.name)}</b><span class="r muted">Choisir ›</span></button>`).join("") || "Aucune voiture sur ce compte.";
      box.querySelectorAll("[data-vin]").forEach((b) => (b.onclick = busy(b, async () => { await api("/api/vehicle", { vin: b.dataset.vin }); history.replaceState(null, "", "/"); go("car"); })));
    }).catch((e) => (box.innerHTML = note(e.message, true)));
  } else {
    plain(`${quit}${top}<div class="card"><b>1. Crée ton accès développeur Tesla (gratuit)</b>
      <ol><li>Ouvre <a href="https://developer.tesla.com/request" target="_blank" rel="noopener">developer.tesla.com</a> avec ton compte Tesla (e-mail vérifié et double authentification activée).</li><li>N'ajoute pas de moyen de paiement : sans carte, Tesla suspend l'accès au lieu de facturer.</li><li>Donne à l'application un nom unique, par exemple « Carnet EV 4821 » : Tesla refuse les noms déjà pris.</li><li>Type d'autorisation : <b>Authorization Code and Machine-to-Machine</b>.</li><li>Colle les deux adresses ci-dessous.</li><li>Coche <b>Vehicle Information</b> et <b>Vehicle Location</b>, rien d'autre.</li></ol>
      ${copy("Allowed Origin URL", `${s.origin}/`)}${copy("Allowed Redirect URI", s.redirect)}</div>
      <form class="card" id="f"><b>2. Colle tes identifiants</b><p class="muted small">Dans View Details, puis Credentials & APIs.</p>
      <label>Client ID<input name="clientId" autocapitalize="off" autocomplete="off" spellcheck="false" value="${esc(s.clientId || "")}" required></label><label>Client Secret<input name="clientSecret" type="password" autocomplete="off" required></label>
      <button class="wide primary">Enregistrer</button></form>
      <div class="card"><b>3. Autorise l'accès</b><p class="muted small">Lecture seule : l'app ne peut ni ouvrir, ni démarrer, ni commander la voiture.</p><button class="wide primary" id="tesla" ${s.registered.length ? "" : "disabled"}>Se connecter à Tesla</button></div>`);
    const f = document.getElementById("f");
    f.onsubmit = (e) => { e.preventDefault(); busy(f.querySelector("button"), async () => { await api("/api/setup", Object.fromEntries(new FormData(f))); await setupView(force); document.getElementById("tesla")?.scrollIntoView(); })(); };
    document.getElementById("tesla").onclick = () => (location.href = "/auth/start");
  }
  const q = document.getElementById("quit");
  if (q) q.onclick = () => go("settings");
}
view.addEventListener("click", (e) => {
  const b = e.target.closest("[data-copy]");
  if (b) navigator.clipboard.writeText(b.dataset.copy).then(() => { b.textContent = "Copié"; });
});

async function start() {
  try {
    const s = await api("/api/session");
    if (!s.passwordSet) return plain('<h1>Carnet EV</h1><div class="card"><b>Dernière étape dans Cloudflare</b><p>Ajoute un secret nommé <b>APP_PASSWORD</b> (10 caractères minimum) dans Settings › Variables and Secrets, puis recharge cette page.</p></div>');
    if (!s.loggedIn) return loginView();
    const c = await api("/api/setup");
    if (c.vin && c.connected && !new URLSearchParams(location.search).has("erreur")) go("car");
    else await setupView();
  } catch (e) {
    plain(note(e.message, true) + '<button class="soft">Réessayer</button>');
    view.querySelector("button").onclick = () => location.reload();
  }
}
start();

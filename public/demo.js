// Données fictives pour essayer l'interface (adresse /?demo=1).
const DAY = 86400_000, now = Date.now();
let seed = 7;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const at = (days, h) => { const d = new Date(now - days * DAY); d.setHours(h, Math.floor(rnd() * 50), 0, 0); return d.getTime(); };
const P = {
  Maison: [47.2262, -1.5605], Bureau: [47.2079, -1.6021], Supermarché: [47.2468, -1.5202],
  "Superchargeur Rennes": [48.1287, -1.6321], "Plage de Pornic": [47.1082, -2.1106],
};
const names = Object.keys(P);
let odo = 38650;
const drives = [], charges = [];
for (let d = 200; d >= 1; d--) {
  const far = d % 23 === 0, wd = new Date(now - d * DAY).getDay();
  if (wd === 0 && !far) continue;
  const to = far ? names[3 + (d % 2)] : wd === 6 ? "Supermarché" : "Bureau";
  const km = far ? (to[0] === "S" ? 112 : 54) : to === "Bureau" ? 9.4 : 5.8;
  let lvl = 62 + Math.floor(rnd() * 16);
  for (const [i, [a, b]] of [["Maison", to], [to, "Maison"]].entries()) {
    const start = at(d, i ? 18 : 8), dist = km * (0.97 + rnd() * 0.08), wh = 138 + rnd() * 48, used = (dist * wh) / 1000;
    const v = far ? 78 : 31, end = lvl - Math.max(1, Math.round((used / 57) * 100));
    drives.push({ id: start, start_ts: start, end_ts: start + (dist / v) * 3600_000, distance: dist, start_odo: odo, end_odo: (odo += dist), approx: 0, open: 0,
      start_lat: P[a][0], start_lon: P[a][1], end_lat: P[b][0], end_lon: P[b][1], start_place: a, end_place: b, start_level: lvl, end_level: end,
      max_speed: far ? 112 : 72, outside: 11, kwh: used, whkm: wh });
    lvl = end;
    if (far && i === 0 && to[0] === "S") {
      const s = start + 2 * 3600_000;
      charges.push({ id: s, start_ts: s, end_ts: s + 26 * 60_000, place: to, lat: P[to][0], lon: P[to][1], start_level: lvl, end_level: 80, energy: (80 - lvl) * 0.57, fast: 1, max_power: 168, charger: "Tesla", approx: 0, open: 0, cost: (80 - lvl) * 0.57 * 0.39 });
      lvl = 80;
    }
  }
  if (d % 3 === 0) {
    const s = at(d, 22), e = (80 - lvl) * 0.57;
    if (e > 1) charges.push({ id: s, start_ts: s, end_ts: s + (e / 7.2) * 3600_000, place: "Maison", lat: P.Maison[0], lon: P.Maison[1], start_level: lvl, end_level: 80, energy: e, fast: 0, max_power: 7, charger: null, approx: 0, open: 0, cost: e * 0.16 });
  }
}
const batteryHistory = Array.from({ length: 200 }, (_, i) => ({ day: new Date(now - (200 - i) * DAY).toISOString().slice(0, 10), projected: 421 - i * 0.018 + (rnd() - 0.5) * 2.2, level: 80, odo: 0 }));
const months = (list, f) => {
  const m = new Map();
  for (const x of list) { const k = new Date(x.start_ts).toISOString().slice(0, 7); m.set(k, f(m.get(k) || { m: k, km: 0, n: 0, fast: 0, slow: 0 }, x)); }
  return [...m.values()];
};
const path = (a, b, n) => Array.from({ length: n + 1 }, (_, i) => {
  const t = i / n, w = Math.sin(t * Math.PI) * 0.12;
  return [a[0] + (b[0] - a[0]) * t + w * (b[1] - a[1]), a[1] + (b[1] - a[1]) * t - w * (b[0] - a[0]) + Math.sin(t * 9) * 0.004 * Math.sin(t * Math.PI)];
});

export async function demo(url) {
  const u = new URL(url, location.origin), p = u.pathname, before = Number(u.searchParams.get("before")) || Infinity;
  const page = (l) => l.filter((x) => x.id < before).sort((a, b) => b.id - a.id).slice(0, 50);
  if (p === "/api/session") return { passwordSet: true, loggedIn: true };
  if (p === "/api/setup") return { connected: true, vin: "DEMO", registered: ["eu"] };
  if (p === "/api/summary") return {
    vin: "DEMO", state: "online", checked: now, place: "Maison", driving: false, charge: { ...charges.at(-1), id: 1 }, error: null,
    last: { ts: now - 40_000, lat: P.Maison[0], lon: P.Maison[1], level: 67, usable: 67, range: 279, odo, charging: "Charging", chargerPower: 7, energy: 6.4, limit: 80, minutesLeft: 65, fast: false,
      inside: 18.5, outside: 9, locked: true, sentry: false, version: "2026.44.3", name: "Ma Model 3 (démo)", tires: [2.9, 2.9, 2.8, 2.9] },
    budget: { used: 2140, cap: 4500, slow: 1 }, battery: { soh: 95.8, range: 417, refRange: 435, refKnown: true, samples: 200, capacity: 57.1 }, batteryHistory, efficiency: 0.137,
    totals: { n: drives.length, km: drives.reduce((a, d) => a + d.distance, 0) }, settings: { cap: 4500, newRange: 435, priceSlow: 0.16, priceFast: 0.39 }, places: [],
  };
  if (p === "/api/months") return {
    drives: months(drives, (a, d) => ({ ...a, km: a.km + d.distance, n: a.n + 1 })),
    charges: months(charges, (a, c) => ({ ...a, [c.fast ? "fast" : "slow"]: a[c.fast ? "fast" : "slow"] + c.energy, n: a.n + 1 })),
  };
  if (p === "/api/drives") return page(drives);
  if (p === "/api/charges") return page(charges);
  const m = /^\/api\/(drives|charges)\/(\d+)$/.exec(p);
  if (m) {
    const x = (m[1] === "drives" ? drives : charges).find((y) => y.id === +m[2]), n = Math.max(8, Math.round((x.end_ts - x.start_ts) / 60_000));
    const way = m[1] === "drives" ? path([x.start_lat, x.start_lon], [x.end_lat, x.end_lon], n) : null;
    return { ...x, points: Array.from({ length: n + 1 }, (_, i) => {
      const t = i / n, level = x.start_level + (x.end_level - x.start_level) * t;
      return { ts: x.start_ts + (x.end_ts - x.start_ts) * t, lat: way?.[i][0], lon: way?.[i][1], level,
        speed: Math.round(x.max_speed * Math.min(1, 5 * t, 5 * (1 - t)) * (0.72 + 0.28 * Math.abs(Math.sin(i * 1.7)))), power: x.fast ? Math.round(168 * Math.min(1, 1.25 - t)) : 7 };
    }) };
  }
  throw new Error("Indisponible dans la démo.");
}

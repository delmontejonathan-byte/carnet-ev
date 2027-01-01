import { acquireLock, delKv, ensureSchema, getKv, releaseLock, setKv } from "./db.js";
import { authorizeUrl, exchangeCode, listVehicles, registerPartner } from "./tesla.js";
import { budget, efficiency, health } from "./tracker.js";
import { DEFAULTS, tick } from "./cron.js";
import { widgetScript } from "./widget.js";

const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", "cache-control": "no-store", ...headers } });
class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const enc = new TextEncoder();
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
const random = () => hex(crypto.getRandomValues(new Uint8Array(24)));

// ---- Accès : un mot de passe, puis un cookie signé avec ce mot de passe ----
async function sign(password, text) {
  const key = await crypto.subtle.importKey("raw", enc.encode(password), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", key, enc.encode(text)));
}
const same = (a, b) => {
  let d = a.length ^ b.length;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i % (b.length || 1));
  return d === 0;
};
const passwordOk = (env) => typeof env.APP_PASSWORD === "string" && env.APP_PASSWORD.length >= 10;

async function loggedIn(req, env) {
  // Le cookie, ou à défaut la copie gardée par l'app : certains téléphones perdent le cookie à la fermeture.
  const found = [/(?:^|; )__Host-s=(\d+)\.([0-9a-f]{64})/.exec(req.headers.get("cookie") || ""), /^(\d+)\.([0-9a-f]{64})$/.exec(req.headers.get("x-session") || "")];
  for (const m of found) {
    if (m && Number(m[1]) > Date.now() && same(m[2], await sign(env.APP_PASSWORD, `session:${m[1]}`))) return true;
  }
  return false;
}

// Valable un an, et renouvelé à chaque ouverture de l'app : on ne ressaisit le mot de passe qu'après un an d'absence.
// Lax et non Strict : l'app s'ouvre aussi depuis le widget ou un lien. Les écritures restent protégées par le contrôle d'origine.
async function newSession(env, now) {
  const exp = now + 365 * 86400_000, token = `${exp}.${await sign(env.APP_PASSWORD, `session:${exp}`)}`;
  return { token, cookie: { "set-cookie": `__Host-s=${token}; Path=/; Max-Age=31536000; HttpOnly; Secure; SameSite=Lax` } };
}

async function login(req, env) {
  const db = env.DB, now = Date.now();
  const key = `fail:${req.headers.get("cf-connecting-ip") || "local"}`;
  const f = await getKv(db, key, { n: 0, until: 0 });
  if (f.n >= 8 && f.until > now) throw new HttpError(429, "Trop d'essais. Réessaie dans 15 minutes.");
  const { password } = await req.json();
  if (!same(await sign("cmp", String(password ?? "")), await sign("cmp", env.APP_PASSWORD))) {
    await setKv(db, key, { n: f.until > now ? f.n + 1 : 1, until: now + 15 * 60_000 });
    throw new HttpError(401, "Mot de passe incorrect.");
  }
  await delKv(db, key);
  const s = await newSession(env, now);
  return json({ ok: true, token: s.token }, 200, s.cookie);
}

async function newPublicKey() {
  // Tesla exige une clé publique sur le domaine. Elle ne sert qu'à prouver qu'il t'appartient :
  // l'app n'envoie aucune commande, la clé privée n'est donc pas conservée.
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const der = new Uint8Array(await crypto.subtle.exportKey("spki", pair.publicKey));
  const b64 = btoa(String.fromCharCode(...der)).match(/.{1,64}/g).join("\n");
  return `-----BEGIN PUBLIC KEY-----\n${b64}\n-----END PUBLIC KEY-----\n`;
}

// Opérations Tesla hors relevé automatique : même verrou que le cron.
async function locked(db, fn) {
  for (let i = 0; i < 12; i++) {
    if (await acquireLock(db, Date.now())) {
      try { return await fn(); } finally { await releaseLock(db); }
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new HttpError(409, "Un relevé est en cours. Réessaie dans un instant.");
}

const EARTH = 6371000;
function meters(a, b) {
  const r = Math.PI / 180, dy = (b.lat - a.lat) * r, dx = (b.lon - a.lon) * r * Math.cos(((a.lat + b.lat) / 2) * r);
  return EARTH * Math.hypot(dx, dy);
}
const placeAt = (places, lat, lon, fallback) => {
  if (lat === null || lat === undefined) return fallback || null;
  let best = null, min = 150;
  for (const p of places) {
    const d = meters(p, { lat, lon });
    if (d < min) { min = d; best = p.name; }
  }
  return best || fallback || null;
};

async function context(db) {
  const app = await getKv(db, "app", {});
  const settings = { ...DEFAULTS, ...(await getKv(db, "settings", {})) };
  const [places, eff] = await db.batch([
    db.prepare("SELECT * FROM places ORDER BY name"),
    db.prepare("SELECT obs_energy, obs_range, energy, end_range, end_level FROM charges WHERE vin = ? AND open = 0 ORDER BY id DESC LIMIT 100").bind(app.vin ?? ""),
  ]);
  return { app, settings, places: places.results, eff: efficiency(eff.results) };
}
const driveOut = (c) => (d) => {
  const kwh = c.eff && d.start_range !== null && d.end_range !== null && d.start_range > d.end_range
    ? (d.start_range - d.end_range) * c.eff : null;
  return {
    ...d, start_place: placeAt(c.places, d.start_lat, d.start_lon, d.start_place),
    end_place: placeAt(c.places, d.end_lat, d.end_lon, d.end_place),
    kwh, whkm: kwh && d.distance >= 1 ? (kwh * 1000) / d.distance : null,
  };
};
const chargeOut = (c) => (x) => {
  const price = x.fast === null ? null : x.fast ? c.settings.priceFast : c.settings.priceSlow;
  return { ...x, place: placeAt(c.places, x.lat, x.lon, x.place), cost: price && x.energy ? price * x.energy : null };
};

const positive = (v, max) => {
  if (v === null || v === "" || v === undefined) return null;
  const n = Number(v);
  if (!(n > 0 && n <= max)) throw new HttpError(400, `Valeur invalide : ${v}`);
  return n;
};
const csvCell = (v) => {
  if (v === null || v === undefined) return "";
  if (typeof v === "number") return String(v);
  const s = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v; // pas de formule involontaire dans un tableur
  return `"${s.replace(/"/g, '""')}"`;
};

async function route(req, env, url) {
  const db = env.DB, path = url.pathname, get = req.method === "GET";
  const origin = url.origin;

  if (path === "/.well-known/appspecific/com.tesla.3p.public-key.pem") {
    const app = await getKv(db, "app");
    return app?.publicKey ? new Response(app.publicKey, { headers: { "content-type": "application/x-pem-file" } }) : json({ error: "Pas encore configuré" }, 404);
  }
  if (path === "/api/session") {
    const ok = passwordOk(env) && (await loggedIn(req, env));
    const s = ok ? await newSession(env, Date.now()) : null;
    return json({ passwordSet: passwordOk(env), loggedIn: ok, token: s?.token }, 200, s?.cookie);
  }
  if (!passwordOk(env)) throw new HttpError(503, "APP_PASSWORD manquant (10 caractères minimum).");
  if (!get && (req.headers.get("origin") ?? origin) !== origin) throw new HttpError(403, "Origine refusée.");
  if (path === "/api/login" && !get) return login(req, env);

  // Retour de Tesla : sans cookie (navigation venant d'un autre site), protégé par `state` à usage unique.
  if (path === "/auth/callback") {
    const pending = await getKv(db, "oauth");
    const ok = pending && pending.until > Date.now() && same(url.searchParams.get("state") || "", pending.state);
    if (!ok) return Response.redirect(`${origin}/?erreur=${encodeURIComponent("Connexion expirée, recommence.")}`, 302);
    await delKv(db, "oauth");
    try {
      const code = url.searchParams.get("code");
      if (!code) throw new Error("Connexion refusée par Tesla ou annulée.");
      const app = await getKv(db, "app");
      const r = await locked(db, () => exchangeCode(env, app, code, `${origin}/auth/callback`, Date.now()));
      await setKv(db, "app", { ...app, region: r.region, noLocation: !!r.scopes && !r.scopes.includes("vehicle_location") });
      return Response.redirect(`${origin}/`, 302);
    } catch (e) {
      return Response.redirect(`${origin}/?erreur=${encodeURIComponent(e.message)}`, 302);
    }
  }

  // Widget iOS : clé à part, qui ne donne accès qu'à ces quelques valeurs (jamais à la position).
  if (path === "/api/widget" && get) {
    const key = (req.headers.get("authorization") || "").replace(/^Bearer /, "");
    if (!same(key, await sign(env.APP_PASSWORD, "widget"))) throw new HttpError(401, "Clé du widget invalide : recopie le script depuis Réglages.");
    const app = await getKv(db, "app", {});
    const st = await getKv(db, `state:${app.vin}`, {}), s = st.last;
    if (!s) throw new HttpError(404, "Pas encore de relevé.");
    return json({
      name: s.name || "Ma Tesla", level: s.level, range: s.range, odo: s.odo, ts: s.ts,
      driving: !!st.drive, charging: !!st.charge, power: st.charge ? s.chargerPower : null,
    });
  }

  if (!(await loggedIn(req, env))) throw new HttpError(401, "Non connecté.");
  if (path === "/api/widget/script" && get) {
    return json({ script: widgetScript(origin, await sign(env.APP_PASSWORD, "widget")) });
  }
  if (path === "/api/logout" && !get) return json({ ok: true }, 200, { "set-cookie": "__Host-s=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax" });

  // ---- Configuration ----
  if (path === "/api/setup" && get) {
    const app = await getKv(db, "app", {});
    return json({
      origin, redirect: `${origin}/auth/callback`, clientId: app.clientId || null, registered: app.registered || [],
      connected: !!(await getKv(db, "tokens")), vin: app.vin || null,
    });
  }
  if (path === "/api/setup" && !get) {
    const b = await req.json();
    const clientId = String(b.clientId || "").trim(), clientSecret = String(b.clientSecret || "").trim();
    if (!clientId || !clientSecret) throw new HttpError(400, "Il faut le Client ID et le Client Secret.");
    const old = await getKv(db, "app", {});
    const app = { ...old, clientId, clientSecret, publicKey: old.publicKey || (await newPublicKey()) };
    await setKv(db, "app", app); // la clé doit être en ligne avant l'enregistrement : Tesla vient la lire
    const r = await registerPartner(env, app, url.hostname);
    if (!r.done.length) throw new HttpError(502, r.errors.join(" · "));
    await setKv(db, "app", { ...app, registered: r.done });
    return json({ registered: r.done, warnings: r.errors });
  }
  if (path === "/auth/start") {
    const app = await getKv(db, "app");
    if (!app?.registered?.length) return Response.redirect(origin, 302);
    const state = random();
    await setKv(db, "oauth", { state, until: Date.now() + 15 * 60_000 });
    return Response.redirect(authorizeUrl(env, app, `${origin}/auth/callback`, state), 302);
  }
  if (path === "/api/vehicles" && get) {
    const app = await getKv(db, "app", {});
    const list = await locked(db, () => listVehicles(env, app, Date.now()));
    return json(list.map((v) => ({ vin: v.vin, name: v.display_name || v.vin, state: v.state })));
  }
  if (path === "/api/vehicle" && !get) {
    const { vin } = await req.json();
    if (!/^[A-Z0-9]{17}$/.test(vin || "")) throw new HttpError(400, "VIN invalide.");
    await setKv(db, "app", { ...(await getKv(db, "app", {})), vin });
    return json(await tick(env, Date.now(), true));
  }
  if (path === "/api/settings" && !get) {
    const b = await req.json();
    await setKv(db, "settings", {
      cap: Math.round(positive(b.cap, 1_000_000) ?? DEFAULTS.cap), newRange: positive(b.newRange, 1200),
      priceSlow: positive(b.priceSlow, 100), priceFast: positive(b.priceFast, 100),
    });
    return json({ ok: true });
  }

  // ---- Données ----
  const c = await context(db);
  const vin = c.app.vin ?? "";
  if (path === "/api/refresh" && !get) return json(await tick(env, Date.now(), true));
  if (path === "/api/summary") {
    const st = await getKv(db, `state:${vin}`, {});
    const b = budget(st, Date.now(), c.settings.cap);
    const s = st.last || null;
    const [bat, tot, last] = await db.batch([
      db.prepare("SELECT * FROM (SELECT * FROM battery WHERE vin = ? ORDER BY day DESC LIMIT 1000) ORDER BY day").bind(vin),
      db.prepare("SELECT COUNT(*) n, SUM(distance) km FROM drives WHERE vin = ? AND open = 0").bind(vin),
      db.prepare("SELECT end_place, end_lat, end_lon FROM drives WHERE vin = ? AND open = 0 ORDER BY id DESC LIMIT 1").bind(vin),
    ]);
    const l = last.results[0];
    const at = s && s.lat !== null && l?.end_lat != null && meters({ lat: s.lat, lon: s.lon }, { lat: l.end_lat, lon: l.end_lon }) < 100 ? l.end_place : null;
    return json({
      vin, last: s, state: st.vstate || null, checked: st.checked || null, error: st.error || null,
      noLocation: !!c.app.noLocation, driving: !!st.drive, charge: st.charge || null,
      place: s ? placeAt(c.places, s.lat, s.lon, at) : null,
      budget: { used: st.count, cap: c.settings.cap, slow: b.slow },
      battery: health(bat.results, c.settings.newRange, c.eff), batteryHistory: bat.results.map((x) => ({ day: x.day, projected: x.projected, level: x.level, odo: x.odo })),
      efficiency: c.eff, totals: tot.results[0], settings: c.settings, places: c.places,
    });
  }
  if (path === "/api/drives" || path === "/api/charges") {
    const table = path.slice(5);
    const before = Number(url.searchParams.get("before")) || Number.MAX_SAFE_INTEGER;
    const r = await db.prepare(`SELECT * FROM ${table} WHERE vin = ? AND id < ? ORDER BY id DESC LIMIT 50`).bind(vin, before).all();
    return json(r.results.map(table === "drives" ? driveOut(c) : chargeOut(c)));
  }
  const one = /^\/api\/(drives|charges)\/(\d+)$/.exec(path);
  if (one && get) {
    const row = await db.prepare(`SELECT * FROM ${one[1]} WHERE id = ? AND vin = ?`).bind(Number(one[2]), vin).first();
    if (!row) throw new HttpError(404, "Introuvable.");
    const pts = await db.prepare("SELECT ts, lat, lon, speed, power, level FROM points WHERE kind = ? AND ref = ? ORDER BY ts")
      .bind(one[1][0], row.id).all();
    return json({ ...(one[1] === "drives" ? driveOut(c) : chargeOut(c))(row), points: pts.results });
  }
  if (path === "/api/months") {
    const tz = Math.max(-840, Math.min(840, Math.round(Number(url.searchParams.get("tz")) || 0))) * 60;
    const month = "strftime('%Y-%m', start_ts / 1000 + ?, 'unixepoch')";
    const [d, ch] = await db.batch([
      db.prepare(`SELECT ${month} m, SUM(distance) km, COUNT(*) n FROM drives WHERE vin = ? AND open = 0 GROUP BY m ORDER BY m DESC LIMIT 12`).bind(tz, vin),
      db.prepare(`SELECT ${month} m, SUM(CASE WHEN fast = 1 THEN energy END) fast, SUM(CASE WHEN fast = 0 THEN energy END) slow,
        SUM(CASE WHEN fast IS NULL THEN energy END) unknown, COUNT(*) n FROM charges WHERE vin = ? AND open = 0 GROUP BY m ORDER BY m DESC LIMIT 12`).bind(tz, vin),
    ]);
    return json({ drives: d.results.reverse(), charges: ch.results.reverse() });
  }
  if (path === "/api/places" && !get) {
    const b = await req.json();
    const name = String(b.name || "").trim().slice(0, 60), lat = Number(b.lat), lon = Number(b.lon);
    if (!(Math.abs(lat) <= 90 && Math.abs(lon) <= 180)) throw new HttpError(400, "Position invalide.");
    const near = c.places.find((p) => meters(p, { lat, lon }) < 150);
    if (near && name) await db.prepare("UPDATE places SET name = ? WHERE id = ?").bind(name, near.id).run();
    else if (near) await db.prepare("DELETE FROM places WHERE id = ?").bind(near.id).run();
    else if (name) await db.prepare("INSERT INTO places (name, lat, lon) VALUES (?, ?, ?)").bind(name, lat, lon).run();
    return json({ ok: true });
  }
  const exp = /^\/api\/export\/(drives|charges)\.csv$/.exec(path);
  if (exp && get) {
    const r = await db.prepare(`SELECT * FROM ${exp[1]} WHERE vin = ? ORDER BY id`).bind(vin).all();
    const rows = r.results.map(exp[1] === "drives" ? driveOut(c) : chargeOut(c))
      .map(({ start_ts, end_ts, ...x }) => ({ start: new Date(start_ts).toISOString(), end: new Date(end_ts).toISOString(), ...x }));
    const keys = Object.keys(rows[0] || { id: 0 });
    return new Response([keys.join(","), ...rows.map((x) => keys.map((k) => csvCell(x[k])).join(","))].join("\n"), {
      headers: { "content-type": "text/csv; charset=utf-8", "cache-control": "no-store", "content-disposition": `attachment; filename="${exp[1] === "drives" ? "trajets" : "charges"}.csv"` },
    });
  }
  throw new HttpError(404, "Introuvable.");
}

export default {
  async fetch(req, env) {
    try {
      await ensureSchema(env.DB);
      return await route(req, env, new URL(req.url));
    } catch (e) {
      const status = e instanceof HttpError ? e.status : e.status ? 502 : 500;
      if (status === 500) console.error(e);
      return json({ error: status === 500 ? "Erreur interne." : e.message }, status);
    }
  },
  async scheduled(event, env) {
    const r = await tick(env, Date.now());
    if (r?.error) console.warn(r.error);
  },
};

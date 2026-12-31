import { acquireLock, ensureSchema, getKv, releaseLock, setKv, setKvStmt } from "./db.js";
import { vehicleData, vehicleState } from "./tesla.js";
import { budget, closeOpen, delay, normalize, process } from "./tracker.js";

export const DEFAULTS = { cap: 4500, newRange: null, priceSlow: null, priceFast: null };

export async function tick(env, now = Date.now(), force = false) {
  const db = env.DB;
  await ensureSchema(db);
  const app = await getKv(db, "app");
  if (!app?.vin) return { skipped: "configuration" };
  if (!(await acquireLock(db, now))) return { skipped: "busy" };
  try {
    const st = await getKv(db, `state:${app.vin}`, {});
    const settings = { ...DEFAULTS, ...(await getKv(db, "settings", {})) };
    const save = (ops = []) => db.batch([
      ...ops.map((o) => db.prepare(o.sql).bind(...o.args)),
      setKvStmt(db, `state:${app.vin}`, st),
    ]);
    if (!force && st.pauseUntil > now) return { skipped: "pause" };
    try {
      const state = await vehicleState(env, app, now);
      const woke = state === "online" && st.vstate !== "online";
      st.vstate = state;
      st.checked = now;
      if (state !== "online") {
        st.offSince ??= now;
        const gone = state === "asleep" || now - st.offSince > 15 * 60_000; // tunnel ≠ fin de trajet
        st.error = null;
        await save(gone ? closeOpen(st) : []);
      } else {
        st.offSince = null;
        if (woke) st.activity = now;
        const b = budget(st, now, settings.cap);
        if (b.left > 0 && (force || woke || now >= (st.nextPoll ?? 0) - 5000)) {
          st.count++; // compté avant l'appel : un échec peut aussi être facturé
          const ops = process(st, normalize(await vehicleData(env, app, now), now), app.vin);
          st.nextPoll = now + delay(st, now, b.slow);
          st.error = null;
          await save(ops);
        } else {
          st.error = b.left > 0 ? null : "Budget mensuel atteint : relevés suspendus jusqu'au mois prochain.";
          await save();
        }
      }
    } catch (e) {
      if (e.status === 408) { // la voiture s'est endormie entre-temps
        st.vstate = "offline";
        st.error = null;
      } else {
        st.error = e.message;
        st.pauseUntil = now + (e.status === 429 ? Math.max(60, e.retryAfter ?? 300) : [400, 401, 403].includes(e.status) ? 900 : 60) * 1000;
      }
      await save();
    }
    await geocodeOne(db, now);
    return { ok: true, state: st.vstate, error: st.error };
  } finally {
    await releaseLock(db);
  }
}

// Une adresse au plus par minute, via OpenStreetMap (service gratuit, à ménager).
async function geocodeOne(db, now) {
  if ((await getKv(db, "geoPause", 0)) > now) return;
  const row = await db.prepare(
    `SELECT * FROM (
      SELECT 'drives' t, 'start_place' c, id, start_lat lat, start_lon lon FROM drives WHERE start_place IS NULL AND start_lat IS NOT NULL
      UNION ALL SELECT 'drives', 'end_place', id, end_lat, end_lon FROM drives WHERE open = 0 AND end_place IS NULL AND end_lat IS NOT NULL
      UNION ALL SELECT 'charges', 'place', id, lat, lon FROM charges WHERE place IS NULL AND lat IS NOT NULL
    ) ORDER BY id DESC LIMIT 1`).first();
  if (!row) return;
  const set = (v) => db.prepare(`UPDATE ${row.t} SET ${row.c} = ? WHERE id = ?`).bind(v, row.id).run();
  const near = await db.prepare(
    `SELECT place FROM (
      SELECT end_place place, end_lat lat, end_lon lon FROM drives UNION ALL
      SELECT start_place, start_lat, start_lon FROM drives UNION ALL SELECT place, lat, lon FROM charges)
     WHERE place > '' AND ABS(lat - ?) < 0.0006 AND ABS(lon - ?) < 0.0008 LIMIT 1`).bind(row.lat, row.lon).first();
  if (near) return set(near.place);
  try {
    const res = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=18&accept-language=fr&lat=${row.lat}&lon=${row.lon}`,
      { headers: { "user-agent": "carnet-ev/1.0" }, signal: AbortSignal.timeout(8000) });
    if (!res.ok) throw new Error(String(res.status));
    const { address: a = {} } = await res.json();
    const street = [a.house_number, a.road].filter(Boolean).join(" ");
    const city = a.city || a.town || a.village || a.municipality;
    await set([street || a.suburb, city].filter(Boolean).join(", "));
  } catch {
    await setKv(db, "geoPause", now + 3600_000);
  }
}

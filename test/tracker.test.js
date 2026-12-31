import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { tick } from "../src/cron.js";
import { acquireLock, ensureSchema, getKv, setKv } from "../src/db.js";
import { budget, health } from "../src/tracker.js";

// Imitation minimale de Cloudflare D1.
function d1() {
  const db = new DatabaseSync(":memory:");
  const prepare = (sql, args = []) => ({
    bind: (...a) => {
      assert.ok(a.every((x) => x !== undefined && typeof x !== "boolean"), `paramètre refusé par D1 : ${sql} ${JSON.stringify(a)}`);
      return prepare(sql, a);
    },
    run: async () => ({ meta: { changes: Number(db.prepare(sql).run(...args).changes) } }),
    all: async () => ({ results: db.prepare(sql).all(...args) }),
    first: async () => db.prepare(sql).get(...args) ?? null,
  });
  return { prepare, raw: db, batch: async (l) => { db.exec("BEGIN"); const r = []; for (const s of l) r.push(await s.run()); db.exec("COMMIT"); return r; } };
}
const MI = 1.609344, MIN = 60_000, T0 = Date.UTC(2026, 11, 10, 7, 0);

async function world() {
  const db = d1(), env = { DB: db };
  await ensureSchema(db);
  await setKv(db, "app", { clientId: "id", vin: "V", region: "eu" });
  await setKv(db, "tokens", { access: "a0", refresh: "r0", expires: T0 + 60 * MIN });
  await setKv(db, "geoPause", T0 * 2);
  const car = { state: "asleep", odo: 10000, level: 80, lat: 47.2, lon: -1.5, shift: null, speed: null, charging: "Disconnected", energy: 0, power: 0, fast: false };
  const calls = { data: 0, state: 0, refresh: [] };
  let now = T0;
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url), ok = (r) => new Response(JSON.stringify(r));
    if (u.endsWith("/token")) { calls.refresh.push(init.body.get("refresh_token")); const n = calls.refresh.length; return ok({ access_token: `a${n}`, refresh_token: `r${n}`, expires_in: 28800 }); }
    if (u.includes("vehicle_data")) {
      calls.data++;
      if (car.state !== "online") return new Response('{"error":"vehicle unavailable"}', { status: 408 });
      return ok({ response: {
        charge_state: { battery_level: car.level, usable_battery_level: car.level, battery_range: (car.level * 4.2) / MI, charging_state: car.charging, charge_energy_added: car.energy, charger_power: car.power, fast_charger_present: car.fast, fast_charger_type: car.fast ? "Tesla" : "<invalid>" },
        drive_state: { latitude: car.lat, longitude: car.lon, shift_state: car.shift, speed: car.speed },
        vehicle_state: { odometer: car.odo / MI, locked: true }, climate_state: { outside_temp: 9 },
      } });
    }
    calls.state++;
    return ok({ response: { state: car.state } });
  };
  const run = async (minutes, each) => { for (let i = 0; i < minutes; i++) { each?.(i); const r = await tick(env, now); assert.ok(!r.error, r.error); now += MIN; } };
  const rows = (t) => db.raw.prepare(`SELECT * FROM ${t} ORDER BY id`).all();
  const drive = (n, kmPerMin) => run(n, () => { Object.assign(car, { state: "online", shift: "D", speed: 40, odo: car.odo + kmPerMin, level: car.level - 0.2, lat: car.lat + 0.005 }); });
  const park = (n) => { car.shift = car.speed = null; return run(n); };
  return { db, env, car, calls, run, rows, drive, park, now: () => now, skip: (m) => (now += m * MIN) };
}

test("journée complète : trajet, charge lente, veille, charge rapide", async () => {
  const w = await world();
  await w.run(30);
  assert.equal(w.calls.data, 0, "aucun relevé payant pendant la veille");
  w.car.state = "online"; await w.run(2);
  await w.drive(20, 1);
  await w.park(3);
  let [d] = w.rows("drives");
  assert.equal(w.rows("drives").length, 1);
  assert.ok(Math.abs(d.distance - 20) < 0.1, `distance ${d.distance}`);
  assert.equal(d.open, 0); assert.equal(d.approx, 0);
  assert.equal(d.max_speed, Math.round(40 * MI));
  // Charge lente branchée pendant une phase calme
  Object.assign(w.car, { charging: "Charging", power: 7, energy: 0 });
  await w.run(180, () => { w.car.energy += 0.12; w.car.level += 0.12 / 0.6; });
  w.car.charging = "Complete"; w.car.power = 0;
  await w.run(12);
  const [c] = w.rows("charges");
  assert.equal(w.rows("charges").length, 1);
  assert.equal(c.fast, 0); assert.equal(c.open, 0); assert.equal(c.max_power, 7);
  assert.ok(Math.abs(c.energy - 21.6) < 0.01, `énergie ${c.energy}`);
  w.car.state = "asleep"; const before = w.calls.data;
  await w.run(300);
  assert.equal(w.calls.data, before);
  // Longue route puis superchargeur
  await w.drive(60, 2);
  Object.assign(w.car, { shift: "P", speed: null, charging: "Charging", power: 150, energy: 0, fast: true });
  await w.run(20, () => { w.car.energy += 1.8; w.car.level += 3; });
  Object.assign(w.car, { charging: "Disconnected", power: 0, fast: false });
  await w.drive(10, 1);
  await w.park(2);
  const ch = w.rows("charges"), dr = w.rows("drives");
  assert.equal(ch.length, 2); assert.equal(ch[1].fast, 1); assert.equal(ch[1].charger, "Tesla");
  assert.equal(dr.length, 3);
  assert.ok(Math.abs(dr.reduce((a, x) => a + x.distance, 0) - (w.car.odo - 10000)) < 0.1, "aucun kilomètre perdu");
  assert.equal(new Set(w.calls.refresh).size, w.calls.refresh.length, "un jeton de renouvellement n'est utilisé qu'une fois");
});

test("tunnel : une coupure réseau ne coupe pas le trajet en deux", async () => {
  const w = await world();
  w.car.state = "online"; await w.run(1);
  await w.drive(10, 1); w.car.state = "offline"; await w.run(5, () => { w.car.odo += 1; }); await w.drive(5, 1); await w.park(2);
  assert.equal(w.rows("drives").length, 1);
  assert.ok(Math.abs(w.rows("drives")[0].distance - 20) < 0.1);
});

test("trajet et charge non observés : reconstitués et signalés", async () => {
  const w = await world();
  w.car.state = "online"; await w.run(1);
  w.skip(300); w.car.odo += 42; w.car.lat += 0.3; w.car.level = 60; await w.run(1);
  w.skip(300); w.car.level = 85; w.car.energy = 15; await w.run(1);
  const [d] = w.rows("drives"), [c] = w.rows("charges");
  assert.equal(d.approx, 1); assert.ok(Math.abs(d.distance - 42) < 0.1);
  assert.equal(c.approx, 1); assert.equal(c.fast, null); assert.equal(c.energy, 15); assert.equal(c.start_level, 60);
});

test("manœuvre de quelques mètres : pas de trajet", async () => {
  const w = await world();
  w.car.state = "online"; await w.run(1); await w.drive(2, 0.03); await w.park(1);
  assert.equal(w.rows("drives").length, 0);
  assert.equal(w.db.raw.prepare("SELECT COUNT(*) n FROM points").get().n, 0);
});

test("voiture toujours éveillée (Sentinelle) : le budget tient le mois", async () => {
  const w = await world();
  w.car.state = "online"; await w.run(1440);
  assert.ok(w.calls.data * 31 < 4500, `${w.calls.data} relevés par jour`);
});

test("budget épuisé : plus aucun relevé payant", async () => {
  const w = await world();
  await setKv(w.db, "settings", { cap: 3 });
  w.car.state = "online"; await w.drive(1, 1); 
  for (let i = 0; i < 30; i++) { await tick(w.env, w.now(), true); w.skip(1); }
  assert.equal(w.calls.data, 3);
  assert.match((await getKv(w.db, "state:V")).error, /Budget/);
});

test("ralentissement, verrou et santé de batterie", async () => {
  const mid = Date.UTC(2026, 11, 16, 12);
  assert.equal(budget({ month: "2026-12", count: 2200 }, mid, 4500).slow, 1);
  assert.equal(budget({ month: "2026-12", count: 3000 }, mid, 4500).slow, 2);
  assert.equal(budget({ month: "2026-11", count: 4500 }, mid, 4500).left, 4500);
  const db = d1(); await ensureSchema(db);
  assert.equal(await acquireLock(db, 1000), true);
  assert.equal(await acquireLock(db, 2000), false);
  assert.equal(await acquireLock(db, 60_000), true, "verrou abandonné libéré après expiration");
  const h = health([1, 2, 3, 4].map(() => ({ projected: 400, level: 80 })), 420, 0.14);
  assert.equal(h.soh, 95.2); assert.equal(h.capacity, 56);
  assert.equal(health([{ projected: 400, level: 80 }], null, null).refKnown, false);
});

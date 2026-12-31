// Cœur de l'application : transforme des relevés successifs en trajets et en charges.
// `process` est une fonction pure (état + relevé → écritures SQL), donc facile à tester.
const KM = 1.609344;
const MIN = 60_000;
const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const km = (v) => (num(v) === null ? null : v * KM);
const round = (v, d = 2) => (v === null || v === undefined ? null : Math.round(v * 10 ** d) / 10 ** d);

export function normalize(d, ts) {
  const c = d.charge_state || {}, v = d.vehicle_state || {}, k = d.climate_state || {};
  const g = d.vehicle_config || {}, p = { ...(d.location_data || {}), ...(d.drive_state || {}) };
  const power = num(c.charger_power);
  return {
    ts,
    lat: num(p.latitude), lon: num(p.longitude), heading: num(p.heading),
    shift: p.shift_state || null, speed: round(km(p.speed), 0), power: num(p.power),
    odo: round(km(v.odometer), 3),
    level: num(c.battery_level), usable: num(c.usable_battery_level) ?? num(c.battery_level),
    range: round(km(c.battery_range)),
    charging: c.charging_state || null, energy: num(c.charge_energy_added),
    chargerPower: power, volts: num(c.charger_voltage), amps: num(c.charger_actual_current),
    phases: num(c.charger_phases),
    fast: !!c.fast_charger_present || (power ?? 0) > 25,
    charger: [c.fast_charger_brand, c.fast_charger_type].filter((x) => x && !/invalid/i.test(x)).join(" ") || null,
    limit: num(c.charge_limit_soc), minutesLeft: num(c.minutes_to_full_charge),
    inside: num(k.inside_temp), outside: num(k.outside_temp), climate: !!k.is_climate_on,
    locked: v.locked ?? null, sentry: !!v.sentry_mode, present: !!v.is_user_present,
    version: v.car_version?.split(" ")[0] || null,
    name: v.vehicle_name || d.display_name || null,
    model: g.car_type || null, trim: g.trim_badging || null,
    tires: [v.tpms_pressure_fl, v.tpms_pressure_fr, v.tpms_pressure_rl, v.tpms_pressure_rr].map((x) => round(num(x), 1)),
  };
}

const upsert = (table, row) => {
  const keys = Object.keys(row);
  // N'écrase jamais les colonnes d'adresse, remplies séparément.
  return {
    sql: `INSERT INTO ${table} (${keys.join(", ")}) VALUES (${keys.map(() => "?").join(", ")})
      ON CONFLICT (id) DO UPDATE SET ${keys.filter((k) => k !== "id").map((k) => `${k} = excluded.${k}`).join(", ")}`,
    args: Object.values(row),
  };
};
const point = (kind, ref, s, power) => ({
  sql: "INSERT OR REPLACE INTO points (kind, ref, ts, lat, lon, speed, power, level) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
  args: [kind, ref, s.ts, s.lat, s.lon, s.speed, power, s.level],
});

const isDriving = (s) => ["D", "R", "N"].includes(s.shift);
const isCharging = (s) => ["Charging", "Starting"].includes(s.charging);

function newDrive(vin, id, from, s, startTs, approx) {
  // Si une charge a eu lieu entre deux relevés, le niveau de départ connu n'est plus valable.
  const lv = from.level !== null && from.level >= (s.level ?? 0) ? from : s;
  return {
    id, vin, open: 1, approx: approx ? 1 : 0, start_ts: startTs, end_ts: s.ts, distance: 0,
    start_odo: from.odo, end_odo: s.odo, start_lat: from.lat, start_lon: from.lon,
    end_lat: s.lat, end_lon: s.lon, start_level: lv.level, end_level: s.level,
    start_range: lv.range, end_range: s.range, max_speed: null, outside: s.outside,
  };
}
function extendDrive(d, s) {
  d.end_ts = s.ts;
  if (s.odo !== null) { d.end_odo = s.odo; d.distance = round(s.odo - d.start_odo, 2); }
  if (s.lat !== null) { d.end_lat = s.lat; d.end_lon = s.lon; }
  if (s.level !== null) d.end_level = s.level;
  if (s.range !== null) d.end_range = s.range;
  if (s.speed !== null) d.max_speed = Math.max(d.max_speed ?? 0, s.speed);
  if (s.outside !== null) d.outside = s.outside;
}
function extendCharge(c, s) {
  c.end_ts = s.ts;
  if (s.level !== null) c.end_level = s.level;
  if (s.range !== null) c.end_range = s.range;
  if (s.energy !== null) c.energy = Math.max(c.energy ?? 0, s.energy);
  if (s.chargerPower !== null) c.max_power = Math.max(c.max_power ?? 0, s.chargerPower);
  if (isCharging(s)) c.fast = c.fast || s.fast ? 1 : 0;
  c.charger = s.charger || c.charger;
}

// Ferme ce qui est ouvert (voiture endormie ou injoignable).
export function closeOpen(st) {
  const ops = [];
  if (st.drive) {
    ops.push(...finishDrive(st.drive));
    st.drive = null;
  }
  if (st.charge) {
    ops.push(upsert("charges", { ...st.charge, open: 0 }));
    st.charge = null;
  }
  return ops;
}
function finishDrive(d) {
  if (d.distance < 0.2) {
    return [
      { sql: "DELETE FROM drives WHERE id = ?", args: [d.id] },
      { sql: "DELETE FROM points WHERE kind = 'd' AND ref = ?", args: [d.id] },
    ];
  }
  return [upsert("drives", { ...d, open: 0 })];
}

export function process(st, s, vin) {
  const ops = [];
  const p = st.last;
  const driving = isDriving(s), charging = isCharging(s);
  const moved = p && s.odo !== null && p.odo !== null ? s.odo - p.odo : 0;
  const gap = p ? s.ts - p.ts : 0;
  let active = driving || charging;
  let closedCharge = false;

  if (st.charge && (!charging || moved > 0.5)) {
    const c = st.charge;
    if (moved <= 0.5) extendCharge(c, s);
    else { // déjà repartie : on complète avec ce que la voiture a retenu de la charge
      if (s.energy !== null && s.energy >= (c.energy ?? 0)) c.energy = s.energy;
      if (s.level > c.end_level) { c.end_level = s.level; c.end_range = s.range; }
    }
    ops.push(upsert("charges", { ...c, open: 0 }));
    st.charge = null;
    closedCharge = active = true;
  }

  if (st.drive && !driving) {
    extendDrive(st.drive, s);
    if (s.lat !== null) ops.push(point("d", st.drive.id, s, s.power));
    ops.push(...finishDrive(st.drive));
    st.drive = null;
    active = true;
  } else if (!st.drive && moved > 0.5 && !driving) {
    // Trajet passé inaperçu entre deux relevés : reconstitué grâce au compteur kilométrique.
    const start = Math.max(p.ts, s.ts - Math.max(5 * MIN, (moved / 50) * 60 * MIN));
    const d = newDrive(vin, s.ts + 1, p, s, Math.round(start), true);
    extendDrive(d, s);
    d.max_speed = null;
    ops.push(...finishDrive(d));
    active = true;
  }

  if (p && !charging && !closedCharge && s.level !== null && p.level !== null && s.level - p.level >= 3) {
    // Charge passée inaperçue.
    ops.push(upsert("charges", {
      id: s.ts + 2, vin, open: 0, approx: 1, start_ts: p.ts, end_ts: s.ts,
      lat: moved < 0.5 ? s.lat : null, lon: moved < 0.5 ? s.lon : null, odo: s.odo,
      start_level: p.level, end_level: s.level, start_range: p.range, end_range: s.range,
      obs_energy: null, obs_range: null,
      energy: s.energy !== null && s.energy !== p.energy ? s.energy : null,
      fast: null, max_power: null, charger: null,
    }));
  }

  if (driving) {
    if (!st.drive) {
      const from = p && gap < 24 * 60 * MIN && p.odo !== null ? p : s;
      const est = gap <= 3 * MIN ? from.ts : Math.max(from.ts, s.ts - Math.max(MIN, (moved / 50) * 60 * MIN));
      st.drive = newDrive(vin, s.ts, from, s, Math.round(est), gap > 5 * MIN && moved > 2);
      if (from !== s && from.lat !== null) ops.push(point("d", s.ts, { ...from, ts: st.drive.start_ts, speed: 0 }, null));
    }
    extendDrive(st.drive, s);
    ops.push(upsert("drives", st.drive), point("d", st.drive.id, s, s.power));
  }

  if (charging) {
    if (!st.charge) {
      const from = p && moved < 0.5 && p.level !== null && p.level <= s.level ? p : s;
      st.charge = {
        id: s.ts, vin, open: 1, approx: 0, start_ts: gap <= 3 * MIN ? from.ts : s.ts, end_ts: s.ts,
        lat: s.lat, lon: s.lon, odo: s.odo, start_level: from.level, end_level: s.level,
        start_range: from.range, end_range: s.range, obs_energy: s.energy, obs_range: s.range,
        energy: s.energy, fast: 0, max_power: null, charger: null,
      };
    }
    extendCharge(st.charge, s);
    ops.push(upsert("charges", st.charge), point("c", st.charge.id, s, s.chargerPower));
  }

  // Autonomie ramenée à 100 % : un relevé par jour, le plus chargé étant le plus précis.
  if (s.usable >= 20 && s.range > 0) {
    ops.push({
      sql: `INSERT INTO battery (vin, day, projected, level, odo) VALUES (?, ?, ?, ?, ?)
        ON CONFLICT (vin, day) DO UPDATE SET projected = excluded.projected, level = excluded.level, odo = excluded.odo
        WHERE excluded.level > battery.level`,
      args: [vin, new Date(s.ts).toISOString().slice(0, 10), round((s.range / s.usable) * 100, 1), s.usable, s.odo],
    });
  }

  if (active || s.present) st.activity = s.ts;
  st.last = s;
  return ops;
}

// ---- Budget et cadence des relevés payants ----
export const monthOf = (ts) => new Date(ts).toISOString().slice(0, 7);

export function budget(st, now, cap) {
  if (st.month !== monthOf(now)) { st.month = monthOf(now); st.count = 0; }
  const d = new Date(now);
  const start = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
  const end = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1);
  const over = st.count / cap - (now - start) / (end - start);
  return { left: Math.max(0, cap - st.count), slow: over > 0.25 ? 4 : over > 0.1 ? 2 : 1 };
}

// Au repos, on espace les relevés : interroger trop souvent empêche la voiture de s'endormir.
export function delay(st, now, slow) {
  const s = st.last;
  let m;
  if (isDriving(s)) m = 1;
  else if (isCharging(s)) m = s.fast ? 1 : 10;
  else m = now - (st.activity ?? 0) < 6 * MIN ? 2 : 21;
  return m * slow * MIN;
}

export const median = (a) => {
  if (!a.length) return null;
  const b = [...a].sort((x, y) => x - y), i = b.length >> 1;
  return b.length % 2 ? b[i] : (b[i - 1] + b[i]) / 2;
};

// kWh par km d'autonomie affichée, déduit des charges observées (méthode de TeslaMate).
export function efficiency(charges) {
  const r = charges.filter((c) => c.obs_range !== null && c.end_level <= 95 && c.end_range - c.obs_range >= 40)
    .map((c) => (c.energy - c.obs_energy) / (c.end_range - c.obs_range))
    .filter((e) => e > 0.08 && e < 0.35);
  return r.length >= 2 ? median(r) : null;
}

export function health(samples, newRange, eff) {
  if (!samples.length) return null;
  const good = samples.filter((x) => x.level >= 50);
  const use = good.length >= 3 ? good : samples;
  const now = median(use.slice(-10).map((x) => x.projected));
  const ref = newRange || Math.max(now, ...use.map((x) => x.projected));
  return {
    soh: round(Math.min(100, (now / ref) * 100), 1), range: round(now, 0), refRange: round(ref, 0),
    refKnown: !!newRange, samples: use.length, capacity: eff ? round(now * eff, 1) : null,
  };
}

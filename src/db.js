const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS drives (
    id INTEGER PRIMARY KEY, vin TEXT NOT NULL, open INTEGER NOT NULL, approx INTEGER NOT NULL,
    start_ts INTEGER, end_ts INTEGER, distance REAL, start_odo REAL, end_odo REAL,
    start_lat REAL, start_lon REAL, end_lat REAL, end_lon REAL,
    start_level REAL, end_level REAL, start_range REAL, end_range REAL,
    max_speed REAL, outside REAL, start_place TEXT, end_place TEXT)`,
  `CREATE TABLE IF NOT EXISTS charges (
    id INTEGER PRIMARY KEY, vin TEXT NOT NULL, open INTEGER NOT NULL, approx INTEGER NOT NULL,
    start_ts INTEGER, end_ts INTEGER, lat REAL, lon REAL, odo REAL,
    start_level REAL, end_level REAL, start_range REAL, end_range REAL,
    obs_energy REAL, obs_range REAL, energy REAL, fast INTEGER, max_power REAL,
    charger TEXT, place TEXT)`,
  `CREATE TABLE IF NOT EXISTS points (
    kind TEXT NOT NULL, ref INTEGER NOT NULL, ts INTEGER NOT NULL,
    lat REAL, lon REAL, speed REAL, power REAL, level REAL,
    PRIMARY KEY (kind, ref, ts)) WITHOUT ROWID`,
  `CREATE TABLE IF NOT EXISTS battery (
    vin TEXT NOT NULL, day TEXT NOT NULL, projected REAL NOT NULL, level REAL NOT NULL, odo REAL,
    PRIMARY KEY (vin, day))`,
  `CREATE TABLE IF NOT EXISTS places (id INTEGER PRIMARY KEY, name TEXT NOT NULL, lat REAL NOT NULL, lon REAL NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS drives_vin ON drives (vin, start_ts)`,
  `CREATE INDEX IF NOT EXISTS charges_vin ON charges (vin, start_ts)`,
];

const ready = new WeakSet();
export async function ensureSchema(db) {
  if (ready.has(db)) return;
  await db.batch(SCHEMA.map((s) => db.prepare(s)));
  ready.add(db);
}

export async function getKv(db, key, fallback = null) {
  const row = await db.prepare("SELECT value FROM kv WHERE key = ?").bind(key).first();
  return row ? JSON.parse(row.value) : fallback;
}

export const setKvStmt = (db, key, value) =>
  db.prepare("INSERT INTO kv (key, value) VALUES (?1, ?2) ON CONFLICT (key) DO UPDATE SET value = ?2")
    .bind(key, JSON.stringify(value));

export const setKv = (db, key, value) => setKvStmt(db, key, value).run();
export const delKv = (db, key) => db.prepare("DELETE FROM kv WHERE key = ?").bind(key).run();

// Verrou avec expiration : évite que le cron et le bouton « Actualiser » travaillent en même temps
// (un jeton de renouvellement Tesla ne sert qu'une fois).
export async function acquireLock(db, now, ms = 55_000) {
  const r = await db.prepare(
    `INSERT INTO kv (key, value) VALUES ('lock', ?1) ON CONFLICT (key) DO UPDATE SET value = ?1
     WHERE CAST(kv.value AS INTEGER) < ?2`,
  ).bind(String(now + ms), now).run();
  return r.meta.changes > 0;
}
export const releaseLock = (db) => delKv(db, "lock");

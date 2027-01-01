import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";

// Imitation minimale de Cloudflare D1.
export function d1() {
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

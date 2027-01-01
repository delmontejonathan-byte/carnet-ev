import test from "node:test";
import assert from "node:assert/strict";
import app from "../src/index.js";
import { d1 } from "./d1.js";

const O = "https://x.test", YEAR = 365 * 86400_000;
const client = (env) => (path, { cookie, token, body, origin = O } = {}) => app.fetch(new Request(O + path, {
  method: body ? "POST" : "GET", headers: { origin, ...(cookie ? { cookie } : {}), ...(token ? { "x-session": token } : {}) }, body: body && JSON.stringify(body),
}), env);
const pair = (res) => res.headers.get("set-cookie").split(";")[0];

test("session : renouvelée à chaque ouverture, jamais sans connexion valable", async (t) => {
  const T = Date.UTC(2027, 0, 1);
  t.mock.timers.enable({ apis: ["Date"], now: T });
  const env = { DB: d1(), APP_PASSWORD: "motdepasse-test" }, call = client(env);
  const first = await call("/api/login", { body: { password: env.APP_PASSWORD } });
  assert.match(first.headers.get("set-cookie"), /Max-Age=31536000; HttpOnly; Secure; SameSite=Lax/);

  t.mock.timers.setTime(T + YEAR - 86400_000); // veille de l'expiration
  const again = await call("/api/session", { cookie: pair(first) });
  assert.equal((await again.json()).loggedIn, true);
  t.mock.timers.setTime(T + YEAR + 86400_000);
  assert.equal((await (await call("/api/session", { cookie: pair(again) })).json()).loggedIn, true, "renouvelée");

  for (const cookie of [undefined, pair(first), pair(again).slice(0, -4) + "0000"]) { // absente, expirée, falsifiée
    const r = await call("/api/session", { cookie });
    assert.equal((await r.json()).loggedIn, false);
    assert.equal(r.headers.get("set-cookie"), null);
  }
  assert.equal((await call("/api/settings", { cookie: pair(again), body: {}, origin: "https://autre.test" })).status, 403);
  assert.match((await call("/api/logout", { cookie: pair(again), body: {} })).headers.get("set-cookie"), /Max-Age=0/);
});

test("session : la copie gardée par l'app remplace un cookie perdu", async () => {
  const env = { DB: d1(), APP_PASSWORD: "motdepasse-test" }, call = client(env);
  const { token } = await (await call("/api/login", { body: { password: env.APP_PASSWORD } })).json();
  const r = await call("/api/session", { token });
  assert.equal((await r.json()).loggedIn, true);
  assert.match(r.headers.get("set-cookie"), /^__Host-s=\d+\./, "cookie recréé");
  assert.equal((await call("/api/setup", { token })).status, 200);
  const expired = `1${token.slice(token.indexOf("."))}`;
  for (const bad of [undefined, token.slice(0, -4) + "0000", expired]) {
    const no = await (await call("/api/session", { token: bad })).json();
    assert.equal(no.loggedIn, false);
    assert.equal(no.token, undefined);
    assert.equal((await call("/api/setup", { token: bad })).status, 401);
  }
});

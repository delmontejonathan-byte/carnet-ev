// Accès à l'API officielle Tesla (Fleet API), en lecture seule.
import { getKv, setKv } from "./db.js";

export const REGIONS = {
  eu: "https://fleet-api.prd.eu.vn.cloud.tesla.com",
  na: "https://fleet-api.prd.na.vn.cloud.tesla.com",
};
const AUTH = "https://fleet-auth.prd.vn.cloud.tesla.com/oauth2/v3";
export const SCOPES = "openid offline_access vehicle_device_data vehicle_location";
const ENDPOINTS = "charge_state;climate_state;drive_state;location_data;vehicle_config;vehicle_state";

export class TeslaError extends Error {
  constructor(status, message, retryAfter) {
    super(message);
    this.status = status;
    this.retryAfter = retryAfter;
  }
}

// TESLA_MOCK ne sert qu'aux essais en local.
const apiBase = (env, region) => env.TESLA_MOCK || REGIONS[region] || REGIONS.eu;
const authBase = (env) => env.TESLA_MOCK || AUTH;

async function call(url, init) {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(20_000) });
  const text = await res.text();
  let body = null;
  try { body = JSON.parse(text); } catch { /* page d'erreur non JSON */ }
  if (!res.ok || !body) {
    const msg = body?.error_description || body?.error || text.slice(0, 120) || "réponse vide";
    throw new TeslaError(res.ok ? 502 : res.status, `Tesla (${res.status}) : ${msg}`,
      Number(res.headers.get("retry-after")) || null);
  }
  return body;
}

const token = (env, params) => call(`${authBase(env)}/token`, {
  method: "POST",
  headers: { "content-type": "application/x-www-form-urlencoded" },
  body: new URLSearchParams(params),
});

// Déclare le domaine de l'application auprès de Tesla (obligatoire, une fois par région).
export async function registerPartner(env, app, domain) {
  const done = [];
  const errors = [];
  for (const region of Object.keys(REGIONS)) {
    try {
      const t = await token(env, {
        grant_type: "client_credentials", client_id: app.clientId, client_secret: app.clientSecret,
        audience: REGIONS[region], scope: "openid",
      });
      await call(`${apiBase(env, region)}/api/1/partner_accounts`, {
        method: "POST",
        headers: { authorization: `Bearer ${t.access_token}`, "content-type": "application/json" },
        body: JSON.stringify({ domain }),
      });
      done.push(region);
    } catch (e) {
      errors.push(`${region.toUpperCase()} – ${e.message}`);
    }
  }
  return { done, errors };
}

export function authorizeUrl(env, app, redirectUri, state) {
  return `${env.TESLA_MOCK || "https://auth.tesla.com/oauth2/v3"}/authorize?` + new URLSearchParams({
    response_type: "code", client_id: app.clientId, redirect_uri: redirectUri,
    scope: SCOPES, state, prompt: "login", prompt_missing_scopes: "true",
  });
}

function claims(jwt) {
  try {
    return JSON.parse(atob(jwt.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
  } catch { return {}; }
}

const store = async (db, t, now) => {
  const tokens = { access: t.access_token, refresh: t.refresh_token, expires: now + t.expires_in * 1000 };
  await setKv(db, "tokens", tokens);
  return tokens;
};

export async function exchangeCode(env, app, code, redirectUri, now) {
  const t = await token(env, {
    grant_type: "authorization_code", client_id: app.clientId, client_secret: app.clientSecret,
    code, redirect_uri: redirectUri, audience: REGIONS.eu,
  });
  await store(env.DB, t, now);
  const c = claims(t.access_token);
  const region = String(c.ou_code || "eu").toLowerCase();
  return { region: REGIONS[region] ? region : "eu", scopes: c.scp || null };
}

// À appeler sous verrou.
async function accessToken(env, app, now, force) {
  const t = await getKv(env.DB, "tokens");
  if (!t) throw new TeslaError(401, "Compte Tesla non connecté");
  if (!force && t.expires - now > 5 * 60_000) return t.access;
  const fresh = await token(env, {
    grant_type: "refresh_token", client_id: app.clientId, refresh_token: t.refresh,
  });
  return (await store(env.DB, { ...fresh, refresh_token: fresh.refresh_token || t.refresh }, now)).access;
}

export async function api(env, app, path, now) {
  const get = async (force) => call(`${apiBase(env, app.region)}/api/1/${path}`, {
    headers: { authorization: `Bearer ${await accessToken(env, app, now, force)}` },
  });
  let body;
  try {
    body = await get(false);
  } catch (e) {
    if (e.status !== 401) throw e;
    body = await get(true);
  }
  return body.response;
}

export const listVehicles = (env, app, now) => api(env, app, "vehicles", now);
export const vehicleState = async (env, app, now) =>
  (await api(env, app, `vehicles/${encodeURIComponent(app.vin)}`, now)).state;
export const vehicleData = (env, app, now) =>
  api(env, app, `vehicles/${encodeURIComponent(app.vin)}/vehicle_data?endpoints=${encodeURIComponent(ENDPOINTS)}`, now);

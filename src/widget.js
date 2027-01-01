// Script à coller dans l'app Scriptable (iOS) : widget d'écran d'accueil et de verrouillage.
export const widgetScript = (origin, token) => `// Carnet EV – widget pour Scriptable. Ne partage pas ce script : il contient une clé d'accès.
const URL_APP = ${JSON.stringify(origin)};
const CLE = ${JSON.stringify(token)};
const clair = (a, b) => Color.dynamic(new Color(a), new Color(b));
const TEXTE = clair("#191919", "#efefef"), GRIS = clair("#666666", "#9c9c9c"), FOND = clair("#ffffff", "#191919");
const nombre = (v) => String(Math.round(v)).replace(/\\B(?=(\\d{3})+$)/g, " ");

async function lire() {
  const r = new Request(URL_APP + "/api/widget");
  r.headers = { Authorization: "Bearer " + CLE };
  r.timeoutInterval = 15;
  const d = await r.loadJSON();
  if (r.response.statusCode !== 200) throw new Error(d.error || "Erreur " + r.response.statusCode);
  return d;
}
function texte(parent, t, police, couleur) {
  const x = parent.addText(t);
  x.font = police;
  x.textColor = couleur;
  x.lineLimit = 1;
  x.minimumScaleFactor = 0.6;
  return x;
}
function barre(pct, large) {
  const c = new DrawContext();
  c.size = new Size(large, 10);
  c.opaque = false;
  c.respectScreenScale = true;
  const trait = (l, couleur) => {
    const p = new Path();
    p.addRoundedRect(new Rect(0, 0, l, 10), 5, 5);
    c.addPath(p);
    c.setFillColor(new Color(couleur));
    c.fillPath();
  };
  trait(large, "#84b9f3");
  trait(Math.max(10, (large * pct) / 100), "#1b64be");
  return c.getImage();
}

const famille = config.widgetFamily || "small";
const verrou = famille.startsWith("accessory");
const w = new ListWidget();
w.url = URL_APP;
w.refreshAfterDate = new Date(Date.now() + 15 * 60 * 1000);
if (!verrou) w.backgroundColor = FOND;
try {
  const d = await lire();
  const pct = Math.round(d.level) + " %";
  const etat = d.driving ? "En route" : d.charging ? "En charge" + (d.power ? " · " + Math.round(d.power) + " kW" : "") : "Autonomie";
  if (famille === "accessoryCircular") {
    w.addAccessoryWidgetBackground = true;
    texte(w, pct, Font.boldSystemFont(16), Color.white()).centerAlignText();
  } else if (famille === "accessoryInline") {
    w.addText("Tesla " + pct + " · " + nombre(d.range) + " km");
  } else if (verrou) {
    texte(w, "Tesla " + pct, Font.boldSystemFont(16), Color.white());
    texte(w, nombre(d.range) + " km · " + etat, Font.systemFont(12), Color.white());
  } else {
    texte(w, d.name, Font.semiboldSystemFont(14), GRIS);
    w.addSpacer();
    texte(w, pct, Font.boldSystemFont(36), TEXTE);
    w.addSpacer(4);
    w.addImage(barre(d.level, famille === "small" ? 130 : 290));
    w.addSpacer(8);
    texte(w, nombre(d.range) + " km", Font.semiboldSystemFont(16), TEXTE);
    texte(w, famille === "small" ? etat : etat + " · " + nombre(d.odo) + " km au compteur", Font.systemFont(13), GRIS);
    const quand = new DateFormatter();
    quand.locale = "fr";
    quand.dateFormat = Date.now() - d.ts > 20 * 3600 * 1000 ? "d MMM" : "HH:mm";
    texte(w, "Relevé : " + quand.string(new Date(d.ts)), Font.systemFont(12), GRIS);
  }
} catch (e) {
  if (verrou) w.addText("Tesla –");
  else {
    texte(w, "Carnet EV", Font.semiboldSystemFont(14), GRIS);
    w.addSpacer(6);
    const t = w.addText(String(e.message || e));
    t.font = Font.systemFont(13);
    t.textColor = TEXTE;
  }
}
Script.setWidget(w);
if (!config.runsInWidget) await w.presentSmall();
Script.complete();
`;

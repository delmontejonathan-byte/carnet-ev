import test from "node:test";
import assert from "node:assert/strict";
import { widgetScript } from "../src/widget.js";

// Faux environnement Scriptable : accepte tout et note les textes affichés.
async function render(family, status, data) {
  const shown = [];
  const any = () => new Proxy(function () {}, { get: (_, k) => (k === Symbol.toPrimitive ? () => "x" : any()), apply: () => any(), construct: () => any(), set: () => true });
  class ListWidget {
    addText(t) { shown.push(t); return { centerAlignText() {} }; }
    addSpacer() {} addImage() {}
  }
  class Request { async loadJSON() { this.response = { statusCode: status }; assert.equal(this.headers.Authorization, "Bearer k"); return data; } }
  class DateFormatter { string() { return "12:00"; } }
  const names = { ListWidget, Request, DateFormatter, config: { widgetFamily: family, runsInWidget: true }, Color: any(), Font: any(), Size: any(), Rect: any(), Path: any(), DrawContext: any(), Script: any() };
  const Run = (async () => {}).constructor;
  await new Run(...Object.keys(names), widgetScript("https://x.test", "k"))(...Object.values(names));
  return shown.join("|");
}
const data = { name: "Zoé", level: 67, range: 279.4, odo: 142931, ts: Date.now(), driving: false, charging: true, power: 7 };

test("widget : chaque format affiche la batterie", async () => {
  for (const f of ["small", "medium", "accessoryCircular", "accessoryRectangular", "accessoryInline"]) assert.match(await render(f, 200, data), /67 %/, f);
  assert.match(await render("medium", 200, data), /En charge · 7 kW · 142 931 km/);
  assert.match(await render("small", 401, { error: "Clé du widget invalide" }), /Clé du widget invalide/);
});

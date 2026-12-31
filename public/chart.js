// Petits graphiques SVG sans dépendance.
export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const W = 340, H = 170, L = 36, R = 10, T = 18, B = 24;

function ticks(lo, hi) {
  const raw = (hi - lo) / 3 || 1, mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((x) => x >= raw);
  const a = Math.floor(lo / step + 1e-9) * step, out = [];
  for (let v = a; ; v += step) { out.push(+v.toFixed(6)); if (v >= hi - 1e-9) break; }
  return out;
}
const table = (head, rows) => `<details><summary>Voir les valeurs</summary><div class="scroll"><table><tr>${head.map((h) => `<th>${esc(h)}</th>`).join("")}</tr>${rows
  .map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join("")}</tr>`).join("")}</table></div></details>`;
const frame = (t, y, fmt) => t.map((v) => `<line class="gridl" x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/><text x="${L - 6}" y="${y(v) + 4}" text-anchor="end">${esc(fmt(v))}</text>`).join("");

// Colonnes (empilées si plusieurs séries).
export function columns({ title, labels, series, fmt, unit }) {
  const sums = labels.map((_, i) => series.reduce((a, s) => a + (s.values[i] || 0), 0));
  const t = ticks(0, Math.max(...sums, 1)), top = t.at(-1);
  const y = (v) => T + (H - T - B) * (1 - v / top), slot = (W - L - R) / labels.length, bw = Math.min(24, slot * 0.6);
  const best = sums.indexOf(Math.max(...sums));
  const bars = labels.map((lab, i) => {
    const x = L + slot * i + (slot - bw) / 2;
    const parts = series.filter((s) => s.values[i] > 0);
    let base = 0;
    const rects = parts.map((s, j) => {
      const y0 = y(base) - (j ? 2 : 0), y1 = y((base += s.values[i])), h = Math.max(1, y0 - y1), r = j === parts.length - 1 ? Math.min(4, h) : 0;
      return `<path fill="var(${s.color})" d="M${x},${y0}v${-(h - r)}q0,${-r} ${r},${-r}h${bw - 2 * r}q${r},0 ${r},${r}v${h - r}z"/>`;
    }).join("");
    const tip = `${lab}\n` + (parts.length ? parts.map((s) => `${series.length > 1 ? `${s.name} : ` : ""}${fmt(s.values[i])} ${unit}`).join("\n") : `0 ${unit}`);
    const show = labels.length <= 7 || (labels.length - 1 - i) % 2 === 0;
    return `<g data-tip="${esc(tip)}">${rects}<rect x="${L + slot * i}" y="${T}" width="${slot}" height="${H - T}" fill="transparent"/>${
      i === best ? `<text class="val" x="${x + bw / 2}" y="${y(sums[i]) - 5}" text-anchor="middle">${esc(fmt(sums[i]))}</text>` : ""}${
      show ? `<text x="${x + bw / 2}" y="${H - 6}" text-anchor="middle">${esc(lab)}</text>` : ""}</g>`;
  }).join("");
  const legend = series.length > 1 ? `<div class="legend">${series.map((s) => `<span><i class="dot" style="background:var(${s.color})"></i>${esc(s.name)}</span>`).join("")}</div>` : "";
  return `${legend}<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(title)}">${frame(t, y, fmt)}${bars}</svg>${
    table(["", ...series.map((s) => `${s.name} (${unit})`)], labels.map((l, i) => [l, ...series.map((s) => fmt(s.values[i] || 0))]).reverse())}`;
}

// Courbe : points = [{x, y, label}], x numérique.
export function line({ title, points, fmt, unit, color = "--s1", ref, zero, ends }) {
  if (points.length < 2) return "";
  const xs = points.map((p) => p.x), ys = points.map((p) => p.y).concat(ref ? [ref.value] : []);
  const t = ticks(zero ? Math.min(0, ...ys) : Math.min(...ys), Math.max(...ys)), lo = t[0], hi = t.at(-1) === lo ? lo + 1 : t.at(-1);
  const x0 = Math.min(...xs), x1 = Math.max(...xs);
  const x = (v) => L + (W - L - R) * ((v - x0) / (x1 - x0 || 1)), y = (v) => T + (H - T - B) * (1 - (v - lo) / (hi - lo));
  const path = points.map((p, i) => `${i ? "L" : "M"}${x(p.x).toFixed(1)},${y(p.y).toFixed(1)}`).join("");
  const last = points.at(-1);
  const data = points.map((p) => [+x(p.x).toFixed(1), +y(p.y).toFixed(1), `${p.label}\n${fmt(p.y)} ${unit}`]);
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(title)}" data-line="${esc(JSON.stringify(data))}">${frame(t, y, fmt)}
    ${ref ? `<line class="ref" x1="${L}" x2="${W - R}" y1="${y(ref.value)}" y2="${y(ref.value)}"/><text x="${W - R}" y="${y(ref.value) - 5}" text-anchor="end">${esc(ref.name)} ${esc(fmt(ref.value))}</text>` : ""}
    <path d="${path}L${x(last.x)},${y(lo)}L${x(points[0].x)},${y(lo)}z" fill="var(${color})" opacity=".1"/>
    <path d="${path}" fill="none" stroke="var(${color})" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>
    <line class="cross" y1="${T}" y2="${H - B}" visibility="hidden"/><circle r="4" fill="var(${color})" stroke="var(--card)" stroke-width="2" visibility="hidden"/>
    <text x="${L}" y="${H - 6}">${esc(ends[0])}</text><text x="${W - R}" y="${H - 6}" text-anchor="end">${esc(ends[1])}</text></svg>${
    table(["", unit], points.map((p) => [p.label, fmt(p.y)]).reverse())}`;
}

// Info-bulles au toucher.
const tip = document.getElementById("tip");
const hide = () => {
  tip.hidden = true;
  document.querySelectorAll(".cross,.cross+circle").forEach((e) => e.setAttribute("visibility", "hidden"));
};
function show(e) {
  const svg = e.target.closest?.("svg.chart");
  hide();
  if (!svg) return;
  const box = svg.getBoundingClientRect(), k = box.width / W;
  let text, px = e.clientX, py = e.clientY - 24;
  if (svg.dataset.line) {
    const pts = JSON.parse(svg.dataset.line), vx = (e.clientX - box.left) / k;
    const p = pts.reduce((a, b) => (Math.abs(b[0] - vx) < Math.abs(a[0] - vx) ? b : a));
    const [cross, dot] = [svg.querySelector(".cross"), svg.querySelector(".cross+circle")];
    cross.setAttribute("x1", p[0]); cross.setAttribute("x2", p[0]);
    dot.setAttribute("cx", p[0]); dot.setAttribute("cy", p[1]);
    cross.setAttribute("visibility", "visible"); dot.setAttribute("visibility", "visible");
    text = p[2]; px = box.left + p[0] * k; py = box.top + p[1] * k - 14;
  } else text = e.target.closest("[data-tip]")?.dataset.tip;
  if (!text) return;
  tip.textContent = text;
  tip.hidden = false;
  const half = tip.offsetWidth / 2 + 6;
  tip.style.left = `${Math.max(half, Math.min(innerWidth - half, px))}px`;
  tip.style.top = `${Math.max(tip.offsetHeight + 6, py)}px`;
}
addEventListener("pointerdown", show);
addEventListener("pointermove", show);
addEventListener("scroll", hide, { passive: true });

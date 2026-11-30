// One idea on a card, built up as it is said: a term and its meaning, a number counting up and what it measures, a rule
// and when it holds, or a short quote and who said it. Four looks: an outline, a soft fill, a tab with a label, a bar
// down the side. Colors are the style's own names, so the card fits every style.
const kind = ["term", "number", "rule", "quote"].includes(String(args.kind)) ? String(args.kind) : "term";
const look = ["outline", "filled", "tab", "bar"].includes(String(args.look)) ? String(args.look) : "outline";
const title = String(args.title || "");
const body = String(args.text || "");
const label = String(args.label || "");
const U = Math.min(W, H);
const L = clamp(U * 0.085, 44, 110);
const pad = L * 0.8;
const inner = W - pad * 2 - (look === "bar" ? L * 0.3 : 0);
const x0 = pad + (look === "bar" ? L * 0.3 : 0);
// A quote is the large words; for the others the title is.
// Words are made smaller until they fit their lines and no line, nor a long word alone, runs past the card: measured
// in capitals too, for a style that writes in them.
const wide = (l, k) => Math.max(textWidth(l, k), textWidth(l.toUpperCase(), k));
const fit = (s, size, maxW, most) => {
  let k = size;
  while (k > size * 0.4 && (wrapText(s, k, maxW).length > most || wrapText(s, k, maxW).some((l) => wide(l, k) > maxW))) k *= 0.94;
  return k;
};
const headS = label ? fit(label, L * 0.7, inner * 0.8, 1) : 0;
const numeric = kind === "number" && /^[^\d−-]*[−-]?[\d.,]+[^\d]*$/.test(title);
const tSize = kind === "quote" ? fit("— " + title, L * 0.8, inner, 1) : kind === "number" ? fit(title, L * 2.6, inner, 1) : fit(title, kind === "rule" ? L * 1.2 : L * 1.6, inner, kind === "rule" ? 3 : 2);
const tLines = kind === "quote" ? (title ? ["— " + title] : []) : wrapText(title, tSize, inner).slice(0, 3);
const bSize = fit(body, kind === "quote" ? L * 1.05 : L * 0.85, inner, kind === "quote" ? 6 : 4);
const bLines = body ? wrapText(body, bSize, inner).slice(0, kind === "quote" ? 6 : 4) : [];
const tH = tLines.length * tSize * 1.2;
const bH = bLines.length * bSize * 1.3;
const head = label ? headS * 2.2 : 0;
const markH = kind === "quote" ? L * 1.6 : 0;
// A tab stands above the card, so the card leaves it room.
const tabH = look === "tab" && label ? headS * 1.6 : 0;
const cardH = Math.min(H - tabH, pad * 2 + (tabH ? 0 : head) + markH + tH + bH + L * 0.6);
const top = tabH + (H - tabH - cardH) / 2;
// The words arrive in the order they are said: a quote before who said it, a title before what it means.
const opening = body.split(" ").slice(0, 3).join(" ");
const at = beats(2, args.when, kind === "quote" ? [opening, title] : [title, opening]);
const [tAt, bAt] = kind === "quote" ? [at[1], at[0]] : [at[0], at[1]];
// The card itself.
const box = rect(0, top, W, cardH);
if (look === "outline") appear(path("card", { points: box, closed: 1, fill: "none", stroke: "ink", strokeWidth: 5, smooth: 0 }), T0, "draw", 18);
// A soft fill: the accent faint enough that the words read on it as they do on the page.
if (look === "filled") {
  path("card", { points: box, closed: 1, fill: "accent", stroke: "none", opacity: 0 });
  key("card", "opacity", T0, 0);
  key("card", "opacity", T0 + 12, 0.12, "smooth");
}
if (look === "tab") {
  appear(path("card", { points: box, closed: 1, fill: "none", stroke: "accent", strokeWidth: 5 }), T0, "draw", 18);
}
if (look === "bar") appear(path("card", { points: [L * 0.15, top, L * 0.15, top + cardH], stroke: "accent", strokeWidth: L * 0.22 }), T0, "draw", 14);
let y = top + pad;
if (label) {
  if (look === "tab") {
    const tw = Math.min(W * 0.8, textWidth(label, headS) * 1.1 + L * 1.1);
    appear(path("tab", { points: rect(0, top - tabH, tw, tabH), closed: 1, fill: "accent", stroke: "none" }), T0 + 4, "fade", 10);
    appear(text("label", { x: L * 0.45, y: top - tabH / 2, text: label, size: headS, anchor: "start", color: "paper", weight: 800 }), T0 + 6, "fade", 10);
  } else {
    appear(text("label", { x: x0, y: y + headS * 0.5, text: label, size: headS, anchor: "start", color: "accent", weight: 800 }), T0 + 6, "fade", 10);
    y += head;
  }
}
if (kind === "quote") {
  appear(text("mark", { x: x0 - L * 0.1, y: y + L * 0.7, text: "“", size: L * 2.4, anchor: "start", color: "accent", weight: 800, opacity: 0.9 }), T0 + 4, "fade", 10);
  y += markH;
}
const drawTitle = (yy) => tLines.forEach((l, k) => {
  const id = text(`title${k}`, { x: x0, y: yy + tSize * 0.55 + k * tSize * 1.2, text: l, size: tSize, anchor: "start", color: kind === "quote" ? "ink" : "accent", weight: kind === "quote" ? 600 : 800 });
  appear(id, tAt + k * 4, kind === "number" ? "pop" : "fade", 12);
});
const drawBody = (yy, from) => bLines.forEach((l, k) => appear(text(`text${k}`, { x: x0, y: yy + bSize * 0.6 + k * bSize * 1.3, text: l, size: bSize, anchor: "start", color: "ink", weight: kind === "quote" ? 600 : 400 }), from + k * 4, "fade", 12));
if (kind === "quote") {
  drawBody(y, bAt);
  y += bH + L * 0.4;
  drawTitle(y);
} else {
  drawTitle(y);
  // A number counts up to itself, keeping what is written round it.
  if (numeric && tLines.length === 1) {
    const m = /^([^\d−-]*)([−-]?)([\d.,]+)(.*)$/.exec(title);
    const target = Number(m[3].replace(/,/g, ""));
    const dec = (m[3].split(".")[1] || "").length;
    const fmt = (v) => m[1] + m[2] + v.toFixed(dec).replace(/\B(?=(\d{3})+(?!\d))/g, m[3].includes(",") ? "," : "") + m[4];
    if (Number.isFinite(target)) anim("title0", "text", tAt, tAt + 30, (t) => fmt(target * (1 - Math.pow(1 - t, 3))), 2);
  }
  y += tH + L * 0.3;
  // A rule is underlined as it lands.
  if (kind === "rule") appear(path("under", { points: [x0, y - L * 0.15, x0 + Math.min(inner, Math.max(...tLines.map((l) => textWidth(l, tSize)))), y - L * 0.15], stroke: "accent", strokeWidth: 6 }), tAt + 8, "draw", 14);
  y += L * 0.3;
  drawBody(y, bAt);
}

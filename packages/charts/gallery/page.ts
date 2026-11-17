import { renderSvg, type Scene, THEMES } from "../src/index";

// The gallery page: each chart drawn once as SVG text, coloured by CSS variables, so the one
// picture wears the light and the dark theme. A few lines of script read each scene's hover
// stops and draw the crosshair and tooltip; without script the pictures are all still there.

export type Card = {
	title: string;
	note: string;
	scene: Scene;
	/** How many of the grid's twelve columns the card takes. */
	span?: number;
};

export type Section = { title: string; lead: string; cards: readonly Card[] };

const tokens = (theme: Readonly<Record<string, string>>) =>
	Object.entries(theme)
		.map(([name, value]) => `${name}: ${value};`)
		.join(" ");

const safe = (text: string) =>
	text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

const STYLE = `
:root { ${tokens(THEMES.light)} --page: #fafafa; --card: #ffffff; --edge: #e4e4e7;
  --dd-font: ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif; color-scheme: light; }
:root[data-theme="dark"] { ${tokens(THEMES.dark)} --page: #09090b; --card: #18181b; --edge: #27272a; color-scheme: dark; }
@media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) { ${tokens(THEMES.dark)} --page: #09090b; --card: #18181b; --edge: #27272a; color-scheme: dark; } }
* { box-sizing: border-box; }
body { margin: 0; background: var(--page); color: var(--dd-ink); font-family: var(--dd-font); -webkit-font-smoothing: antialiased; }
main { max-width: 1240px; margin: 0 auto; padding: 56px 24px 96px; }
header.top { display: flex; align-items: flex-end; justify-content: space-between; gap: 24px; margin-bottom: 8px; }
h1 { font-size: 34px; line-height: 1.1; letter-spacing: -0.02em; margin: 0; font-weight: 650; }
p.lead { font-size: 16px; line-height: 1.55; color: var(--dd-muted); max-width: 64ch; margin: 12px 0 0; }
button.theme { font: inherit; font-size: 13px; color: var(--dd-ink); background: var(--card); border: 1px solid var(--edge); border-radius: 8px; padding: 7px 12px; cursor: pointer; white-space: nowrap; }
section { margin-top: 56px; }
h2 { font-size: 20px; letter-spacing: -0.01em; margin: 0; font-weight: 650; }
section > p { font-size: 14px; line-height: 1.55; color: var(--dd-muted); max-width: 72ch; margin: 6px 0 20px; }
.grid { display: grid; grid-template-columns: repeat(12, minmax(0, 1fr)); gap: 16px; }
.card { grid-column: span var(--span, 6); background: var(--card); border: 1px solid var(--edge); border-radius: 12px; padding: 20px 20px 14px; min-width: 0; }
.card figure { margin: 0; position: relative; }
.card svg { display: block; width: 100%; height: auto; overflow: visible; }
.card figcaption { margin-top: 12px; padding-top: 10px; border-top: 1px solid var(--edge); font-size: 12.5px; line-height: 1.5; color: var(--dd-muted); }
.card figcaption b { color: var(--dd-ink); font-weight: 600; }
.tip { position: absolute; pointer-events: none; background: var(--card); border: 1px solid var(--edge); border-radius: 8px; padding: 8px 10px; font-size: 12px; line-height: 1.5; box-shadow: 0 8px 24px -8px rgb(0 0 0 / 0.25); white-space: nowrap; font-variant-numeric: tabular-nums; z-index: 2; }
.tip .t { font-weight: 600; margin-bottom: 2px; } .tip .t i { font-style: normal; font-weight: 400; color: var(--dd-muted); }
.tip .r { display: flex; align-items: center; gap: 6px; } .tip .r span.v { margin-left: auto; padding-left: 14px; font-weight: 600; }
.tip .r span.a { color: var(--dd-muted); padding-left: 8px; } .tip .sw { width: 8px; height: 8px; border-radius: 2px; flex: none; }
@media (max-width: 860px) { .card { grid-column: span 12; } main { padding: 32px 16px 64px; } h1 { font-size: 26px; } }
`;

const SCRIPT = `
const paint = (p) => (p.startsWith("--") ? "var(" + p + ")" : p);
const NS = "http://www.w3.org/2000/svg";
const make = (name, attrs) => { const el = document.createElementNS(NS, name); for (const k in attrs) el.setAttribute(k, attrs[k]); return el; };
for (const figure of document.querySelectorAll("figure[data-hover]")) {
  const hover = JSON.parse(figure.dataset.hover), plot = JSON.parse(figure.dataset.plot);
  const svg = figure.querySelector("svg"), layer = make("g", { "pointer-events": "none" });
  svg.append(layer);
  const tip = document.createElement("div"); tip.className = "tip"; tip.hidden = true; figure.append(tip);
  const clear = () => { layer.replaceChildren(); tip.hidden = true; };
  const nearest = (x, y) => hover.stops.reduce((best, stop) => {
    const d = hover.snap === "x" ? Math.abs(stop.x - x) : hover.snap === "y" ? Math.abs(stop.y - y) : Math.hypot(stop.x - x, stop.y - y);
    return d < best.d ? { d, stop } : best; }, { d: Infinity, stop: null }).stop;
  svg.addEventListener("pointerleave", clear);
  svg.addEventListener("pointermove", (event) => {
    const box = svg.getBoundingClientRect(), scale = svg.viewBox.baseVal.width / box.width;
    const x = (event.clientX - box.left) * scale, y = (event.clientY - box.top) * scale;
    const stop = nearest(x, y);
    if (!stop || stop.items.length === 0) return clear();
    layer.replaceChildren();
    if (stop.band) layer.append(make("rect", { x: stop.band.x, y: stop.band.y, width: stop.band.width, height: stop.band.height, fill: "var(--dd-ink)", opacity: 0.06, rx: 3 }));
    else if (hover.snap === "x") layer.append(make("line", { x1: stop.x, x2: stop.x, y1: plot.y, y2: plot.y + plot.height, stroke: "var(--dd-muted)", "stroke-width": 1, "shape-rendering": "crispEdges" }));
    if (!stop.band) for (const item of stop.items) layer.append(make("circle", { cx: item.x, cy: item.y, r: 4, fill: paint(item.color), stroke: "var(--dd-surface)", "stroke-width": 2 }));
    tip.innerHTML = '<div class="t">' + stop.title + (stop.note ? " <i>· " + stop.note + "</i>" : "") + "</div>" + stop.items.map((item) =>
      '<div class="r"><span class="sw" style="background:' + paint(item.color) + '"></span>' + item.label + '<span class="v">' + item.value + "</span>" + (item.aside ? '<span class="a">' + item.aside + "</span>" : "") + "</div>").join("");
    tip.hidden = false;
    const left = stop.x / scale, wide = tip.offsetWidth, room = box.width;
    tip.style.left = (left + 14 + wide > room ? left - 14 - wide : left + 14) + "px";
    tip.style.top = Math.max(0, Math.min(y / scale - 20, box.height - tip.offsetHeight)) + "px";
  });
}
document.querySelector("button.theme").addEventListener("click", () => {
  const root = document.documentElement, dark = root.dataset.theme ? root.dataset.theme === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
  root.dataset.theme = dark ? "light" : "dark";
});
`;

function cardHtml(card: Card, id: string): string {
	const hover =
		card.scene.hover === undefined
			? ""
			: ` data-hover="${safe(JSON.stringify(card.scene.hover)).replaceAll('"', "&quot;")}" data-plot="${safe(JSON.stringify(card.scene.plot)).replaceAll('"', "&quot;")}"`;
	return `<div class="card" style="--span: ${String(card.span ?? 6)}"><figure${hover}>${renderSvg(card.scene, { id })}<figcaption><b>${safe(card.title)}.</b> ${safe(card.note)}</figcaption></figure></div>`;
}

/** The whole page as HTML text. */
export function page(
	head: { title: string; lead: string; theme?: "light" | "dark" },
	sections: readonly Section[],
): string {
	const body = sections
		.map(
			(section, s) =>
				`<section><h2>${safe(section.title)}</h2><p>${safe(section.lead)}</p><div class="grid">${section.cards
					.map((card, c) => cardHtml(card, `c${String(s)}-${String(c)}`))
					.join("")}</div></section>`,
		)
		.join("");
	const theme = head.theme === undefined ? "" : ` data-theme="${head.theme}"`;
	return `<!doctype html><html lang="en"${theme}><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${safe(head.title)}</title><style>${STYLE}</style></head><body><main><header class="top"><div><h1>${safe(head.title)}</h1><p class="lead">${safe(head.lead)}</p></div><button class="theme" type="button">Light / dark</button></header>${body}</main><script>${SCRIPT}</script></body></html>`;
}

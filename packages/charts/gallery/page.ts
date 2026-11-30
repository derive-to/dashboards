import {
	type Env,
	litNodes,
	nearestStop,
	paintCss,
	renderNodes,
	renderSvg,
	type Scene,
	THEMES,
	tableMeasure,
} from "../src/index";
import {
	bandHolds,
	boxAround,
	boxesAround,
	boxHolds,
	coveredReading,
	farOf,
	heldStop,
	itemCovering,
	nearestBy,
	outlineHolds,
	searchOf,
	shapeHolds,
} from "../src/scene/nearest";
import { TINT_WORDS_RULE } from "../src/scene/tint";
import { anchorOf, CLEAR, GAP as TIP_GAP, TIP_SOURCE, UNDER } from "../src/scene/tip";

// The gallery page: each chart drawn once as SVG text, coloured by CSS variables, so the one
// picture wears the light and the dark theme. What lights at each hover stop is drawn into the
// picture too, hidden; a few lines of script show the stop nearest the pointer and its tooltip,
// each by the library's own rule (`nearestStop`, `tipPlace`), carried in the page as source.
// Without script the pictures are all still there. On a phone a card keeps its picture at the
// width it was drawn for and scrolls across, so its words stay their size.

/** One chart on the page: what the card says of it, its room, and the chart for that room. */
type Card = {
	title: string;
	note: string;
	/** How many of the grid's twelve columns the card takes, and how tall its chart is. */
	span: number;
	height: number;
	draw: (env: Env) => Scene;
};

export type Section = { title: string; lead: string; cards: readonly Card[] };

/** The page is 1240 wide with a 12-column grid, 16 between cards and 20 inside each. */
const PAGE = 1240 - 48;
const GAP = 16;
const PAD = 40;

/** The room a chart has in a card that spans some of the grid's columns. */
export const roomOf = (card: Card): Env => ({
	width: Math.floor(((PAGE - 11 * GAP) / 12) * card.span + (card.span - 1) * GAP - PAD),
	height: card.height,
	measure: tableMeasure,
	locale: "en-US",
});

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
.card figure { margin: 0; }
.card .pic { position: relative; }
.card svg { display: block; width: 100%; height: auto; overflow: visible; }
.card figcaption { margin-top: 12px; padding-top: 10px; border-top: 1px solid var(--edge); font-size: 12.5px; line-height: 1.5; color: var(--dd-muted); }
.card figcaption b { color: var(--dd-ink); font-weight: 600; }
.tip { position: absolute; pointer-events: none; background: var(--card); border: 1px solid var(--edge); border-radius: 8px; padding: 8px 10px; font-size: 12px; line-height: 1.5; box-shadow: 0 8px 24px -8px rgb(0 0 0 / 0.25); white-space: nowrap; font-variant-numeric: tabular-nums; z-index: 2; }
.tip .t { font-weight: 600; margin-bottom: 2px; } .tip .t i { font-style: normal; font-weight: 400; color: var(--dd-muted); }
.tip .r { display: flex; align-items: center; gap: 6px; } .tip .r span.v { margin-left: auto; padding-left: 14px; font-weight: 600; }
.tip .r span.a { color: var(--dd-muted); padding-left: 8px; } .tip .sw { width: 8px; height: 8px; border-radius: 2px; flex: none; }
@media (max-width: 860px) { .card { grid-column: span 12; } main { padding: 32px 16px 64px; } h1 { font-size: 26px; } }
@media (max-width: 860px) { .card .pic { overflow-x: auto; overscroll-behavior-x: contain; } .card svg { min-width: var(--drawn); } }
${TINT_WORDS_RULE}
`;

const SCRIPT = `
${itemCovering.toString()}
${boxHolds.toString()}
${outlineHolds.toString()}
${bandHolds.toString()}
${shapeHolds.toString()}
${coveredReading.toString()}
${farOf.toString()}
const SEARCHES = new WeakMap();
${boxAround.toString()}
${boxesAround.toString()}
${searchOf.toString()}
${nearestBy.toString()}
${heldStop.toString()}
${nearestStop.toString()}
const paint = ${paintCss.toString()};
const CLEAR = ${String(CLEAR)}, GAP = ${String(TIP_GAP)}, UNDER = ${String(UNDER)};
${TIP_SOURCE.map((source) => source.toString()).join("\n")}
const safe = (text) => String(text).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
for (const figure of document.querySelectorAll("figure[data-hover]")) {
  const hover = JSON.parse(figure.dataset.hover), anchors = JSON.parse(figure.dataset.anchors);
  const svg = figure.querySelector("svg"), layer = svg.querySelector("g.lit");
  const tip = document.createElement("div"); tip.className = "tip"; tip.hidden = true; figure.querySelector(".pic").append(tip);
  const clear = () => { for (const lit of layer.children) lit.setAttribute("display", "none"); tip.hidden = true; };
  svg.addEventListener("pointerleave", clear);
  svg.addEventListener("pointermove", (event) => {
    const box = svg.getBoundingClientRect(), scale = svg.viewBox.baseVal.width / box.width;
    const x = (event.clientX - box.left) * scale, y = (event.clientY - box.top) * scale;
    const stop = nearestStop(hover, x, y);
    if (!stop || stop.items.length === 0) return clear();
    for (const lit of layer.children) lit.setAttribute("display", lit.dataset.stop === String(hover.stops.indexOf(stop)) ? "inline" : "none");
    tip.innerHTML = '<div class="t">' + safe(stop.title) + (stop.note ? " <i>· " + safe(stop.note) + "</i>" : "") + "</div>" + stop.items.map((item) =>
      '<div class="r"><span class="sw" style="background:' + paint(item.color) + '"></span>' + safe(item.label) + '<span class="v">' + safe(item.value) + "</span>" + (item.aside ? '<span class="a">' + safe(item.aside) + "</span>" : "") + "</div>").join("");
    tip.hidden = false;
    const view = svg.viewBox.baseVal;
    const place = tipPlace(pointed(anchors[hover.stops.indexOf(stop)], { x }), { width: tip.offsetWidth * scale, height: tip.offsetHeight * scale }, { width: view.width, height: view.height });
    tip.style.left = place.left / scale + "px";
    tip.style.top = place.top / scale + "px";
  });
}
document.querySelector("button.theme").addEventListener("click", () => {
  const root = document.documentElement, dark = root.dataset.theme ? root.dataset.theme === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
  root.dataset.theme = dark ? "light" : "dark";
});
`;

/** What lights at each of a scene's stops, each in a hidden group the script shows by its place. */
function litLayer(scene: Scene): string {
	const groups = (scene.hover?.stops ?? []).map(
		(stop, i) =>
			`<g data-stop="${String(i)}" display="none">${renderNodes(litNodes(scene, stop))}</g>`,
	);
	return `<g class="lit" pointer-events="none">${groups.join("")}</g>`;
}

function cardHtml(card: Card, id: string): string {
	const scene = card.draw(roomOf(card));
	// A number written to `places` decimals, when given: the page has no use for more.
	const quoted = (value: unknown, places?: number) =>
		safe(
			JSON.stringify(value, (_key, said: unknown) =>
				places !== undefined && typeof said === "number" ? Number(said.toFixed(places)) : said,
			),
		).replaceAll('"', "&quot;");
	// Where each stop's tooltip is anchored, worked out here once: the page only moves a ranked
	// bar's along its row to the pointer.
	const { hover: found } = scene;
	const anchors = found === undefined ? [] : found.stops.map((stop) => anchorOf(found, stop));
	const hover =
		found === undefined
			? ""
			: ` data-hover="${quoted(found)}" data-anchors="${quoted(anchors, 2)}"`;
	const svg = renderSvg(scene, { id }).replace(/<\/svg>$/u, `${litLayer(scene)}</svg>`);
	return `<div class="card" style="--span: ${String(card.span)}"><figure${hover}><div class="pic" style="--drawn: ${String(scene.width)}px">${svg}</div><figcaption><b>${safe(card.title)}.</b> ${safe(card.note)}</figcaption></figure></div>`;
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

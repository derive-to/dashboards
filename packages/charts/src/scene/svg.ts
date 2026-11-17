import { type Attrs, attrs, escapeText, round, stamp } from "./markup";
import type {
	Box,
	CircleNode,
	Corners,
	Fade,
	Fill,
	LineNode,
	Paint,
	PathNode,
	RectNode,
	Scene,
	SceneNode,
	TextNode,
} from "./types";

// A scene as SVG text. It needs no DOM, so the same picture is made on a server (an email, a
// file, a page before its script runs) as in a browser. With a theme, every token is written as
// its colour and the picture stands alone; without, tokens are CSS variables the page resolves.

export type SvgOptions = {
	/** A prefix for the ids the picture defines; unique on its page. */
	id?: string;
	/** A colour for each token, for a picture with no stylesheet. */
	theme?: Readonly<Record<string, string>>;
	/** The font family; the page's `--dd-font` by default. */
	font?: string;
};

/** The page's own font when the page styles the picture; a system face when it stands alone. */
const PAGE_FONT = "var(--dd-font, system-ui, sans-serif)";
const OWN_FONT = "system-ui, -apple-system, 'Segoe UI', sans-serif";

type Context = {
	paint: (paint: Paint) => string;
	fill: (fill: Fill | undefined) => string | undefined;
	clip: (box: Box | undefined) => string | undefined;
};

const isFade = (fill: Fill | undefined): fill is Fade => typeof fill === "object";

/** Every node of a scene, groups and their children alike. */
const flat = (nodes: readonly SceneNode[]): SceneNode[] =>
	nodes.flatMap((node) => (node.kind === "group" ? [node, ...flat(node.children)] : [node]));

/** The distinct values some nodes hold, each with an id. */
function ids(values: readonly unknown[], prefix: string): Map<string, string> {
	const keys = [...new Set(values.map((value) => JSON.stringify(value)))];
	return new Map(keys.map((key, i) => [key, `${prefix}${String(i)}`]));
}

/** The picture as SVG text. */
export function renderSvg(scene: Scene, options: SvgOptions = {}): string {
	const all = flat(scene.nodes);
	const id = options.id ?? `dd-${stamp(JSON.stringify(scene.nodes))}`;
	const fades = ids(
		all.flatMap((n) => ("fill" in n && isFade(n.fill) ? [n.fill] : [])),
		`${id}-f`,
	);
	const clips = ids(
		all.flatMap((n) => (n.kind === "group" && n.clip !== undefined ? [n.clip] : [])),
		`${id}-c`,
	);
	const paint = (p: Paint) => (p.startsWith("--") ? (options.theme?.[p] ?? `var(${p})`) : p);
	const context: Context = {
		paint,
		fill: (fill) => {
			if (isFade(fill)) return `url(#${fades.get(JSON.stringify(fill)) ?? ""})`;
			return fill === undefined ? undefined : paint(fill);
		},
		clip: (box) =>
			box === undefined ? undefined : `url(#${clips.get(JSON.stringify(box)) ?? ""})`,
	};
	const root = attrs({
		xmlns: "http://www.w3.org/2000/svg",
		viewBox: `0 0 ${round(scene.width)} ${round(scene.height)}`,
		width: scene.width,
		height: scene.height,
		role: "img",
		"aria-label": scene.summary,
		"font-family": options.font ?? (options.theme === undefined ? PAGE_FONT : OWN_FONT),
		style: "font-variant-numeric: tabular-nums",
	});
	const body = scene.nodes.map((node) => nodeSvg(node, context)).join("");
	return `<svg${root}>${defs(fades, clips, paint)}${body}</svg>`;
}

/** The fades and clip boxes the picture refers to. */
function defs(
	fades: ReadonlyMap<string, string>,
	clips: ReadonlyMap<string, string>,
	paint: (p: Paint) => string,
): string {
	const stop = (color: string, at: number, opacity: number) =>
		`<stop${attrs({ offset: at, "stop-color": color, "stop-opacity": opacity })}/>`;
	const gradients = [...fades].map(([key, id]) => {
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the key is a Fade's own JSON
		const fade = JSON.parse(key) as Fade;
		const color = paint(fade.fade);
		return `<linearGradient${attrs({ id, x1: 0, y1: 0, x2: 0, y2: 1 })}>${stop(color, 0, fade.from)}${stop(color, 1, fade.to)}</linearGradient>`;
	});
	const boxes = [...clips].map(([key, id]) => {
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the key is a Box's own JSON
		const box = JSON.parse(key) as Box;
		return `<clipPath${attrs({ id })}><rect${attrs({ ...box })}/></clipPath>`;
	});
	const all = [...gradients, ...boxes];
	return all.length === 0 ? "" : `<defs>${all.join("")}</defs>`;
}

const shared = (node: SceneNode): Attrs => ({
	opacity: node.opacity,
	"data-part": node.part,
	"data-key": node.key,
});

function nodeSvg(node: SceneNode, context: Context): string {
	switch (node.kind) {
		case "group": {
			const children = node.children.map((child) => nodeSvg(child, context)).join("");
			return `<g${attrs({ ...shared(node), "clip-path": context.clip(node.clip) })}>${children}</g>`;
		}
		case "rect":
			return rectSvg(node, context);
		case "path":
			return pathSvg(node, context);
		case "circle":
			return circleSvg(node, context);
		case "line":
			return lineSvg(node, context);
		case "text":
			return textSvg(node, context);
	}
}

function pathSvg(node: PathNode, context: Context): string {
	return `<path${attrs({
		...shared(node),
		d: node.d,
		fill: context.fill(node.fill) ?? "none",
		"fill-opacity": node.fillOpacity,
		...stroke(node, context),
		"stroke-linejoin": "round",
		"stroke-linecap": "round",
	})}/>`;
}

function circleSvg(node: CircleNode, context: Context): string {
	return `<circle${attrs({
		...shared(node),
		cx: node.cx,
		cy: node.cy,
		r: node.r,
		fill: context.fill(node.fill) ?? "none",
		...stroke(node, context),
	})}/>`;
}

function lineSvg(node: LineNode, context: Context): string {
	// A level or upright rule is drawn on whole pixels, so a hairline stays one.
	const straight = node.x1 === node.x2 || node.y1 === node.y2;
	return `<line${attrs({
		...shared(node),
		x1: node.x1,
		y1: node.y1,
		x2: node.x2,
		y2: node.y2,
		...stroke(node, context),
		"shape-rendering": straight ? "crispEdges" : undefined,
	})}/>`;
}

type Stroked = { stroke?: Paint; strokeWidth?: number; dash?: string };

const stroke = (node: Stroked, context: Context): Attrs => ({
	stroke: node.stroke === undefined ? undefined : context.paint(node.stroke),
	"stroke-width": node.stroke === undefined ? undefined : (node.strokeWidth ?? 1),
	"stroke-dasharray": node.dash,
});

function rectSvg(node: RectNode, context: Context): string {
	const paint = { fill: context.fill(node.fill), ...stroke(node, context) };
	if (typeof node.radius === "object")
		return `<path${attrs({ ...shared(node), d: cornered(node, node.radius), ...paint })}/>`;
	return `<rect${attrs({
		...shared(node),
		x: node.x,
		y: node.y,
		width: node.width,
		height: node.height,
		rx: node.radius,
		...paint,
	})}/>`;
}

/** A box with a radius per corner, as a path; no radius is more than half the box. */
function cornered(box: Box, radius: Corners): string {
	const most = Math.min(box.width, box.height) / 2;
	const fit = (r: number) => Math.max(0, Math.min(r, most));
	const [tl, tr, br, bl] = [fit(radius[0]), fit(radius[1]), fit(radius[2]), fit(radius[3])];
	const { x, y, width: w, height: h } = box;
	const arc = (r: number, dx: number, dy: number) =>
		`a${round(r)},${round(r)} 0 0 1 ${round(dx)},${round(dy)}`;
	return [
		`M${round(x + tl)},${round(y)}`,
		`h${round(w - tl - tr)}`,
		arc(tr, tr, tr),
		`v${round(h - tr - br)}`,
		arc(br, -br, br),
		`h${round(-(w - br - bl))}`,
		arc(bl, -bl, -bl),
		`v${round(-(h - bl - tl))}`,
		arc(tl, tl, -tl),
		"Z",
	].join("");
}

/** How far below `y` the baseline sits, in ems, so no renderer's own baseline rule is relied on. */
const DROP = { alphabetic: 0, middle: 0.35, hanging: 0.78 };

function textSvg(node: TextNode, context: Context): string {
	const halo = node.halo === true;
	return `<text${attrs({
		...shared(node),
		x: node.x,
		y: node.y + DROP[node.baseline ?? "alphabetic"] * node.size,
		"text-anchor": node.anchor,
		"font-size": node.size,
		"font-weight": node.weight,
		fill: context.paint(node.fill),
		stroke: halo ? context.paint("--dd-surface") : undefined,
		"stroke-width": halo ? 3 : undefined,
		"stroke-linejoin": halo ? "round" : undefined,
		"paint-order": halo ? "stroke" : undefined,
	})}>${runsSvg(node, context)}</text>`;
}

/** The text's parts as spans, the browser setting each after the last; or the text itself. */
function runsSvg(node: TextNode, context: Context): string {
	if (node.runs === undefined) return escapeText(node.text);
	return node.runs
		.map((run) => {
			const fill = run.fill === undefined ? undefined : context.paint(run.fill);
			return `<tspan${attrs({ fill, "font-weight": run.weight })}>${escapeText(run.text)}</tspan>`;
		})
		.join("");
}

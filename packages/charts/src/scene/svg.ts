import { checkSize, keysOf, knownKeys } from "../data/clean";
import { defs, ids } from "./defs";
import { type Attrs, attrs, escapeText, pathRound, round, stamp } from "./markup";
import { paintCss, SURFACE } from "./paint";
import { pictureAllowed } from "./picture";
import { isTint, tintCss, tintPaint, wordsOn } from "./tint";
import type {
	Blend,
	Box,
	CircleNode,
	Corners,
	Fade,
	Fill,
	ImageNode,
	LineNode,
	Paint,
	PathNode,
	RectNode,
	Scene,
	SceneNode,
	Stripe,
	TextNode,
} from "./types";

// A scene as SVG text. It needs no DOM, so the same picture is made on a server (an email, a
// file, a page before its script runs) as in a browser. With a theme, every token is written as
// its colour and the picture stands alone, on the theme's surface, painted behind it, so its
// words read on whatever page it lands on (a dark theme's near-white words on a white email);
// without, tokens are CSS variables the page resolves, and the page's own surface shows through.

export type SvgOptions = {
	/** Keep mark identities as data-key attributes. Defaults to true. */
	markKeys?: boolean;
	/** A prefix for the ids the picture defines; unique on its page. */
	id?: string;
	/** A colour for each token, for a picture with no stylesheet: the theme's surface is painted behind it. */
	theme?: Readonly<Record<string, string>>;
	/** The font family: the page's `--dd-font` by default, and the system's font in a picture given a `theme`. */
	font?: string;
};

/** The keys a picture is written with: any other is refused, with the one it most likely meant. */
const SVG = keysOf<SvgOptions>({ markKeys: true, id: true, theme: true, font: true });

/** The width of the surface ring behind a text that asks for a halo. */
const HALO = 3;

/** The page's own font when the page styles the picture; a system face when it stands alone. */
const PAGE_FONT = "var(--dd-font, system-ui, sans-serif)";
const OWN_FONT = "system-ui, -apple-system, 'Segoe UI', sans-serif";

type Context = {
	markKeys: boolean;
	/** The colour of each token, in a picture that stands alone. */
	theme?: Readonly<Record<string, string>>;
	/** The prefix of the ids the picture defines: a round picture's clip is named with it. */
	id: string;
	paint: (paint: Paint) => string;
	fill: (fill: Fill | undefined) => string | undefined;
	/** How strong a fill is laid where its colour is not worked out (a tint in a theme not written in hex). */
	fillOpacity: (fill: Fill | undefined) => number | undefined;
	clip: (box: Box | undefined) => string | undefined;
	/**
	 * The paint the group a mark is in writes for it (`groupPaint`): none outside such a group, or
	 * in one whose marks share none.
	 */
	inherited?: Attrs;
};

/** A fill written as a gradient the mark refers to by id: a fade or a blend. */
const isDefinedFill = (fill: Fill | undefined): fill is Fade | Blend | Stripe =>
	typeof fill === "object" && !isTint(fill);

/** Every node of a scene, groups and their children alike. */
const flat = (nodes: readonly SceneNode[]): SceneNode[] =>
	nodes.flatMap((node) => (node.kind === "group" ? [node, ...flat(node.children)] : [node]));

/**
 * Some nodes as SVG text, with the fades and clip boxes they refer to and no `<svg>` around
 * them: for a layer drawn over a picture, such as what lights at a hover stop.
 */
export function renderNodes(nodes: readonly SceneNode[], options: SvgOptions = {}): string {
	knownKeys(options, SVG);
	const all = flat(nodes);
	const fillDefs = all.flatMap((n) => ("fill" in n && isDefinedFill(n.fill) ? [n.fill] : []));
	const clipDefs = all.flatMap((n) => (n.kind === "group" && n.clip !== undefined ? [n.clip] : []));
	const id =
		options.id ??
		(fillDefs.length + clipDefs.length === 0 ? "dd" : `dd-${stamp(JSON.stringify(nodes))}`);
	const fades = ids(fillDefs, `${id}-f`);
	const clips = ids(clipDefs, `${id}-c`);
	const paint = (p: Paint) => paintCss(p, options.theme);
	const context: Context = {
		markKeys: options.markKeys !== false,
		...(options.theme === undefined ? {} : { theme: options.theme }),
		id,
		paint,
		fill: (fill) => {
			if (isDefinedFill(fill)) return `url(#${fades.get(JSON.stringify(fill)) ?? ""})`;
			if (isTint(fill)) return tintPaint(fill, paint, options.theme).fill;
			return fill === undefined ? undefined : paint(fill);
		},
		fillOpacity: (fill) =>
			isTint(fill) ? tintPaint(fill, paint, options.theme)["fill-opacity"] : undefined,
		clip: (box) =>
			box === undefined ? undefined : `url(#${clips.get(JSON.stringify(box)) ?? ""})`,
	};
	return `${defs(fades, clips, paint)}${nodes.map((node) => nodeSvg(node, context)).join("")}`;
}

/** The picture as SVG text. */
export function renderSvg(scene: Scene, options: SvgOptions = {}): string {
	checkSize(scene);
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
	return `<svg${root}>${surfaceOf(scene, options.theme)}${renderNodes(scene.nodes, options)}</svg>`;
}

/** The theme's surface behind a picture that stands alone; nothing behind one the page styles. */
const surfaceOf = (scene: Scene, theme: SvgOptions["theme"]) =>
	theme === undefined
		? ""
		: `<rect${attrs({ width: scene.width, height: scene.height, fill: paintCss(SURFACE, theme) })}/>`;

const shared = (node: SceneNode, context: Context): Attrs => ({
	opacity: node.opacity,
	"data-part": node.part,
	"data-key": context.markKeys ? node.key : undefined,
});

/**
 * The paint every child of a group of dots shares, each of its fill, its stroke and the stroke's
 * width that every one has alike: written once on the group, which its circles take as theirs,
 * so a swarm of hundreds of dots in one colour does not write that colour hundreds of times.
 * None for a group of other marks, or of one.
 */
function groupPaint(children: readonly SceneNode[], context: Context): Attrs {
	const circles = children.flatMap((child) => (child.kind === "circle" ? [child] : []));
	const [first, ...rest] = circles.map((circle) => circlePaint(circle, context));
	if (first === undefined || rest.length === 0 || circles.length < children.length) return {};
	return Object.fromEntries(
		Object.entries(first).filter(([name, value]) => rest.every((one) => one[name] === value)),
	);
}

function groupSvg(node: Extract<SceneNode, { kind: "group" }>, context: Context): string {
	const paint = groupPaint(node.children, context);
	const { inherited: _outer, ...outside } = context;
	const inner = Object.keys(paint).length === 0 ? outside : { ...outside, inherited: paint };
	const children = node.children.map((child) => nodeSvg(child, inner)).join("");
	const own = { ...shared(node, context), "clip-path": context.clip(node.clip), ...paint };
	return `<g${attrs(own)}>${children}</g>`;
}

function nodeSvg(node: SceneNode, context: Context): string {
	switch (node.kind) {
		case "group":
			return groupSvg(node, context);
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
		case "image":
			return imageSvg(node, context);
	}
}

/**
 * A picture, scaled to fill its box with its middle kept and what spills over cut off. A round
 * one is cut to a circle about its box's middle by a clip of its own, written beside it and
 * named for where it is, so two pictures at one place share one clip. A picture whose address
 * is not one a chart draws (`pictureAllowed`) is not written at all, whoever made the scene:
 * what is under it stands.
 */
function imageSvg(node: ImageNode, context: Context): string {
	if (!pictureAllowed(node.href)) return "";
	const picture = {
		...shared(node, context),
		href: node.href,
		x: node.x,
		y: node.y,
		width: node.width,
		height: node.height,
		preserveAspectRatio: "xMidYMid slice",
	};
	if (node.round === undefined) return `<image${attrs(picture)}/>`;
	const circle = { cx: node.x + node.width / 2, cy: node.y + node.height / 2, r: node.round };
	const id = `${context.id}-i${stamp(JSON.stringify(circle))}`;
	const clip = `<clipPath${attrs({ id })}><circle${attrs(circle)}/></clipPath>`;
	return `${clip}<image${attrs({ ...picture, "clip-path": `url(#${id})` })}/>`;
}

function pathSvg(node: PathNode, context: Context): string {
	return `<path${attrs({
		...shared(node, context),
		d: node.d,
		fill: context.fill(node.fill) ?? "none",
		"fill-opacity": context.fillOpacity(node.fill),
		...stroke(node, context),
		"stroke-linejoin": "round",
		"stroke-linecap": "round",
	})}/>`;
}

/** A circle's paint as written: its fill ("none" for none) and its stroke. */
const circlePaint = (node: CircleNode, context: Context): Attrs => ({
	fill: context.fill(node.fill) ?? "none",
	...stroke(node, context),
});

/** A circle, with the paint its group writes for it left out. */
function circleSvg(node: CircleNode, context: Context): string {
	const own = circlePaint(node, context);
	const { inherited } = context;
	const paint =
		inherited === undefined
			? own
			: Object.fromEntries(Object.entries(own).filter(([name]) => inherited[name] === undefined));
	return `<circle${attrs({
		...shared(node, context),
		cx: node.cx,
		cy: node.cy,
		r: node.r,
		...paint,
	})}/>`;
}

function lineSvg(node: LineNode, context: Context): string {
	// A level or upright rule is drawn on whole pixels, so a hairline stays one.
	const straight = node.x1 === node.x2 || node.y1 === node.y2;
	return `<line${attrs({
		...shared(node, context),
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
	const paint = {
		fill: context.fill(node.fill),
		"fill-opacity": context.fillOpacity(node.fill),
		...stroke(node, context),
	};
	if (typeof node.radius === "object")
		return `<path${attrs({ ...shared(node, context), d: cornered(node, node.radius), ...paint })}/>`;
	return `<rect${attrs({
		...shared(node, context),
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
		`a${pathRound(r)},${pathRound(r)} 0 0 1 ${pathRound(dx)},${pathRound(dy)}`;
	return [
		`M${pathRound(x + tl)},${pathRound(y)}`,
		`h${pathRound(w - tl - tr)}`,
		arc(tr, tr, tr),
		`v${pathRound(h - tr - br)}`,
		arc(br, -br, br),
		`h${pathRound(-(w - br - bl))}`,
		arc(bl, -bl, -bl),
		`v${pathRound(-(h - bl - tl))}`,
		arc(tl, tl, -tl),
		"Z",
	].join("");
}

/** How far below `y` the baseline sits, in ems, so no renderer's own baseline rule is relied on. */
const DROP = { alphabetic: 0, middle: 0.35, hanging: 0.78 };

/**
 * The colour of words on a tint (`TextNode.on`). In a theme that is given, white or dark worked
 * out here. On a page, the words keep their ink and say what they are on (`--dd-on`), and the
 * page's stylesheet turns them white or dark by that colour (`TINT_WORDS_RULE`).
 */
function wordsPaint(node: TextNode, context: Context): Attrs {
	const ink = context.paint(node.fill);
	if (node.on === undefined) return { fill: ink };
	if (context.theme !== undefined) return { fill: wordsOn(node.on, context.theme) ?? ink };
	return {
		fill: ink,
		"data-on": "tint",
		style: `--dd-on: ${tintCss(node.on, context.paint)}`,
	};
}

function textSvg(node: TextNode, context: Context): string {
	const halo = node.halo === true;
	return `<text${attrs({
		...shared(node, context),
		x: node.x,
		y: node.y + DROP[node.baseline ?? "alphabetic"] * node.size,
		"text-anchor": node.anchor,
		"font-size": node.size,
		"font-weight": node.weight,
		...wordsPaint(node, context),
		stroke: halo ? context.paint(SURFACE) : undefined,
		"stroke-width": halo ? HALO : undefined,
		"stroke-linejoin": halo ? "round" : undefined,
		"paint-order": halo ? "stroke" : undefined,
	})}>${titleSvg(node)}${runsSvg(node, context)}</text>`;
}

/** A cut text's whole, as its title: what a pointer resting on it reads. Nothing for a whole text. */
const titleSvg = (node: TextNode) =>
	node.full === undefined ? "" : `<title>${escapeText(node.full)}</title>`;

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

// A scene is a chart as plain data: every mark with its place, its colour and its text, and
// what a pointer finds where. A layout makes one from data and a size; a renderer draws it. No
// node holds a function, a class or a DOM node, so a scene is the same on a server and in a
// browser, can be compared in a test, and can be sent as JSON.

/**
 * A colour: a theme token (`--dd-ink`), which the page's CSS or a given theme resolves, or any
 * CSS colour. Marks name tokens, so one scene wears a light and a dark theme.
 */
export type Paint = string;

/** A fill that fades down from its colour: the wash under a single line. */
export type Fade = { fade: Paint; from: number; to: number };

export type Fill = Paint | Fade;

/** A box: its top-left corner and its size. */
export type Box = { x: number; y: number; width: number; height: number };

type Shared = {
	/** The mark's identity across layouts, so a renderer can move it instead of redrawing it. */
	key?: string;
	opacity?: number;
	/** What the mark is, for the host's CSS: `series`, `grid`, `label`. */
	part?: string;
};

/** Corner radii, clockwise from the top-left. */
export type Corners = readonly [number, number, number, number];

export type RectNode = Shared &
	Box & {
		kind: "rect";
		fill: Fill;
		radius?: number | Corners;
		stroke?: Paint;
		strokeWidth?: number;
		dash?: string;
	};

export type PathNode = Shared & {
	kind: "path";
	d: string;
	fill?: Fill;
	fillOpacity?: number;
	stroke?: Paint;
	strokeWidth?: number;
	dash?: string;
};

export type CircleNode = Shared & {
	kind: "circle";
	cx: number;
	cy: number;
	r: number;
	fill?: Paint;
	stroke?: Paint;
	strokeWidth?: number;
};

export type LineNode = Shared & {
	kind: "line";
	x1: number;
	y1: number;
	x2: number;
	y2: number;
	stroke: Paint;
	strokeWidth?: number;
	dash?: string;
};

export type TextNode = Shared & {
	kind: "text";
	x: number;
	y: number;
	text: string;
	size: number;
	fill: Paint;
	anchor?: "start" | "middle" | "end";
	/** Where `y` is on the text: its baseline, its middle or its top. */
	baseline?: "alphabetic" | "middle" | "hanging";
	weight?: number;
	/** A ring of the surface colour behind the text, so it reads over a line. */
	halo?: boolean;
	/**
	 * The text in parts, each with its own colour or weight, set one after another: a name and
	 * its value. `text` is the whole of it.
	 */
	runs?: readonly TextRun[];
};

export type TextRun = { text: string; fill?: Paint; weight?: number };

export type GroupNode = Shared & {
	kind: "group";
	children: readonly SceneNode[];
	/** Children are cut to this box. */
	clip?: Box;
};

export type SceneNode = RectNode | PathNode | CircleNode | LineNode | TextNode | GroupNode;

/** One series' value at a hover stop: what a tooltip row says, and where its dot sits. */
export type HoverItem = {
	key: string;
	label: string;
	value: string;
	color: Paint;
	x: number;
	y: number;
	/** A second, quieter value: the comparison period's, or a share. */
	aside?: string;
};

/** A place a pointer snaps to: its title, its series values, and the band it lights. */
export type HoverStop = {
	x: number;
	y: number;
	title: string;
	/** Said beside the title: "so far" on a period still running. */
	note?: string;
	items: readonly HoverItem[];
	band?: Box;
};

/**
 * What a pointer finds: stops along x (a crosshair), along y (ranked bars), or the nearest in
 * both (a scatter).
 */
export type Hover = { snap: "x" | "y" | "nearest"; stops: readonly HoverStop[] };

export type Scene = {
	width: number;
	height: number;
	/** The plot's box, inside the axes. */
	plot: Box;
	/** What the picture shows, in a sentence, for a reader who cannot see it. */
	summary: string;
	nodes: readonly SceneNode[];
	hover?: Hover;
};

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

/**
 * A fill that runs from one colour to another along a line, in the picture's own coordinates:
 * a loom's ribbon, from its sender's colour to its receiver's.
 */
export type Blend = {
	blend: readonly [Paint, Paint];
	from: readonly [x: number, y: number];
	to: readonly [x: number, y: number];
};

/**
 * A colour laid on the surface at a strength from 0 (the bare surface) to 1 (the colour itself),
 * mixed evenly, so equal steps of strength look like equal steps of shade on a light surface and
 * a dark one (`scene/tint.ts`): a mark shaded by its value.
 */
export type TintFill = { tint: Paint; strength: number };

/** An incomplete interval, striped in its own colour over the surface. */
export type Stripe = { stripe: Paint };
export type Fill = Paint | Fade | Blend | TintFill | Stripe;

/** A box: its top-left corner and its size. */
export type Box = { x: number; y: number; width: number; height: number };

/**
 * What a mark is, for the host's CSS and for a test. One vocabulary across every kind, so "all
 * bars" or "all names" can be styled at once: a kind takes a name from here and adds none. A
 * label at a line's end is one text that holds a series' name and its last value together (so
 * the two move as one when labels are spread apart): it is an `end-label`, not a `name` and a
 * `value`.
 */
export type Part =
	// The chart's own words and chrome.
	| "header"
	| "legend"
	| "more"
	| "grid"
	| "tick"
	| "zero"
	| "axis-name"
	| "column"
	| "reference"
	| "event"
	| "guide"
	// Marks: a series' group and what it is made of, bars and bands, cells, dots and what joins them.
	| "series"
	| "line"
	| "wash"
	| "before"
	| "dot"
	| "end"
	| "from"
	| "to"
	| "link"
	| "leader"
	| "bar"
	| "lost"
	| "against"
	| "join"
	| "band"
	| "edge"
	| "settled"
	| "open"
	| "cell"
	| "best"
	/** The hair of the surface inside the best cell's outline, which lets it read on a deep cell. */
	| "best-hair"
	// Words beside marks.
	| "name"
	| "value"
	| "size"
	| "change"
	| "share"
	| "rate"
	| "leak"
	| "end-label";

type Shared = {
	/** What the mark is of, as the data names it: a row's, a series' or a cell's key. Every mark of one thing carries it (a row's name and its bar), and so does its hover stop. */
	key?: string;
	opacity?: number;
	part?: Part;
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
	 * The tint the text is written on (a shaded cell's): it is then white or dark, whichever
	 * reads better on that tint's colour, and `fill` only where that cannot be told.
	 */
	on?: TintFill;
	/**
	 * The text in parts, each with its own colour or weight, set one after another: a name and
	 * its value. `text` is the whole of it.
	 */
	runs?: readonly TextRun[];
	/**
	 * The whole text, when `text` is cut to fit its room ("A very long category n…"): written as
	 * the text's `<title>`, so a pointer resting on a cut name reads all of it. Left out when the
	 * text is whole.
	 */
	full?: string;
};

export type TextRun = { text: string; fill?: Paint; weight?: number };

export type GroupNode = Shared & {
	kind: "group";
	children: readonly SceneNode[];
	/** Children are cut to this box. */
	clip?: Box;
};

/**
 * A picture as a mark: a logo or a face, scaled to fill its box. Only an address that starts
 * `https:` or `data:image/` is ever drawn (`pictureAllowed`); a kind draws a picture over a mark
 * that stands without it, so one that does not load leaves that mark.
 */
export type ImageNode = Shared & {
	kind: "image";
	href: string;
	x: number;
	y: number;
	width: number;
	height: number;
	/** Cut to a circle of this radius about its middle. */
	round?: number;
};

export type SceneNode =
	| RectNode
	| PathNode
	| CircleNode
	| LineNode
	| TextNode
	| GroupNode
	| ImageNode;

/** One value at a hover stop: what a tooltip row says, and where its dot sits. */
export type HoverItem = {
	/**
	 * What the value is of, the same in every stop: a series' key over time, else what is
	 * measured (`value`, `from`, `x`). Items with one key make one column of a table.
	 */
	key: string;
	label: string;
	value: string;
	color: Paint;
	x: number;
	y: number;
	/**
	 * The painted rectangle of the bar this value is drawn as (a column, a segment of a stack, a
	 * histogram's bin, a part, a cell), or of a merged column it is part of: a pointer inside it
	 * means this value, and a tooltip keeps clear of it.
	 */
	bounds?: Box;
	/** The radius of the mark the value is drawn as, when it is a dot larger than a lit one. */
	r?: number;
	/** A second, quieter text beside the value: the comparison period's, what it is read against, a share, a running total, a change in points. */
	aside?: string;
	/**
	 * Set on an item that says what its stop is rather than giving it a value (a swarm point's
	 * group): it is a column of the table and is read with its stop, but a key never steps to it
	 * and a click never selects it, as it is no value of its own.
	 */
	describes?: true;
};

/** A place a pointer snaps to: its title, its series values, and the band it lights. */
export type HoverStop = {
	/** This mark combines source rows and cannot open a single row. */
	combined?: true;
	/** For a two-dimensional table, the row and column this stop describes. */
	cell?: readonly [row: number, column: number];
	/** What the stop is about, as the data names it: a row's key, a bucket's name. */
	key: string;
	x: number;
	y: number;
	title: string;
	/**
	 * Said beside the title, in the tooltip, the table and what a screen reader hears: "so far"
	 * on a period still running, "part of the period" on one the data starts part of the way
	 * into, a stacked row's total ("Total 2,690").
	 */
	note?: string;
	items: readonly HoverItem[];
	/**
	 * The keys of the table's columns that apply to this stop, when some do not: a flow's first
	 * node has no source to have a share of, and a path no share of all. A screen reader is read
	 * only these, and the table leaves the others blank. Left out, every column applies, and one
	 * the stop has no item for is said to have no value (a stack's part a row lacks).
	 */
	applies?: readonly string[];
	/**
	 * In a chart that isolates (`Hover.isolate`): the keys of the marks that stand at full
	 * strength with this stop, when they are more than its own. A ring's piece names its ribbons,
	 * so pointing at a plan shows all that leaves and reaches it; a ribbon names its two pieces.
	 * Left out, the marks whose key is the stop's own.
	 */
	alone?: readonly string[];
	/**
	 * Why the stop has no value in a column that does not apply to it, by the column's key, as the
	 * table writes it there: a flow's start has "no source", and a share of a node known only to
	 * be at least its value is "not known". A column that does not apply with none is blank.
	 */
	reasons?: Readonly<Record<string, string>>;
	/** Stop indices in the same merged time column, end exclusive. */
	span?: readonly [number, number];
	/**
	 * The box the stop lights, and the place it stands for: a pointer inside it finds this stop
	 * before any stop whose centre is nearer (a large cell beside a small one).
	 */
	band?: Box;
	/**
	 * The band is one mark among many shaded by their values (a calendar's day): held, it is drawn
	 * round, as a grid's cell is, since one a little stronger than its neighbours is not found.
	 */
	shaded?: true;
	/**
	 * More boxes that are this stop's own, beside its band: a pointer in one finds this stop as
	 * in its band (a flow's node, found on its bar and on its label), and each lights with it
	 * when the stop has no `mark`.
	 */
	boxes?: readonly Box[];
	/**
	 * The box of the one mark of area a stop stands for (a treemap's cell, a parts chart's
	 * segment, a flow's node's bar), which may be narrower than its band, where a thin one is
	 * found: lit by a ring of ink just inside its edge, the surface inside that, so it is told
	 * from its unlit self on any fill. A stop with none lights its band.
	 */
	mark?: Box;
	/**
	 * For a mark that is no box (a flow's ribbon), the outline it fills, as points in order: a
	 * pointer inside it finds this stop when no band or box holds the pointer, and a ring of ink
	 * along it, on a wider one of the surface, is what lights.
	 */
	outline?: readonly (readonly [number, number])[];
	/**
	 * For a stop that is a dot of its own (a swarm's), its radius round the stop's place: a
	 * pointer on the dot finds it, as inside an outline, though a smaller dot's centre is nearer.
	 */
	r?: number;
	/** On a row's stop: how far right the row's marks and words reach, so a tooltip sits past them. */
	end?: number;
	/** In a scene of several plots: the one this stop is in, which a guide line is drawn across. */
	plot?: Box;
};

/** What some of a stop's values are of: the key their items carry, and its name. */
export type HoverColumn = { key: string; label: string };

/**
 * A thing given that no mark stands for, as a row of the table after the stops' rows: a part of
 * a whole with no value, below zero, at zero, or too small to draw. Its items are its value,
 * where it has one, and why it has no mark, each under the key of the column it is in. No
 * pointer finds it.
 */
export type UnseenRow = {
	key: string;
	title: string;
	items: readonly Pick<HoverItem, "key" | "value">[];
};

/**
 * What a pointer finds: stops along x (a crosshair), along y (ranked bars), or the nearest in
 * both (a scatter). `columns` is what the stops' values are of, where a chart knows more than
 * its items say: every series of a chart over time, one with no value at any stop too, so a
 * table of the stops has a column for it. Left out, the items' own keys and labels say it.
 */
export type Hover = {
	snap: "x" | "y" | "nearest";
	stops: readonly HoverStop[];
	/**
	 * A stop is read alone: with one under the pointer, or held, every other mark fades back and
	 * the stop's own marks (those whose key is the stop's or one it names in `alone`) stand at full
	 * strength. For charts whose marks cross (a chord, a loom, a slope chart), where lighting one
	 * mark among the rest does not pick it out.
	 */
	isolate?: true;
	/** Up and down move this many stops (a calendar's week). */
	stride?: number;
	/** Left and right move this many stops (a calendar's week, where a column is a week); left out, one. */
	across?: number;
	columns?: readonly HoverColumn[];
	/**
	 * What the chart was given and draws no mark for, a row of its table each after the stops',
	 * saying why: what the picture names under it, a screen reader reads in the table too.
	 */
	unseen?: readonly UnseenRow[];
	/** Table axes when stops represent single cells. Rows can include periods with no value in any panel. */
	matrix?: {
		rows: readonly HoverColumn[];
		columns: readonly HoverColumn[];
		heading?: string;
		/** The words the picture writes over its rows' names and over its columns', which head the table too. */
		down?: string | undefined;
		across?: string | undefined;
		/** All cells are stops in row order, including empty cells (a navigable heatmap). */
		rowMajor?: boolean;
		/** A cell no stop holds (a series the chart had no room to draw), its value written when read. */
		cell?: (row: number, column: number) => string | undefined;
	};
};

export type Scene = {
	width: number;
	height: number;
	/** The plot's box, inside the axes. */
	plot: Box;
	/** What the picture shows, in a sentence, for a reader who cannot see it. */
	summary: string;
	/** Context to show beside the picture, such as the period covered by a merged column. */
	footnote?: string;
	/**
	 * For a chart of rows (ranked bars, a heatmap), the height that draws every row, the same
	 * at any height: a box that can grow, as a dashboard's tile on a phone does, takes it when
	 * it has less, and draws them all.
	 */
	wants?: number;
	nodes: readonly SceneNode[];
	hover?: Hover;
	/**
	 * How tall the picture would be with every row at its fullest height and none left out for
	 * want of height, whatever height it was given: what a chart of rows lying down asks for, so a
	 * box can be as tall as its chart instead of cutting rows or leaving room under them. A grid
	 * draws no more rows than its marks' budget has cells for (16 a pixel column of its width):
	 * past that it asks for the rows it draws, and counts the rest however tall it is. Small
	 * multiples ask too: the height at which every series has a panel, each at the shape a panel
	 * is best at for the columns its width gives. Left out by a chart that fills whatever height
	 * it is given, and by one with no room to draw a row.
	 */
	natural?: number;
	/**
	 * What the chart was given and had no room to draw (rows, panels), by key and name, in the
	 * order given: no mark of the picture is keyed by one, and the picture names them where they
	 * would have been ("Not shown: e"). Left out when everything given is drawn.
	 */
	left?: readonly HoverColumn[];
};

import type { Env, Measure } from "../data/types";
import type { AllWords } from "../data/words";
import { zeroLine } from "../marks/axes";
import { dot } from "../marks/dot";
import { xGrid } from "../marks/x-axis";
import type { HoverColumn, Paint, SceneNode } from "../scene/types";
import { fitted } from "../text/measure";
import { OTHER, PALETTE, SPACE, seriesPaint, TEXT } from "../theme";
import { rowName, rowsMore } from "./row-chart";
import { keyWays, lineNodes, lineWidth, type Piece, type SizeKey } from "./swarm-key";
import type { SwarmLayout } from "./swarm-layout";
import type { SwarmDot } from "./swarm-place";

// A swarm's own marks: its dots, one colour, or one per row when asked, and grey out of focus;
// the rows' names; the value axis's hairlines and numbers and its zero line; and the line of
// small words under the axis: what the dashed lines are when they go unnamed, what each dot
// stands for and what was not drawn at the left, the measure's name at the right. The median
// lines and the names beside dots are in `swarm-names.ts`.

/** What a swarm's marks are drawn with. */
export type SwarmAt = {
	layout: SwarmLayout;
	measure: Measure;
	/** The chart's own colour: every dot's, unless each row wears its own. */
	own: Paint;
	/** Whether each row of a group wears a palette place of its own. */
	byGroup: boolean;
	/** The keys of the dots kept in colour; every dot is when there is no focus. */
	focus: ReadonlySet<string> | undefined;
	/** The words it draws: the host's, else English. */
	words: AllWords;
	/** What the points are, counted many: the chart's own word, else the words'. */
	unit: string;
	env: Env;
};

/**
 * A row's colour: its palette place by its order when rows wear their own (past the palette,
 * and for the row of points with no group, the quiet grey), else the chart's own.
 */
export function rowPaint(slot: number, at: SwarmAt): Paint {
	if (!at.byGroup || !at.layout.grouped) return at.own;
	const row = at.layout.kept[slot];
	if (row === undefined || row.key === "" || slot >= PALETTE) return OTHER;
	return seriesPaint(slot);
}

/** Whether a dot is grey context: there is a focus, and the dot is not one point in it. */
const quiet = (one: SwarmDot, at: SwarmAt) =>
	at.focus !== undefined && (one.points.length > 1 || !at.focus.has(one.first.key));

/** A dot's colour: its row's, or the quiet grey when it is out of focus. */
export function colorOf(one: SwarmDot, at: SwarmAt): Paint {
	return quiet(one, at) ? OTHER : rowPaint(one.slot, at);
}

/**
 * The colour of the key's dots: the chart's own when every dot in focus wears it, else the
 * quiet grey, as the key stands for no one row.
 */
export const keyPaint = (at: SwarmAt): Paint =>
	at.byGroup && at.layout.grouped ? OTHER : at.focus === undefined ? at.own : OTHER;

/** The value axis's hairlines and numbers under the rows, and its zero line when it crosses zero. */
export function gridNodes(at: SwarmAt): SceneNode[] {
	const { axis, plot, x } = at.layout;
	return [
		...xGrid(axis, {
			plot,
			place: x,
			reads: at.measure,
			measure: at.env.measure,
			min: 0,
			max: at.env.width,
		}),
		...zeroLine(axis, { plot, place: x, upright: true }),
	];
}

/** How a dot is painted, as one text: dots painted alike are drawn in one group. */
const paintOf = (node: SceneNode) =>
	node.kind === "circle" ? JSON.stringify([node.fill, node.stroke, node.strokeWidth]) : "";

/**
 * Dots in the order drawn, each run of two or more painted alike in one group, which writes the
 * paint they share once (`renderSvg`): the same picture, in about half the text.
 */
function inRuns(nodes: readonly SceneNode[]): SceneNode[] {
	const runs: SceneNode[][] = [];
	for (const node of nodes) {
		const run = runs.at(-1);
		if (run !== undefined && paintOf(run[0] ?? node) === paintOf(node)) run.push(node);
		else runs.push([node]);
	}
	return runs.flatMap((run) =>
		run.length > 1 ? [{ kind: "group" as const, children: run }] : run,
	);
}

/**
 * Every dot, the grey under those in colour, each wearing the surface ring; hollow, a dot with
 * no size, or a handful that holds fewer than the rest.
 */
export function dotNodes(at: SwarmAt): SceneNode[] {
	const { dots } = at.layout;
	return inRuns(
		dots
			.map((one, i) => ({ one, layer: quiet(one, at) ? 0 : 1, i }))
			.toSorted((a, b) => a.layer - b.layer || a.i - b.i)
			.map(({ one }) =>
				dot({
					x: one.x,
					y: one.y,
					r: one.r,
					color: colorOf(one, at),
					hollow: one.hollow,
					part: "dot",
					key: one.key,
				}),
			),
	);
}

/** Each row's name at the left of its pile, when the rows are groups. */
export function rowNames(at: SwarmAt): SceneNode[] {
	const { layout, env } = at;
	if (!layout.grouped) return [];
	return layout.kept.map((row, slot) =>
		rowName(row.label, { frame: layout.frame, slot, env, key: row.key }),
	);
}

/** What the line under the axis tells: points with no value, how many a dot stands for, and whether the medians' lines go unnamed. */
export type Foot = { missing: number; count: number; fewer: boolean; dashed: boolean };

/** A way the line under the axis may say its words, and whether it says what the dashed lines are. */
type Said = { words: string[]; dashed: boolean };

/**
 * What the line under the axis says at the left, longest first: each a way to say it, the next
 * shorter. When the medians' lines are drawn and not named, it says what they are first. As
 * room runs out it gives up, in turn, that a ring holds fewer, what the dashed lines are (and
 * then the lines go too: the summary names each median), and what had no value; how many points
 * a dot stands for is said last, in shorter words last of all ("10 per dot"), without which no
 * dot is read right. What had no value outlasts the dashed lines' words: a line not drawn
 * misleads no one, while points left out unsaid read as drawn. With a dot a point, the last way
 * says none of it, so a key to the dots' sizes keeps the room, and words that do not fit whole
 * are not written.
 */
function footSaid(counts: Foot, at: Pick<SwarmAt, "words" | "unit">): Said[] {
	const words = at.words.swarm;
	const missing = counts.missing > 0 ? [words.noValue(counts.missing)] : [];
	const dashed = (way: readonly string[]): Said[] =>
		counts.dashed ? [{ words: [words.dashed, ...way], dashed: true }] : [];
	const plain = (way: string[]): Said => ({ words: way, dashed: false });
	if (counts.count <= 1)
		return [...dashed(missing), plain(missing), ...(missing.length > 0 ? [plain([])] : [])];
	const each = words.perDot(counts.count, at.unit);
	const kept = [each, ...missing];
	const full = counts.fewer ? [`${each} · ${words.fewer}`, ...missing] : kept;
	const short = plain([words.perDotShort(counts.count)]);
	return [...dashed(full), ...dashed(kept), plain(full), plain(kept), plain([each]), short];
}

/** The line under the axis as drawn: its pieces left to right, and whether it says what the dashed lines are. */
export type FootWay = { pieces: Piece[]; dashed: boolean };

/**
 * The ways the line under the axis may say its words, longest first. With a key to the dots'
 * sizes, each way says the key first, its marks where they fit, else in words (`keyWays`).
 */
function footWays(counts: Foot, at: SwarmAt, key: SizeKey | undefined): FootWay[] {
	return footSaid(counts, at).flatMap((said) => {
		const way = said.words.join(" · ");
		if (key === undefined) return [{ pieces: [{ words: way }], dashed: said.dashed }];
		return keyWays(key, at.words).map((pieces) => ({
			pieces: withWay(pieces, way),
			dashed: said.dashed,
		}));
	});
}

/** A key's pieces with the line's other words after its last words. */
function withWay(pieces: readonly Piece[], way: string): Piece[] {
	const last = pieces.at(-1);
	if (way === "" || last === undefined || !("words" in last)) return [...pieces];
	return [...pieces.slice(0, -1), { words: `${last.words} · ${way}` }];
}

/** Where the line under the axis ends, the measure's name at its right as it fits, and the room left for its words. */
function footRoom(at: SwarmAt) {
	const { layout, env } = at;
	const right = layout.plot.x + layout.plot.width;
	const name = fitted(at.measure.label, right, TEXT.tick, env.measure);
	return { right, name, room: right - env.measure(name.text, TEXT.tick) - SPACE.ticks };
}

/** A line under the axis that says nothing at the left. */
const UNSAID: FootWay = { pieces: [], dashed: false };

/**
 * What the line under the axis's numbers says: the key to the dots' sizes when they are sized,
 * what the dashed lines are, what each dot stands for and what was not drawn (points with no
 * value), the longest way that fits whole. Its words are whole or not written: with no room for
 * its shortest, the line says nothing at the left, and the summary says what is hollow and how
 * many points a dot stands for, as each handful's tooltip does. Chosen before the medians' lines
 * are drawn: a line it has no room to say is not.
 */
export function footChosen(counts: Foot, at: SwarmAt, key?: SizeKey): FootWay {
	const { room } = footRoom(at);
	const ways = footWays(counts, at, key);
	return ways.find((way) => lineWidth(way.pieces, at.env) <= room) ?? UNSAID;
}

/** The line under the axis's numbers: its words as chosen (`footChosen`) at the left, the measure's name at the right. */
export function footNodes(said: FootWay, at: SwarmAt): SceneNode[] {
	const { layout, env } = at;
	const { right, name, room } = footRoom(at);
	const empty = said.pieces.every((piece) => "words" in piece && piece.words === "");
	const left =
		empty || room < SPACE.ticks ? [] : lineNodes(said.pieces, { x: 0, y: layout.footY, room, env });
	return [
		...left,
		{
			kind: "text",
			x: right,
			y: layout.footY,
			...TEXT.tick,
			baseline: "hanging",
			anchor: "end",
			part: "axis-name",
			...name,
		},
	];
}

/** The line under the axis that names the rows there was no room for. */
export const moreNodes = (left: readonly HoverColumn[], at: SwarmAt): SceneNode[] =>
	rowsMore(left, { frame: at.layout.frame, env: at.env, y: at.layout.moreY });

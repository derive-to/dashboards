import type { Env, Measure } from "../data/types";
import type { AllWords } from "../data/words";
import { zeroLine } from "../marks/axes";
import { dot } from "../marks/dot";
import { xGrid } from "../marks/x-axis";
import type { HoverColumn, Paint, SceneNode } from "../scene/types";
import { fitted } from "../text/measure";
import { OTHER, PALETTE, SPACE, seriesPaint, TEXT } from "../theme";
import { rowName, rowsMore } from "./row-chart";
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
function rowPaint(slot: number, at: SwarmAt): Paint {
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

/**
 * Every dot, the grey under those in colour, each wearing the surface ring; hollow, a dot with
 * no size, or a handful that holds fewer than the rest.
 */
export function dotNodes(at: SwarmAt): SceneNode[] {
	const { dots } = at.layout;
	return dots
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

/**
 * What the line under the axis says at the left, longest first: each a way to say it, the next
 * shorter. When the medians' lines are drawn and not named, it says what they are before the
 * rest, and gives that up only after everything but how many points a dot stands for.
 */
function footSaid(counts: Foot, at: Pick<SwarmAt, "words" | "unit">) {
	const words = at.words.swarm;
	const missing = counts.missing > 0 ? [words.noValue(counts.missing)] : [];
	const each = words.perDot(counts.count, at.unit);
	const full = counts.fewer ? [`${each} · ${words.fewer}`, ...missing] : [each, ...missing];
	const plain = counts.count <= 1 ? [missing] : [full, [each, ...missing], [each]];
	return counts.dashed ? [...plain.map((way) => [words.dashed, ...way]), ...plain] : plain;
}

/**
 * The line under the axis's numbers: what each dot stands for and what was not drawn (points
 * with no value) at the left, the longest way that fits whole, else the shortest cut to the
 * room the measure's name leaves; the name at the right.
 */
export function footNodes(counts: Foot, at: SwarmAt): SceneNode[] {
	const { layout, env } = at;
	const right = layout.plot.x + layout.plot.width;
	const name = fitted(at.measure.label, right, TEXT.tick, env.measure);
	const room = right - env.measure(name.text, TEXT.tick) - SPACE.ticks;
	const ways = footSaid(counts, at).map((said) => said.join(" · "));
	const said = ways.find((text) => env.measure(text, TEXT.tick) <= room) ?? ways.at(-1) ?? "";
	const line = (x: number, anchor: "start" | "end") => ({
		kind: "text" as const,
		x,
		y: layout.footY,
		...TEXT.tick,
		baseline: "hanging" as const,
		anchor,
	});
	const left =
		said === "" || room < SPACE.ticks
			? []
			: [
					{
						...line(0, "start"),
						part: "more" as const,
						...fitted(said, room, TEXT.tick, env.measure),
					},
				];
	return [...left, { ...line(right, "end"), part: "axis-name" as const, ...name }];
}

/** The line under the axis that names the rows there was no room for. */
export const moreNodes = (left: readonly HoverColumn[], at: SwarmAt): SceneNode[] =>
	rowsMore(left, { frame: at.layout.frame, env: at.env, y: at.layout.moreY });

import { most } from "../data/range";
import type { Env } from "../data/types";
import { rightOf } from "../layout/extent";
import { zeroLine } from "../marks/axes";
import { leftLine } from "../marks/more";
import type { Box, Fill, HoverColumn, HoverItem, HoverStop, SceneNode } from "../scene/types";
import { fitted } from "../text/measure";
import { roundedEnd, SPACE, TEXT } from "../theme";
import type { RowFrame } from "./row-chart";

// What a row is drawn with, in every chart of rows lying down: its name, its bar, the number
// past the bar's end, the zero line down the rows, the stop a pointer finds on it, and the
// line that counts the rows left out. A kind draws its own marks; these are the shared ones.

/** A row's name: at the left of its row, cut to the names' width. */
export function rowName(
	label: string,
	at: { frame: RowFrame; slot: number; env: Env; key: string },
): SceneNode {
	return {
		kind: "text",
		part: "name",
		key: at.key,
		x: 0,
		y: at.frame.middle(at.slot),
		...fitted(label, at.frame.names, TEXT.name, at.env.measure),
		...TEXT.name,
		baseline: "middle",
	};
}

export type ValueAt = {
	/** The mark's two ends, and the one its number belongs past. */
	left: number;
	right: number;
	toRight: boolean;
	y: number;
	frame: RowFrame;
	env: Env;
	/** How the number is set; a value's own style when left out. */
	text?: (typeof TEXT)["value" | "tick"];
	/**
	 * Where the zero line stands, when it stands inside the rows' stretch (a mark that floats
	 * off zero): a number is never written across it, where the line would strike it through.
	 */
	zero?: number;
	/**
	 * For a mark that floats off zero: its number may go past its other end when the end it
	 * belongs to has no room. A bar from zero never does this: past its other end is the far
	 * side of zero, where its number would read as the opposite sign.
	 */
	floats?: boolean;
};

/**
 * The number of a row's mark: past the end it belongs to. Left out when it has no room there,
 * never cut, never over a name and never across the zero line.
 */
export function rowValue(text: string, at: ValueAt): SceneNode[] {
	const font = at.text ?? TEXT.value;
	const wide = at.env.measure(text, font);
	const after = { x: at.right + SPACE.value, anchor: "start" as const };
	const before = { x: at.left - SPACE.value, anchor: "end" as const };
	// Left of its mark, a number stays right of where the marks may start: clear of the names,
	// and never across a zero line that stands there.
	const struck = (from: number, to: number) =>
		at.zero !== undefined && from < at.zero && to > at.zero;
	const fits = (side: typeof after | typeof before) =>
		side.anchor === "start"
			? side.x + wide <= at.env.width && !struck(side.x, side.x + wide)
			: side.x - wide >= at.frame.left && !struck(side.x - wide, side.x);
	const own = at.toRight ? after : before;
	const other = at.toRight ? before : after;
	const side = (at.floats === true ? [own, other] : [own]).find((s) => fits(s));
	if (side === undefined) return [];
	return [{ kind: "text", part: "value", ...side, y: at.y, text, ...font, baseline: "middle" }];
}

/** A row's bar: from one place to another along the row, rounded at the end its value is at. */
export function rowBar(at: {
	from: number;
	to: number;
	mid: number;
	thick: number;
	fill: Fill;
	key: string;
	opacity?: number;
}): SceneNode {
	return {
		kind: "rect",
		part: "bar",
		key: at.key,
		x: Math.min(at.from, at.to),
		y: at.mid - at.thick / 2,
		// A whole pixel at least, not the half of a column: the bar lies beside a name and a
		// number, where less would not be seen as a bar at all.
		width: Math.max(1, Math.abs(at.to - at.from)),
		height: at.thick,
		fill: at.fill,
		radius: roundedEnd(at.to >= at.from ? "right" : "left"),
		...(at.opacity === undefined ? {} : { opacity: at.opacity }),
	};
}

/**
 * The zero line of a row chart: upright, down each run of slots drawn next to each other, so it
 * never crosses the line that counts the rows left out. Every chart of bars from zero has it.
 */
export function rowsZero(
	slots: readonly number[],
	at: { frame: RowFrame; x: (value: number) => number; plot: Box },
): SceneNode[] {
	const runs: { from: number; to: number }[] = [];
	for (const slot of slots) {
		const last = runs.at(-1);
		if (last?.to === slot) last.to = slot + 1;
		else runs.push({ from: slot, to: slot + 1 });
	}
	const y = (slot: number) => at.frame.top + slot * at.frame.rowHeight;
	return runs.flatMap((run) =>
		zeroLine(
			{ min: 0, max: 0 },
			{ plot: at.plot, place: at.x, upright: true, span: { from: y(run.from), to: y(run.to) } },
		),
	);
}

export type StopAt = {
	frame: RowFrame;
	slot: number;
	/** The row as the data names it, and what the tooltip says of it. */
	key: string;
	items: readonly HoverItem[];
	/** The row's own marks and words, to find where they end. */
	nodes: readonly SceneNode[];
	env: Env;
};

/** What a pointer finds on a row: the whole row lit, its name, and what the kind says of it. */
export function rowStop(title: string, at: StopAt): HoverStop {
	const { frame } = at;
	return {
		key: at.key,
		x: frame.left,
		y: frame.middle(at.slot),
		title,
		band: frame.band(at.slot),
		end: most(
			at.nodes.flatMap((node) => rightOf(node, at.env.measure) ?? []),
			frame.left,
		),
		items: at.items,
	};
}

/**
 * The line that names the rows left out, in the slot after the last row drawn unless a place
 * is given. Nothing when every row is drawn, or when there is no room for even one.
 */
export function rowsMore(
	left: readonly HoverColumn[],
	at: { frame: RowFrame; env: Env; slot?: number; y?: number },
): SceneNode[] {
	if (at.frame.fit < 1) return [];
	const y = at.y ?? at.frame.middle(at.slot ?? at.frame.shown);
	return leftLine(left, { y, width: at.env.width, env: at.env });
}

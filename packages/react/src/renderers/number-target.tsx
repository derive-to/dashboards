import {
	addsUp,
	numericPair,
	type ResultCell,
	type ResultColumn,
} from "@derive-to/dashboards-core";
import { formatCell, plotValue, writerIn } from "../format";
import type { TileRendererProps } from "./props";

// Under a number with a target (`display.target`): how much of it the number has reached, in
// the tile's own words ("72% of Goal 500"). The target is an entry of the query, read from the
// same row as the number; its label names it and its own column writes it. A target the
// measure is better under (`better: "lower"`) is a limit: past it the line says the number is
// over it. A value fills toward a target only where it adds up or is a share, the target is
// above zero and the value is not below it; else the line says whether it is over or under,
// and nothing where there is no value or no target. A chart kit reads the same (`Target`) to
// draw a ring beside the number.

/** One figure of a number tile: its column and the cell it reads. */
export type Figure = { column: ResultColumn; cell: ResultCell };

/** Where a number stands against its target, as written. */
type Stands = "over" | "under" | "at";

/**
 * A number and its target as a number tile reads them. `fills` is whether a ring has something
 * to fill (the value adds up or is a share, the target is above zero, the value not below it),
 * and `share` the value over the target then; `over` is whether the number is past a limit,
 * and `missed` whether it is on the wrong side of its target (past a limit, or short of a goal
 * whose measure is better higher).
 */
export type Target = {
	value: Figure;
	target: Figure;
	stands: Stands;
	fills: boolean;
	share: number | undefined;
	over: boolean;
	missed: boolean;
};

/** A share and its percent as every percent is written: 0.72 reads 72%. */
const PERCENT = { format: "percent", fraction: true } as const;

/**
 * Whether a column's values fill toward a goal: they add up (a count, a sum), or are a share
 * (a conversion rate). An average, a growth rate, a percentile fills toward nothing.
 */
const fillsUp = (column: ResultColumn) =>
	addsUp(column) || (column.format === "percent" && column.signed !== true);

/** A cell as a number to compare: none for no value, or what is no finite number. */
function numberOf(cell: ResultCell): number | undefined {
	const value = plotValue(cell);
	return value === null || !Number.isFinite(value) ? undefined : value;
}

/**
 * Where a value stands against its target: at it when the two are equal, or read alike as
 * either column writes them (a time of 4.02 hours written "4 hr" beside a target of 4 hours is
 * never said to be over it).
 */
function standsOf(value: Figure, target: Figure, order: number): Stands {
	if (order === 0) return "at";
	const alike = [value.column, target.column].some(
		(column) => formatCell(value.cell, column) === formatCell(target.cell, column),
	);
	if (alike) return "at";
	return order > 0 ? "over" : "under";
}

/** Whether a number is on the wrong side of its target: past a limit, or short of a goal better higher. */
const missedOf = (value: Figure, stands: Stands) =>
	(value.column.better === "lower" && stands === "over") ||
	(value.column.better === "higher" && stands === "under");

/**
 * A number and its target read: where it stands, whether a ring fills and how far, and whether
 * a limit is passed. None where either has no value, so nothing is said of it.
 */
export function readTarget(value: Figure, target: Figure): Target | undefined {
	const v = numberOf(value.cell);
	const t = numberOf(target.cell);
	if (v === undefined || t === undefined) return undefined;
	const pair = numericPair(value.cell, target.cell);
	if (pair === undefined) return undefined;
	const stands = standsOf(value, target, pair.order);
	const fills = fillsUp(value.column) && t > 0 && v >= 0;
	const share = fills && Number.isFinite(pair.quotient) ? pair.quotient : undefined;
	const over = value.column.better === "lower" && stands === "over";
	return { value, target, stands, fills, share, over, missed: missedOf(value, stands) };
}

/**
 * A share of the target as written. Short of the target it never reads as all of it: a share
 * that rounds to the whole is written to a tenth of a percent, cut short, never rounded up
 * ("99.8%", and "99.9%" for 99.96%).
 */
function shareText(share: number, props: TileRendererProps): string {
	const write = (s: number) => formatCell(s, PERCENT, props);
	const written = write(share);
	if (share >= 1 || written !== write(1)) return written;
	const tenth = { style: "percent", minimumFractionDigits: 1, maximumFractionDigits: 1 } as const;
	return writerIn(props.locale).styled(tenth, Math.floor(share * 1000) / 1000);
}

/**
 * How the theme colours the line: missed in the danger colour, met in the good one where the
 * measure says which way is better (as a table's cell is), else quiet.
 */
function targetMark(target: Target) {
	if (target.missed) return { "data-over": "true" };
	return target.value.column.better === undefined ? {} : { "data-met": "true" };
}

/** The line under the number: how much of the target is reached, or where it stands. */
export function TargetLine(props: TileRendererProps & { target: Target | undefined }) {
	const { target, messages } = props;
	if (target === undefined) return null;
	const label = target.target.column.label;
	const written = formatCell(target.target.cell, target.target.column, props);
	const said =
		target.share === undefined
			? messages.targetStands({ way: target.stands, label, target: written })
			: messages.targetShare({
					share: shareText(target.share, props),
					label,
					target: written,
					over: target.over,
				});
	return (
		<span className="dd-number-target" {...targetMark(target)}>
			{said}
		</span>
	);
}

import {
	type Reference,
	type ScatterCorners,
	type ScatterFit,
	type ScatterOptions,
	type ScatterPoint,
	scatterChart,
} from "@derive-to/dashboards-charts";
import { displayOf, type ResultColumn, roleOf } from "@derive-to/dashboards-core";
import {
	answerIds,
	type Drawn,
	isValue,
	type TileRendererProps,
	valueColumns,
} from "@derive-to/dashboards-react";
import { cellsOf, rowsBy, valueAt } from "./answer-cells";
import { fieldsOf } from "./answer-check";
import { COLUMNS } from "./columns-picture";
import { type From, levelIn, measureOf, onScaleOf, withoutColumn } from "./from-answer";
import { type Around, byCategory } from "./plan-bars";
import { type Planner, planner } from "./plan-of";
import { byKey, leftOut, noValue, type Plan } from "./plan-parts";
import { hasTimeAxis, instead, overTime, withNotes } from "./plan-time";
import { toldApart } from "./point-keys";

// A scatter of records: a row of the answer is a record (the query groups by a key field, an
// account or a feature), its first value across, its second up, a third its dot's size, and a
// second field the group it is in. A dot opens its own row. What the widget asks of the plot is
// read before the records are: the two levels that part it in four (`display.across` and
// `display.up`, each a query entry with one value in every row) and the field whose cells are
// pictures (`display.image`) are taken out of the answer, so neither is read as a value or as
// the group; a fit, the corners' names and panels are handed to the chart. An option the tile
// cannot draw is left out and said under the chart. An answer the kind cannot read as records
// is drawn as a bar tile draws it, and named so: over time as columns, else as bars.

/** A field of the answer whose cells are the points' pictures, by row; or why there is none. */
type Pictures = { cells: readonly (string | undefined)[] } | { why: string };

/** What a scatter tile asks of its plot, read out of the answer before its records are. */
type Asked = { across?: Around; up?: Around; image?: Pictures };

/** What a scatter tile is planned from: the answer's data, and what the widget asks of its plot. */
type PointsFrom = From & { asked: Asked };

/** The fits the chart draws. */
const FITS: readonly ScatterFit[] = ["line", "smooth"];

/** The four corners in reading order, as `display.corners` names them. */
const CORNERS = ["topLeft", "topRight", "bottomLeft", "bottomRight"] as const;

/**
 * What the answer draws, with the values the plan reads itself left out of what it does not
 * draw: a group's split draws the first value alone, and names the rest, which are the points'
 * y and size here.
 */
const besides = (drawn: Drawn, taken: readonly { id: string }[]): Drawn => ({
	...drawn,
	notDrawn: drawn.notDrawn.filter((column) => !taken.some((one) => one.id === column.id)),
});

/** The level an entry the widget names gives (`levelIn`): its label, and its value or why it is none. */
function levelNamed(props: TileRendererProps, named: string | undefined): Around | undefined {
	if (named === undefined) return undefined;
	const id = answerIds(props.widget)(named);
	const label = props.answer.columns.find((column) => column.id === id)?.label ?? named;
	return { label, ...levelIn(props.answer, id) };
}

/**
 * The values of the answer the widget names as levels, by their ids, whether or not each is one:
 * named as a level, it is never a point's value, and a calc left in the answer would be drawn
 * alone, as the dashboards draw calcs (`valueColumns`).
 */
function levelIds(props: TileRendererProps, named: readonly (string | undefined)[]): string[] {
	const ids = answerIds(props.widget);
	return named.flatMap((name) => {
		const id = name === undefined ? undefined : ids(name);
		return props.answer.columns.some((column) => column.id === id && isValue(column)) &&
			id !== undefined
			? [id]
			: [];
	});
}

/**
 * The field whose cells are the points' pictures, by row: a field of the answer after the first
 * (the first is what each point is). Or why there is none.
 */
function picturesNamed(
	props: TileRendererProps,
	named: string | undefined,
): { id: string; pictures: Pictures } | { why: string } | undefined {
	if (named === undefined) return;
	const { answer } = props;
	const id = answerIds(props.widget)(named);
	const place = answer.columns.findIndex(
		(column) => column.id === id && !isValue(column) && roleOf(column) !== "time",
	);
	const column = answer.columns[place];
	if (column === undefined)
		return { why: `No pictures are drawn: ${named} is not a field of the answer.` };
	if (fieldsOf(answer)[0] === column)
		return { why: `No pictures are drawn: ${column.label} is what each point is.` };
	const cells = answer.rows.map((row) => {
		const cell = row[place];
		return typeof cell === "string" && cell !== "" ? cell : undefined;
	});
	return { id, pictures: { cells } };
}

/**
 * A scatter tile's planner: what the widget asks of the plot is read out of the answer first,
 * the levels it names and the pictures' field taken out of it (`withoutColumn`), so neither is
 * drawn as a value or read as the group. The rows keep their places, so a dot opens the
 * answer's own row.
 */
export const pointsPlanner: Planner = (props) => {
	const display = displayOf("scatter", props.widget.display);
	const across = levelNamed(props, display.across);
	const up = levelNamed(props, display.up);
	const image = picturesNamed(props, display.image);
	const taken = [
		...levelIds(props, [display.across, display.up]),
		...(image !== undefined && "id" in image ? [image.id] : []),
	];
	const answer = taken.reduce((cut, id) => withoutColumn(cut, id), props.answer);
	const asked: Asked = {
		...(across === undefined ? {} : { across }),
		...(up === undefined ? {} : { up }),
		...(image === undefined ? {} : { image: "why" in image ? image : image.pictures }),
	};
	return planner("scatter", (own, drawn, from) => pointsPlan(own, drawn, { ...from, asked }))({
		...props,
		answer,
	});
};

/** The level on one axis, as the chart takes it; or what the tile says of it. */
function levelOn(
	level: Around | undefined,
	axis: ResultColumn,
): { references: Reference[]; notes: string[] } {
	if (level === undefined) return { references: [], notes: [] };
	const not = (why: string) => ({
		references: [],
		notes: [`${level.label} is not drawn as a level of ${axis.label}: ${why}.`],
	});
	if ("why" in level) return not(level.why);
	if (!onScaleOf(level.column, axis)) return not(`it is in another unit than ${axis.label}`);
	return { references: [{ value: level.value, label: level.label }], notes: [] };
}

/** The names of the plot's corners a widget gives, in reading order; the first four of them. */
function cornersOf(names: readonly string[] | undefined) {
	if (names === undefined) return { notes: [] };
	const corners: ScatterCorners = {};
	for (const [at, corner] of CORNERS.entries()) {
		const name = names[at];
		if (name !== undefined && name !== "") corners[corner] = name;
	}
	const notes = names.length > CORNERS.length ? ["Only the first four corner names are used."] : [];
	return { ...(Object.keys(corners).length > 0 ? { corners } : {}), notes };
}

/** The fit a widget asks for, when the chart draws it; else what the tile says of it. */
function fitOf(asked: string | undefined): { fit?: ScatterFit; notes: string[] } {
	if (asked === undefined) return { notes: [] };
	const fit = FITS.find((one) => one === asked);
	return fit === undefined
		? { notes: [`No fit is drawn: "${asked}" is no fit; a fit is "line" or "smooth".`] }
		: { fit, notes: [] };
}

/** Whether the points are drawn in panels, and what the tile says when it was asked and cannot. */
function panelsOf(asked: boolean | undefined, grouped: boolean) {
	if (asked !== true) return { panels: false, notes: [] };
	return grouped
		? { panels: true, notes: [] }
		: {
				panels: false,
				notes: ["The points are in one plot: panels need a second field to group them by."],
			};
}

/** The chart's options the widget asks for, with what the tile says of those it leaves out. */
function optionsOf(
	props: TileRendererProps,
	at: { asked: Asked; x: ResultColumn; y: ResultColumn; grouped: boolean },
) {
	const display = displayOf("scatter", props.widget.display);
	const across = levelOn(at.asked.across, at.x);
	const up = levelOn(at.asked.up, at.y);
	const { notes: cornerNotes, ...corners } = cornersOf(display.corners);
	const { notes: fitNotes, ...fit } = fitOf(display.fit);
	const { notes: panelNotes, panels } = panelsOf(display.panels, at.grouped);
	const image = at.asked.image;
	const references = {
		...(across.references.length > 0 ? { x: across.references } : {}),
		...(up.references.length > 0 ? { y: up.references } : {}),
	};
	return {
		options: {
			...(Object.keys(references).length > 0 ? { references } : {}),
			...corners,
			...fit,
			...(panels ? { panels } : {}),
		} satisfies Partial<ScatterOptions>,
		notes: [
			...across.notes,
			...up.notes,
			...fitNotes,
			...cornerNotes,
			...panelNotes,
			...(image !== undefined && "why" in image ? [image.why] : []),
		],
	};
}

/** The records of the answer as points, each keyed by its raw cell, with the row behind it. */
function recordsOf(
	props: TileRendererProps,
	drawn: Drawn,
	at: { values: readonly ResultColumn[]; grouped: boolean; image: Pictures | undefined },
) {
	const { answer } = props;
	const [x, y, size] = at.values;
	// Grouped, every series is a group of the first value; else the first value is one series.
	const series = drawn.series.filter((one) => one.column === x);
	const keyOf = toldApart();
	const pictures = at.image !== undefined && "cells" in at.image ? at.image.cells : [];
	const records = cellsOf(drawn, series).map((cell) => {
		const { row } = cell;
		// A group keeps its place in the dashboard's book; the chart keeps two that share a colour apart.
		const slot = at.grouped ? cell.series.slot : undefined;
		const image = pictures[row];
		const point: ScatterPoint = {
			key: keyOf(cell.key),
			label: cell.point.x,
			x: x === undefined ? null : valueAt(answer, row, x),
			y: y === undefined ? null : valueAt(answer, row, y),
			...(size === undefined ? {} : { size: valueAt(answer, row, size) }),
			...(at.grouped ? { group: cell.series.label } : {}),
			...(slot === undefined ? {} : { slot }),
			...(image === undefined ? {} : { image }),
		};
		return { point, row };
	});
	return {
		points: records.map((record) => record.point),
		rows: new Map(records.map((record) => [record.point.key ?? "", record.row])),
	};
}

/** Whether a point has no place: either of its values is none. */
const placeless = (point: ScatterPoint) =>
	[point.x, point.y].some((value) => typeof value !== "string" && noValue(value));

/** The records of the answer as a scatter. None for an answer read otherwise. */
function scatterOf(props: TileRendererProps, drawn: Drawn, asked: Asked): Plan | undefined {
	const values = valueColumns(props.answer.columns);
	const [x, y, size, ...rest] = values;
	if (x === undefined || y === undefined) return undefined;
	const grouped = fieldsOf(props.answer).length > 1;
	const { points, rows } = recordsOf(props, drawn, { values, grouped, image: asked.image });
	const { options, notes } = optionsOf(props, { asked, x, y, grouped });
	const measures = {
		x: measureOf(x, props),
		y: measureOf(y, props),
		...(size === undefined ? {} : { size: measureOf(size, props) }),
	};
	return {
		drawn,
		drew: "scatter",
		...(options.panels === true ? { natural: true as const } : {}),
		draw: (env) => withNotes(scatterChart(points, { ...measures, ...options }, env), notes),
		// A dot opens its row by its key (`rowAt`); it is no point of a series.
		pointOf: byKey(new Map()),
		rowAt: rowsBy(rows),
		entry: x.id,
		notDrawn: leftOut(
			rest.map((column) => column.label),
			{ drawn: besides(drawn, values), props },
		),
		points: points.length,
		empty: points.every((point) => placeless(point)),
	};
}

/**
 * A scatter tile's plan: its records as dots, where the answer is a key field, an optional
 * group field and two or three values; over time, columns; else bars.
 */
function pointsPlan(props: TileRendererProps, drawn: Drawn, from: PointsFrom): Plan | undefined {
	const bars = () => byCategory(props, drawn, "scatter", from);
	if (hasTimeAxis(props)) {
		return instead(
			overTime(props, drawn, COLUMNS, from) ?? bars(),
			"A scatter plot has no time axis: it reads each record over the whole period",
		);
	}
	const fields = fieldsOf(props.answer).length;
	if (fields === 0)
		return instead(bars(), "A scatter plot needs a field to group by: one dot for each record");
	if (fields > 2)
		return instead(
			bars(),
			"A scatter plot needs at most two fields to group by: each record, then its group",
		);
	return (
		scatterOf(props, drawn, from.asked) ??
		instead(bars(), "A scatter plot needs two values: one across, one up")
	);
}

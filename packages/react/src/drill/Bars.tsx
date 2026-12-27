import {
	addsUp,
	BREAKDOWN_FIRST,
	type DrillGroupedView,
	type DrillSummary,
	isMark,
	MAX_DRILL_ROWS,
	parseTextTime,
	type ResultCell,
	type ResultColumn,
	roleOf,
	type TimeBucket,
} from "@derive-to/dashboards-core";
import { type RefObject, useRef, useState } from "react";
import { signedChange } from "../change-text";
import { useDashboards } from "../context";
import { ENGLISH } from "../english";
import { formatCell, plotValue, shareText } from "../format";
import { formatPeriod } from "../format-time";
import { MoreRows, useRowLimit } from "../renderers/more-rows";
import { orderOf } from "../renderers/table-sort";
import { rowEntry } from "./state";
import { Columns } from "./Trend";
import { ENGLISH_DRILL } from "./words";

type Format = ReturnType<typeof useDashboards>;

/** A row's name: its time bucket or its group, as the tile names it ("No assignee" for no value). */
function rowName(view: DrillGroupedView, row: readonly ResultCell[], format: Format) {
	const [cell = null] = row;
	const [column] = view.answer.columns;
	return isMark(cell) || cell === null || cell === ""
		? markName(cell, column?.label ?? "", format)
		: formatCell(cell, column, { ...format, timeZone: view.answer.receipt.calendar.timezone });
}

/** Other, Total, or "No assignee" for a group with no value. */
const markName = (cell: ResultCell, label: string, format: Format) =>
	isMark(cell)
		? cell.mark === "other"
			? format.messages.other
			: format.messages.total
		: format.messages.drillNone(label);

/** The line's column: the one named, else the first value column. */
const lineAt = (view: DrillGroupedView, entry: string | undefined) => {
	const named = view.answer.columns.findIndex((c) => c.id === entry);
	return named >= 0 ? named : view.answer.columns.findIndex((c) => roleOf(c) === "measure");
};

/** The line's column itself. */
const lineColumn = (view: DrillGroupedView, entry: string | undefined) =>
	view.answer.columns[lineAt(view, entry)];

export type Bar = {
	name: string;
	note?: string | undefined;
	width: number;
	negative: boolean;
	text: string;
	/** In a Breakdown whose rows are parts of the step's value: this row's part of it, "42%". */
	share?: string | undefined;
	/** In a Breakdown of the change: the value now, before and the change, each in its column. */
	cells?: { now: string; before: string; change: string } | undefined;
};

const isAll = (row: readonly ResultCell[]) => row.some((c) => isMark(c) && c.mark === "all");

/** Use the reporting instant, so a clipped historical month has a different label from this month. */
function isRunning(bucket: TimeBucket, now: bigint | undefined) {
	const from = parseTextTime(bucket.from);
	const to = parseTextTime(bucket.to);
	return (
		bucket.partial !== "start" &&
		now !== undefined &&
		from !== undefined &&
		to !== undefined &&
		from <= now &&
		now < to
	);
}

/** A range ending before the reporting instant is clipped, even if both instants name the same month. */
function runningAt(view: DrillGroupedView) {
	const receipt = view.answer.receipt;
	const now = parseTextTime(receipt.computedAt);
	const end = view.range?.to ?? receipt.range?.to;
	const until = end === undefined ? undefined : parseTextTime(end);
	if (view.throughNow !== undefined) return view.throughNow ? until : undefined;
	return now !== undefined && until !== undefined && now <= until ? now : undefined;
}

function partialNotes(view: DrillGroupedView, { messages }: Format) {
	const notes = new Map<string, string>();
	const now = runningAt(view);
	for (const bucket of view.answer.time?.buckets ?? []) {
		if (bucket.partial)
			notes.set(
				bucket.label,
				isRunning(bucket, now) ? messages.soFar : (messages.chartPartial ?? ENGLISH.chartPartial),
			);
	}
	return notes;
}

/** Where a row's value, the value before and the change are, and how they are written. */
type Reading = {
	at: number;
	before: number;
	change: number;
	compared: boolean;
	columns: readonly ResultColumn[];
	format: Format;
};

/**
 * A row's value as its bar writes it, and in a Breakdown of the change its now, before and
 * change. A value is written as the panel's headline is in full: a rate with its tenth of a
 * point, so a value, what it was and the change between them add up; an amount with its cents.
 */
function written(row: readonly ResultCell[], r: Reading): Pick<Bar, "text" | "cells"> {
	const column = r.columns[r.at];
	const now = formatCell(row[r.at] ?? null, column, r.format);
	if (!r.compared) return { text: now };
	if ((row[r.before] ?? null) === null)
		return { text: now, cells: { now, before: "–", change: "–" } };
	const before = formatCell(row[r.before] ?? null, column, r.format);
	const change = signedChange(row[r.change] ?? null, column, r.format);
	return {
		text: r.format.messages.drillChange(now, before, change),
		cells: { now, before, change },
	};
}

/**
 * Whether a Breakdown's rows are parts of the step's value: their column says its values add
 * up (a count, a sum: core's `addsUp`), or, for an answer that does not say, the step has a
 * share of its own or counts rows. An average, a rate or a distinct count does not add up.
 */
function partsAddUp(view: DrillGroupedView, entry: string | undefined, summary: DrillSummary) {
	const column = view.answer.columns[lineAt(view, entry)];
	const said = column !== undefined && addsUp(column);
	return said || summary.share !== undefined || summary.counted === true;
}

/**
 * The value a Breakdown's rows are parts of, when they are (`partsAddUp`), so each row has a
 * share of it; a whole of nothing or less has no parts to speak of.
 */
function wholeOf(
	view: DrillGroupedView,
	entry: string | undefined,
	summary: DrillSummary | undefined,
): number | undefined {
	if (summary === undefined || view.by !== "breakdown" || view.change === true) return undefined;
	const whole = plotValue(summary.value);
	return partsAddUp(view, entry, summary) && whole !== null && whole > 0 ? whole : undefined;
}

/**
 * Whether a column's values are rates: each a part of one whole (a fraction written as a
 * percent). A rate's bar is that much of a full track, so one row at 25% is a quarter of it,
 * not a bar from end to end for being the largest there is.
 */
const isRate = (column: ResultColumn | undefined) =>
	column?.format === "percent" && column.fraction === true;

/**
 * Whether a view's rows are each a rate to draw as a part of one whole: a Breakdown's, as they
 * are (not their change). Over time a rate's columns are read against the largest, which the
 * chart's top line names.
 */
const ofRates = (view: DrillGroupedView, entry: string | undefined) =>
	view.by === "breakdown" && view.change !== true && isRate(lineColumn(view, entry));

/** What the bars are sized against: the whole they are parts of, a rate's one, else the largest. */
function scaleOf(sizes: readonly number[], whole: number | undefined, rate: boolean) {
	const positive = sizes.every((size) => size >= 0);
	// A row with less than nothing is no part of a whole: the rows are then sized against the largest.
	const parts = whole !== undefined && positive ? whole : undefined;
	const full = rate && positive && sizes.every((size) => size <= 1) ? 1 : undefined;
	return { parts, max: parts ?? full ?? Math.max(0, ...sizes.map((size) => Math.abs(size))) };
}

/**
 * Each row as a bar: its part of the step's value where the rows are parts of it, a rate as
 * that much of a whole, else sized against the largest; for a Breakdown of the change by its
 * change. It reads as the value, or as now, before and the change. A total is not drawn.
 */
function barsOf(view: DrillGroupedView, entry: string | undefined, format: Format, whole?: number) {
	const { columns } = view.answer;
	const at = lineAt(view, entry);
	const before = columns.findIndex((c) => c.id === "c1");
	const rows = view.answer.rows
		.map((row, i) => ({ row, place: i, selection: rowEntry(view.drill, i) }))
		.filter(({ row }) => !isAll(row));
	// A comparison keeps both periods even when every displayed group is new.
	const change = columns.findIndex((c) => c.id === "c2");
	const compared = view.change === true && before >= 0 && change >= 0;
	const sized = compared ? change : at;
	const sizes = rows.map(({ row }) => plotValue(row[sized] ?? null) ?? 0);
	const { parts, max } = scaleOf(sizes, whole, ofRates(view, entry));
	const reading: Reading = { at, before, change, compared, columns, format };
	const notes = partialNotes(view, format);
	return rows.map(({ row, place, selection }) => {
		const size = plotValue(row[sized] ?? null) ?? 0;
		const bar: Bar = {
			name: rowName(view, row, format),
			note: typeof row[0] === "string" ? notes.get(row[0]) : undefined,
			share: parts === undefined ? undefined : shareText(size / parts, format),
			width: max === 0 ? 0 : Math.min(100, (Math.abs(size) / max) * 100),
			negative: size < 0,
			...written(row, reading),
		};
		return { bar, selection, place, other: isMark(row[0] ?? null) };
	});
}

type Row = ReturnType<typeof barsOf>[number];

/**
 * A Breakdown's rows as they are drawn: its first groups, the button that draws the rest, then
 * Other, as a table draws them. Where the answer leaves groups out and has no Other to say so,
 * a note says it once all it holds are drawn.
 */
function useDrawnRows(
	view: DrillGroupedView,
	rows: readonly Row[],
	at: { rows: RefObject<HTMLElement | null>; row: string },
) {
	const format = useDashboards();
	const { limit, first, drawMore, drawFirst } = useRowLimit(view.answer, true, BREAKDOWN_FIRST);
	const groups = rows.filter((row) => !row.other);
	const hidden = Math.max(0, groups.length - limit);
	const cut = view.answer.status === "truncated" && hidden === 0;
	const more = (
		<>
			<MoreRows
				hidden={hidden}
				of={groups.length}
				first={first}
				onMore={drawMore}
				onFirst={drawFirst}
				{...at}
				tile={format}
				className="dd-lines-more"
			/>
			{cut && <p className="dd-tile-note">{format.messages.firstRows(groups.length)}</p>}
		</>
	);
	return {
		groups: groups.slice(0, limit),
		more: groups.length > first || cut ? more : null,
		other: rows.filter((row) => row.other),
	};
}

/** A mark that a row opens: drawn, never said. */
const GO = (
	<svg viewBox="0 0 10 10" width="10" height="10" fill="none" aria-hidden="true">
		<path
			d="M3.5 1.5 7 5 3.5 8.5"
			stroke="currentColor"
			strokeWidth="1.6"
			strokeLinecap="round"
			strokeLinejoin="round"
		/>
	</svg>
);

/**
 * One row: its name, then its bar to scale, its value and its share, each in a column of its
 * own, as a dashboard's table draws a bar beside a number; a button, marked as one, when it
 * goes deeper.
 */
function BarRow(props: {
	bar: Bar;
	selection: string | undefined;
	onOpen: (selection: string) => void;
}) {
	const { bar, selection } = props;
	const body = (
		<>
			<span className="dd-drill-bar-name">{bar.name}</span>
			<span className="dd-drill-bar-track" aria-hidden="true">
				<span
					className="dd-drill-bar"
					data-negative={bar.negative}
					style={{ inlineSize: `${bar.width}%` }}
				/>
			</span>
			<span className="dd-drill-bar-value">{bar.text}</span>
			{bar.share === undefined ? null : <span className="dd-drill-bar-share">{bar.share}</span>}
			<span className="dd-drill-bar-go dd-direction">{selection === undefined ? null : GO}</span>
		</>
	);
	// The accessible name says what the row shows, each part apart: "Ada Park, 14, 60%".
	const label = [bar.name, bar.text, ...(bar.share === undefined ? [] : [bar.share])].join(", ");
	if (selection === undefined) return <div className="dd-drill-bar-row">{body}</div>;
	return (
		<button
			type="button"
			className="dd-drill-bar-row"
			aria-label={label}
			onClick={() => {
				props.onOpen(selection);
			}}
		>
			{body}
		</button>
	);
}

/** A Breakdown of the change's total row and where its before and change sit, when it has one to say. */
function comparedTotal(view: DrillGroupedView) {
	const total = view.answer.rows.find((row) => isAll(row));
	const { columns } = view.answer;
	const before = columns.findIndex((c) => c.id === "c1");
	const change = columns.findIndex((c) => c.id === "c2");
	// Only a comparison answer can supply a total for the two periods.
	if (view.change !== true || total === undefined || before < 0 || change < 0) return;
	return { total, before, change };
}

/**
 * A Breakdown of the change's column heads: the field, then the two periods (each as its dates,
 * so a reader knows which is which), then the change. Without the periods, "Now" and "Before".
 */
function changeHeads(view: DrillGroupedView, format: Format) {
	const { messages } = format;
	const zone = view.answer.receipt.calendar.timezone;
	const now = view.answer.receipt.range;
	const before = view.answer.compare?.range;
	return {
		field: view.answer.columns[0]?.label ?? "",
		now: now === undefined ? (messages.drillNowHead ?? "Now") : formatPeriod(now, format, zone),
		before:
			before === undefined
				? (messages.drillBeforeHead ?? "Before")
				: formatPeriod(before, format, zone),
		change: messages.drillChangeHead ?? "Change",
	};
}

/** The whole change in a Breakdown of the change, from its total row, as a row of the table. */
function totalRow(view: DrillGroupedView, entry: string | undefined, format: Format): Bar["cells"] {
	const compared = comparedTotal(view);
	if (compared === undefined) return;
	const { total, before, change } = compared;
	const { columns } = view.answer;
	const at = lineAt(view, entry);
	return {
		now: formatCell(total[at] ?? null, columns[at], format),
		before: formatCell(total[before] ?? null, columns[at], format),
		change: signedChange(total[change] ?? null, columns[at], format),
	};
}

function ChangeCells({ now, before, change }: NonNullable<Bar["cells"]>) {
	return (
		<>
			<td className="dd-drill-cell">{now}</td>
			<td className="dd-drill-cell dd-quiet-cell">{before}</td>
			<td className="dd-drill-cell">{change}</td>
		</>
	);
}

/** A Breakdown of the change as a table: a group's value now, before and its change, under the periods' dates. */
function ChangeTable(props: {
	view: DrillGroupedView;
	entry?: string | undefined;
	bars: readonly Row[];
	onOpen: (selection: string) => void;
}) {
	const format = useDashboards();
	const [byNow, setByNow] = useState(false);
	const { rows, columns } = props.view.answer;
	const line = lineColumn(props.view, props.entry);
	const byPlace = new Map(props.bars.map((row) => [row.place, row]));
	const sorted =
		byNow && line
			? orderOf(rows, columns, { sort: { id: line.id, way: "descending" } }).flatMap(
					(place) => byPlace.get(place) ?? [],
				)
			: props.bars;
	const heads = changeHeads(props.view, format);
	const total = totalRow(props.view, props.entry, format);
	const body = useRef<HTMLTableSectionElement>(null);
	const drawn = useDrawnRows(props.view, sorted, { rows: body, row: "tr" });
	const rowOf = ({ bar, selection, place }: Row) =>
		bar.cells && (
			<tr key={place}>
				<th scope="row">
					{selection === undefined ? (
						bar.name
					) : (
						<button
							type="button"
							aria-label={`${bar.name}, ${bar.text}`}
							onClick={() => {
								props.onOpen(selection);
							}}
						>
							{bar.name} <span className="dd-drill-bar-go dd-direction">{GO}</span>
						</button>
					)}
				</th>
				<ChangeCells {...bar.cells} />
			</tr>
		);
	return (
		<table className="dd-drill-change" aria-label={format.messages.drillViews.breakdown}>
			<thead>
				<tr>
					{/* For a screen reader: the field picked, right over the table, says it to the eye. */}
					<th scope="col">
						<span className="dd-sr-only">{heads.field}</span>
					</th>
					<th scope="col" aria-sort={byNow ? "descending" : undefined}>
						<button
							type="button"
							onClick={() => {
								setByNow(true);
							}}
						>
							{heads.now} {byNow && <span aria-hidden="true">↓</span>}
						</button>
					</th>
					<th scope="col">{heads.before}</th>
					<th scope="col" aria-sort={byNow ? undefined : "other"}>
						<button
							type="button"
							onClick={() => {
								setByNow(false);
							}}
						>
							{heads.change}
							{!byNow && ` · ${format.messages.drillLargestMoveFirst ?? "largest move first"}`}
						</button>
					</th>
				</tr>
			</thead>
			<tbody ref={body}>
				{drawn.groups.map(rowOf)}
				{drawn.more && (
					<tr>
						<td colSpan={4}>{drawn.more}</td>
					</tr>
				)}
				{drawn.other.map(rowOf)}
			</tbody>
			{total && (
				<tfoot>
					<tr>
						<th scope="row">{format.messages.total}</th>
						<ChangeCells {...total} />
					</tr>
				</tfoot>
			)}
		</table>
	);
}

/**
 * What a Breakdown's columns are, over its rows: the value, and the share where its rows have
 * one. The field is not said again: the one picked, right over the rows, says it. For the
 * eye: a row's own name says its value to a screen reader.
 */
function BarsHead(props: { view: DrillGroupedView; entry: string | undefined; shares: boolean }) {
	const { messages } = useDashboards();
	const { columns } = props.view.answer;
	return (
		<li className="dd-drill-bars-head" aria-hidden="true">
			<span />
			<span />
			<span>{columns[lineAt(props.view, props.entry)]?.label}</span>
			{props.shares ? <span>{messages.drillShareHead ?? ENGLISH_DRILL.drillShareHead}</span> : null}
			<span />
		</li>
	);
}

/** A breakdown shows groups and their changes. A trend shows the same values in time order. */
export function Bars(props: {
	view: DrillGroupedView;
	entry?: string;
	/** The step's summary: where its line adds up, each row says its share of it. */
	summary?: DrillSummary | undefined;
	onOpen: (selection: string) => void;
}) {
	const format = useDashboards();
	const { view, summary } = props;
	const { messages } = format;
	const bars = barsOf(view, props.entry, format, wholeOf(view, props.entry, summary));
	const shares = bars.some(({ bar }) => bar.share !== undefined);
	// A bar that is a part of a whole (a share of the step, a rate) is drawn in its whole's track.
	const whole = shares || ofRates(view, props.entry);
	if (bars.length === 0)
		return (
			<p className="dd-tile-state">
				{view.search === undefined ? messages.drillNoGroups : messages.drillNoMatch}
			</p>
		);
	if (view.by === "trend")
		return (
			<Columns
				bars={bars}
				onOpen={props.onOpen}
				details={messages.drillHint}
				pages={messages.drillRecordPages}
				limitNote={
					view.answer.rows.length > MAX_DRILL_ROWS ? messages.drillReasons.ROW_CAP : undefined
				}
			/>
		);
	if (bars.some(({ bar }) => bar.cells !== undefined))
		return <ChangeTable view={view} entry={props.entry} bars={bars} onOpen={props.onOpen} />;
	return (
		<BarList
			view={view}
			entry={props.entry}
			bars={bars}
			shares={shares}
			whole={whole}
			onOpen={props.onOpen}
		/>
	);
}

/** A Breakdown's groups as bars, one under the other. */
function BarList(props: {
	view: DrillGroupedView;
	entry: string | undefined;
	bars: readonly Row[];
	shares: boolean;
	whole: boolean;
	onOpen: (selection: string) => void;
}) {
	const { view, shares } = props;
	const list = useRef<HTMLUListElement>(null);
	const drawn = useDrawnRows(view, props.bars, { rows: list, row: ":scope > li[data-row]" });
	const rowOf = ({ bar, selection, place }: Row) => (
		<li key={place} data-row="">
			<BarRow bar={bar} selection={selection} onOpen={props.onOpen} />
		</li>
	);
	return (
		<ul
			ref={list}
			className="dd-drill-bars"
			data-by={view.by}
			data-change={view.change === true}
			data-shares={shares || undefined}
			data-whole={props.whole || undefined}
		>
			<BarsHead view={view} entry={props.entry} shares={shares} />
			{drawn.groups.map(rowOf)}
			{drawn.more && <li className="dd-drill-bars-more">{drawn.more}</li>}
			{drawn.other.map(rowOf)}
		</ul>
	);
}

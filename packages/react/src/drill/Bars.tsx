import {
	type DrillGroupedView,
	isMark,
	MAX_DRILL_ROWS,
	parseTextTime,
	type ResultCell,
	type ResultColumn,
	roleOf,
	type TimeBucket,
} from "@derive-to/dashboards-core";
import { signedChange } from "../change-text";
import { useDashboards } from "../context";
import { ENGLISH } from "../english";
import { formatCell, plotValue } from "../format";
import { formatPeriod } from "../format-time";
import { formatFull } from "../headline";
import { rowEntry } from "./state";
import { Columns } from "./Trend";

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

export type Bar = {
	name: string;
	note?: string | undefined;
	width: number;
	negative: boolean;
	text: string;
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
	const now = formatFull(row[r.at] ?? null, column, r.format);
	if (!r.compared) return { text: now };
	if ((row[r.before] ?? null) === null)
		return { text: now, cells: { now, before: "–", change: "–" } };
	const before = formatFull(row[r.before] ?? null, column, r.format);
	const change = signedChange(row[r.change] ?? null, column, r.format);
	return {
		text: r.format.messages.drillChange(now, before, change),
		cells: { now, before, change },
	};
}

/**
 * Each row as a bar: sized by its value, or for a Breakdown of the change by its change, and
 * read as the value, or as now, before and the change. A total is not drawn.
 */
function barsOf(view: DrillGroupedView, entry: string | undefined, format: Format) {
	const { columns } = view.answer;
	const at = lineAt(view, entry);
	const before = columns.findIndex((c) => c.id === "c1");
	const rows = view.answer.rows
		.map((row, i) => ({ row, selection: rowEntry(view.drill, i) }))
		.filter(({ row }) => !isAll(row));
	// With nothing in the period before, there is no change to size by: bars read the value.
	const change = columns.findIndex((c) => c.id === "c2");
	const compared = view.change === true && rows.some(({ row }) => (row[change] ?? null) !== null);
	const sized = compared ? change : at;
	const max = Math.max(0, ...rows.map(({ row }) => Math.abs(plotValue(row[sized] ?? null) ?? 0)));
	const reading: Reading = { at, before, change, compared, columns, format };
	const notes = partialNotes(view, format);
	return rows.map(({ row, selection }) => {
		const size = plotValue(row[sized] ?? null) ?? 0;
		const bar: Bar = {
			name: rowName(view, row, format),
			note: typeof row[0] === "string" ? notes.get(row[0]) : undefined,
			width: max === 0 ? 0 : (Math.abs(size) / max) * 100,
			negative: size < 0,
			...written(row, reading),
		};
		return { bar, selection };
	});
}

/** One bar: its name, its bar to scale, its value; a button when it goes deeper. */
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
		</>
	);
	// The accessible name keeps the name and the value apart: "Ada Park, 14".
	const label = `${bar.name}, ${bar.text}`;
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
	// Nothing to compare with (no total, or nothing in the period before): nothing to say.
	if (view.change !== true || total === undefined || change < 0) return;
	return (total[before] ?? null) === null ? undefined : { total, before, change };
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
		now: formatFull(total[at] ?? null, columns[at], format),
		before: formatFull(total[before] ?? null, columns[at], format),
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
	bars: ReturnType<typeof barsOf>;
	onOpen: (selection: string) => void;
}) {
	const format = useDashboards();
	const heads = changeHeads(props.view, format);
	const total = totalRow(props.view, props.entry, format);
	return (
		<table className="dd-drill-change" aria-label={format.messages.drillViews.breakdown}>
			<thead>
				<tr>
					<th scope="col">{heads.field}</th>
					<th scope="col">{heads.now}</th>
					<th scope="col">{heads.before}</th>
					<th scope="col">{heads.change}</th>
				</tr>
			</thead>
			<tbody>
				{props.bars.map(
					({ bar, selection }, i) =>
						bar.cells && (
							// biome-ignore lint/suspicious/noArrayIndexKey: rows are in the answer's own order.
							<tr key={i}>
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
											{bar.name}
										</button>
									)}
								</th>
								<ChangeCells {...bar.cells} />
							</tr>
						),
				)}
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

/** A breakdown shows groups and their changes. A trend shows the same values in time order. */
export function Bars(props: {
	view: DrillGroupedView;
	entry?: string;
	onOpen: (selection: string) => void;
}) {
	const format = useDashboards();
	const { view } = props;
	const { messages } = format;
	const bars = barsOf(view, props.entry, format);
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
		<>
			<ul className="dd-drill-bars" data-by={view.by} data-change={view.change === true}>
				{bars.map(({ bar, selection }, i) => (
					// biome-ignore lint/suspicious/noArrayIndexKey: an answer's rows are in its own order; a row's place is its identity.
					<li key={i}>
						<BarRow bar={bar} selection={selection} onOpen={props.onOpen} />
					</li>
				))}
			</ul>
		</>
	);
}

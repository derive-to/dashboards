import {
	type DrillGroupedView,
	isMark,
	MAX_DRILL_ROWS,
	parseTextTime,
	type ResultCell,
	roleOf,
	type TimeBucket,
} from "@derive-to/dashboards-core";
import { useDashboards } from "../context";
import { ENGLISH } from "../english";
import { bucketText, formatCell, plotValue } from "../format";
import { rowEntry } from "./state";
import { Columns } from "./Trend";

type Format = ReturnType<typeof useDashboards>;

/** A row's name: its time bucket or its group, as the tile names it ("No assignee" for no value). */
function rowName(view: DrillGroupedView, row: readonly ResultCell[], format: Format) {
	const [cell = null] = row;
	const [column] = view.answer.columns;
	return isMark(cell) || cell === null || cell === ""
		? markName(cell, column?.label ?? "", format)
		: valueName(cell, column, { ...format, timeZone: view.answer.receipt.calendar.timezone });
}

/** Other, Total, or "No assignee" for a group with no value. */
const markName = (cell: ResultCell, label: string, format: Format) =>
	isMark(cell)
		? cell.mark === "other"
			? format.messages.other
			: format.messages.total
		: format.messages.drillNone(label);

/** A group's value as the tile names it: a time bucket at its grain, else the formatted value. */
function valueName(
	cell: ResultCell,
	column: DrillGroupedView["answer"]["columns"][number] | undefined,
	format: Format & { timeZone: string },
) {
	if (column?.grain !== undefined && typeof cell === "string")
		return bucketText(cell, column.grain, format);
	return formatCell(cell, column, format);
}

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
};

/** A change with its sign: "+6" when it went up. */
const signed = (text: string, size: number) =>
	size > 0 && !text.startsWith("+") ? `+${text}` : text;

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
	const text = (row: readonly ResultCell[], i: number) =>
		formatCell(row[i] ?? null, columns[i], format);
	const notes = partialNotes(view, format);
	return rows.map(({ row, selection }) => {
		const size = plotValue(row[sized] ?? null) ?? 0;
		const bar: Bar = {
			name: rowName(view, row, format),
			note: typeof row[0] === "string" ? notes.get(row[0]) : undefined,
			width: max === 0 ? 0 : (Math.abs(size) / max) * 100,
			negative: size < 0,
			text:
				compared && (row[before] ?? null) !== null
					? format.messages.drillChange(
							text(row, at),
							formatCell(row[before] ?? null, columns[at], format),
							signed(text(row, sized), size),
						)
					: text(row, at),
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

/** The whole change in a Breakdown of the change: "vs 169, +33", from its total row. */
function changeLine(
	view: DrillGroupedView,
	entry: string | undefined,
	format: Format,
): string | undefined {
	const compared = comparedTotal(view);
	if (compared === undefined) return undefined;
	const { total, before, change } = compared;
	const { columns } = view.answer;
	const at = lineAt(view, entry);
	const size = plotValue(total[change] ?? null) ?? 0;
	return format.messages.drillVersus(
		formatCell(total[before] ?? null, columns[at], format),
		signed(formatCell(total[change] ?? null, columns[change], format), size),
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
	const change = changeLine(view, props.entry, format);
	return (
		<>
			{change === undefined ? null : <p className="dd-drill-versus">{change}</p>}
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

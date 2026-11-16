import { type DrillGroupedView, isMark, type ResultCell, roleOf } from "@derive-to/dashboards-core";
import { useDashboards } from "../context";
import { formatBucket, formatCell, plotValue } from "../format";
import { rowEntry } from "./state";

type Format = ReturnType<typeof useDashboards>;

/** A row's name: its time bucket or its group, as the tile names it ("No assignee" for no value). */
function rowName(view: DrillGroupedView, row: readonly ResultCell[], format: Format) {
	const [cell = null] = row;
	const [column] = view.answer.columns;
	return isMark(cell) || cell === null || cell === ""
		? markName(cell, column?.label ?? "", format)
		: valueName(cell, column, format);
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
	format: Format,
) {
	if (column?.grain !== undefined && typeof cell === "string")
		return formatBucket(cell, column.grain, format.locale);
	return formatCell(cell, column, format);
}

/** The line's column: the one named, else the first value column. */
const lineAt = (view: DrillGroupedView, entry: string | undefined) => {
	const named = view.answer.columns.findIndex((c) => c.id === entry);
	return named >= 0 ? named : view.answer.columns.findIndex((c) => roleOf(c) === "measure");
};

type Bar = { name: string; width: number; negative: boolean; text: string };

/** A change with its sign: "+6" when it went up. */
const signed = (text: string, size: number) =>
	size > 0 && !text.startsWith("+") ? `+${text}` : text;

const isAll = (row: readonly ResultCell[]) => row.some((c) => isMark(c) && c.mark === "all");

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
	return rows.map(({ row, selection }) => {
		const size = plotValue(row[sized] ?? null) ?? 0;
		const bar: Bar = {
			name: rowName(view, row, format),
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

/** Over time as columns, oldest to newest: each bucket a column to scale, a button when it goes deeper. */
function Columns(props: { bars: ReturnType<typeof barsOf>; onOpen: (selection: string) => void }) {
	return (
		<ol className="dd-drill-columns">
			{props.bars.map(({ bar, selection }, i) => {
				const label = `${bar.name}, ${bar.text}`;
				const column = (
					<span
						className="dd-drill-column"
						data-negative={bar.negative}
						style={{ blockSize: `${Math.max(bar.width, 2)}%` }}
					/>
				);
				return (
					// biome-ignore lint/suspicious/noArrayIndexKey: buckets are in time order; a bucket's place is its identity.
					<li key={i} title={label}>
						{selection === undefined ? (
							<span role="img" aria-label={label}>
								{column}
							</span>
						) : (
							<button
								type="button"
								aria-label={label}
								onClick={() => {
									props.onOpen(selection);
								}}
							>
								{column}
							</button>
						)}
					</li>
				);
			})}
		</ol>
	);
}

/**
 * A Breakdown as a list of bars, or Over time as columns: each group or bucket with its value
 * to scale and, when it drills, a button that goes one step deeper. A total is not drawn; a
 * Breakdown of the change says the whole change first.
 */
export function Bars(props: {
	view: DrillGroupedView;
	entry?: string;
	onOpen: (selection: string) => void;
}) {
	const format = useDashboards();
	const { view } = props;
	const bars = barsOf(view, props.entry, format);
	if (bars.length === 0)
		return (
			<p className="dd-tile-state">
				{view.search === undefined ? format.messages.drillNoGroups : format.messages.drillNoMatch}
			</p>
		);
	if (view.by === "trend") return <Columns bars={bars} onOpen={props.onOpen} />;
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

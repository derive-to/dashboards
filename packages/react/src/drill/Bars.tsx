import { type DrillGroupedView, isMark, type ResultCell } from "@derive-to/dashboards-core";
import { useDashboards } from "../context";
import { formatBucket, formatCell, plotValue } from "../format";

/** A row's name: its time bucket or its group, as a table reads it ("None" for no value). */
function rowName(
	view: DrillGroupedView,
	row: readonly ResultCell[],
	format: ReturnType<typeof useDashboards>,
) {
	const [cell = null] = row;
	const [column] = view.answer.columns;
	if (isMark(cell)) return cell.mark === "other" ? format.messages.other : format.messages.total;
	if (cell === null || cell === "") return format.messages.empty;
	if (column?.grain !== undefined && typeof cell === "string")
		return formatBucket(cell, column.grain, format.locale);
	return formatCell(cell, column, format);
}

/** The line's column: the first value column, or the one named. */
const lineAt = (view: DrillGroupedView, entry: string | undefined) => {
	const named = view.answer.columns.findIndex((c) => c.id === entry);
	return named >= 0 ? named : view.answer.columns.findIndex((c) => c.id.startsWith("m"));
};

type Bar = { name: string; width: number; negative: boolean; text: string };

/** One bar: its name, its bar to scale, its value; a button when it goes deeper. */
function BarRow(props: {
	bar: Bar;
	selection: string | null;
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
	if (selection === null) return <div className="dd-drill-bar-row">{body}</div>;
	return (
		<button
			type="button"
			className="dd-drill-bar-row"
			onClick={() => {
				props.onOpen(selection);
			}}
		>
			{body}
		</button>
	);
}

/** A change with its sign: "+6" when it went up. */
const signed = (text: string, size: number) =>
	size > 0 && !text.startsWith("+") ? `+${text}` : text;

/**
 * Each row as a bar: sized by its value, or for a Breakdown of the change by its change, and
 * read as the value, or as now, before and the change.
 */
function barsOf(
	view: DrillGroupedView,
	entry: string | undefined,
	format: ReturnType<typeof useDashboards>,
) {
	const { columns } = view.answer;
	const at = lineAt(view, entry);
	const sized = view.change === true ? columns.findIndex((c) => c.id === "c2") : at;
	const before = columns.findIndex((c) => c.id === "c1");
	const rows = view.answer.rows
		.map((row, i) => ({ row, selection: view.selections[i] ?? null }))
		.filter(({ row }) => !row.some((c) => isMark(c) && c.mark === "all"));
	const max = Math.max(0, ...rows.map(({ row }) => Math.abs(plotValue(row[sized] ?? null) ?? 0)));
	const text = (row: readonly ResultCell[], i: number) =>
		formatCell(row[i] ?? null, columns[i], format);
	return rows.map(({ row, selection }) => {
		const size = plotValue(row[sized] ?? null) ?? 0;
		const bar: Bar = {
			name: rowName(view, row, format),
			width: max === 0 ? 0 : (Math.abs(size) / max) * 100,
			negative: size < 0,
			// A row with no value before (Other, whose groups the period before need not share) reads as its value.
			text:
				view.change === true && (row[before] ?? null) !== null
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

/**
 * A Breakdown or Over time as a list of bars: each group or bucket with its value, its bar to
 * scale, and, when it drills, a button that goes one step deeper. A total is not drawn.
 */
export function Bars(props: {
	view: DrillGroupedView;
	entry?: string;
	onOpen: (selection: string) => void;
}) {
	const format = useDashboards();
	const bars = barsOf(props.view, props.entry, format);
	if (bars.length === 0) return <p className="dd-tile-state">{format.messages.drillNoItems}</p>;
	return (
		<ul className="dd-drill-bars" data-by={props.view.by} data-change={props.view.change === true}>
			{bars.map(({ bar, selection }, i) => (
				// biome-ignore lint/suspicious/noArrayIndexKey: an answer's rows are in its own order; a row's place is its identity.
				<li key={i}>
					<BarRow bar={bar} selection={selection} onOpen={props.onOpen} />
				</li>
			))}
		</ul>
	);
}

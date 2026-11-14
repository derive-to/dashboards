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

/** One bar: its name, its bar to scale, its value; a button when it goes deeper. */
function BarRow(props: {
	view: DrillGroupedView;
	row: readonly ResultCell[];
	at: number;
	scale: { max: number; selection: string | null; onOpen: (selection: string) => void };
}) {
	const format = useDashboards();
	const { view, row, at, scale } = props;
	const value = plotValue(row[at] ?? null) ?? 0;
	const width = scale.max === 0 ? 0 : (Math.abs(value) / scale.max) * 100;
	const body = (
		<>
			<span className="dd-drill-bar-name">{rowName(view, row, format)}</span>
			<span className="dd-drill-bar-track" aria-hidden="true">
				<span className="dd-drill-bar" style={{ inlineSize: `${width}%` }} />
			</span>
			<span className="dd-drill-bar-value">
				{formatCell(row[at] ?? null, view.answer.columns[at], format)}
			</span>
		</>
	);
	const { selection } = scale;
	if (selection === null) return <div className="dd-drill-bar-row">{body}</div>;
	return (
		<button
			type="button"
			className="dd-drill-bar-row"
			onClick={() => {
				scale.onOpen(selection);
			}}
		>
			{body}
		</button>
	);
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
	const { view } = props;
	const at = lineAt(view, props.entry);
	const rows = view.answer.rows
		.map((row, i) => ({ row, selection: view.selections[i] ?? null }))
		.filter(({ row }) => !row.some((c) => isMark(c) && c.mark === "all"));
	const max = Math.max(0, ...rows.map(({ row }) => Math.abs(plotValue(row[at] ?? null) ?? 0)));
	if (rows.length === 0) return <p className="dd-tile-state">{format.messages.drillNoItems}</p>;
	return (
		<ul className="dd-drill-bars" data-by={view.by}>
			{rows.map(({ row, selection }, i) => (
				// biome-ignore lint/suspicious/noArrayIndexKey: an answer's rows are in its own order; a row's place is its identity.
				<li key={i}>
					<BarRow view={view} row={row} at={at} scale={{ max, selection, onOpen: props.onOpen }} />
				</li>
			))}
		</ul>
	);
}

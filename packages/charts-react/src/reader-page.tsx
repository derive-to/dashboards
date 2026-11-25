import { type CSSProperties, useId, useState } from "react";
import type { Table, TableRow } from "./table";

/** Words for navigating a chart table that needs more than one page. */
export type ReaderPages = {
	previous: string;
	next: string;
	range: (first: number, last: number, total: number, axis: "rows" | "columns") => string;
};
const ENGLISH: ReaderPages = {
	previous: "Previous page",
	next: "Next page",
	range: (first, last, total, axis) =>
		`${axis === "rows" ? "Rows" : "Columns"} ${String(first)}–${String(last)} of ${String(total)}`,
};
type Props = {
	table: Table;
	caption: string | undefined;
	/** The table's name when it has no caption: what the chart is. */
	name: string;
	noValue: string;
	words: ReaderPages | undefined;
	hidden: CSSProperties;
};

/**
 * Bound the mounted cells in both directions. Each page is a rectangle of the original table,
 * and only its rows are made: a table of 10,000 rows writes the values of one page.
 */
const CELLS = 512;
const WIDE = 32;
const TALL = 100;

function windowOf(data: Table, chosen: number) {
	const width = Math.max(1, Math.min(WIDE, data.columns.length));
	const height = Math.min(TALL, Math.floor(CELLS / width));
	const across = Math.max(1, Math.ceil(data.columns.length / width));
	const pages = across * Math.ceil(data.size / height);
	const page = Math.max(0, Math.min(chosen, pages - 1));
	const left = (page % across) * width;
	const top = Math.floor(page / across) * height;
	return {
		page,
		pages,
		left,
		top,
		across,
		rows: Array.from({ length: Math.max(0, Math.min(height, data.size - top)) }, (_r, i) =>
			data.row(top + i),
		).filter((row): row is TableRow => row !== undefined),
		columns: data.columns.slice(left, left + width),
	};
}

type Window = ReturnType<typeof windowOf>;

/** What heads a grid's table: what its values are, and the words over its rows' names and its columns'. */
type Heads = Pick<Table, "heading" | "down" | "across">;

function Grid({
	view,
	caption,
	noValue,
	id,
	heads,
}: {
	view: Window;
	caption: string | { name: string };
	noValue: string;
	id: string;
	heads: Heads;
}) {
	// A table is named by its caption; with none, by what the chart is, so it is never unnamed.
	const named = typeof caption === "string" ? {} : { "aria-label": caption.name };
	return (
		<table id={id} {...named}>
			{typeof caption === "string" ? <caption>{caption}</caption> : null}
			<thead>
				{/* The word over the columns' names (the field that runs across), over all of them. */}
				{heads.across === undefined ? null : (
					<tr>
						<td />
						<th scope="colgroup" colSpan={view.columns.length}>
							{heads.across}
						</th>
					</tr>
				)}
				<tr>
					{/* The first cell heads the rows' names with the word the picture writes over them (the
					    field that runs down); with none, it says what the values are, and heads nothing. */}
					{heads.down === undefined ? <td>{heads.heading}</td> : <th scope="col">{heads.down}</th>}
					{view.columns.map((column) => (
						<th key={column.key} scope="col">
							{column.label}
						</th>
					))}
				</tr>
			</thead>
			<tbody>
				{view.rows.map((row) => (
					<tr key={row.key}>
						<th scope="row">{row.label}</th>
						{view.columns.map((column, i) => (
							<td key={column.key}>{row.cells[view.left + i] ?? noValue}</td>
						))}
					</tr>
				))}
			</tbody>
		</table>
	);
}

type Controls = {
	view: Window;
	data: Table;
	words: ReaderPages;
	choose: (page: number) => void;
	focus: (focused: boolean) => void;
	id: string;
};

function pageLabel(view: Window, data: Table, words: ReaderPages) {
	return [
		words.range(view.top + 1, view.top + view.rows.length, data.size, "rows"),
		...(view.across === 1
			? []
			: [
					words.range(
						view.left + 1,
						view.left + view.columns.length,
						data.columns.length,
						"columns",
					),
				]),
	].join(". ");
}

function PageControls({ view, data, words, choose, focus, id }: Controls) {
	if (view.pages <= 1) return null;
	return (
		<div>
			<span aria-live="polite">{pageLabel(view, data, words)}</span>{" "}
			{(
				[
					[-1, words.previous],
					[1, words.next],
				] as const
			).map(([step, text]) => {
				const target = view.page + step;
				const disabled = target < 0 || target >= view.pages;
				return (
					<button
						key={step}
						type="button"
						aria-controls={id}
						aria-disabled={disabled}
						onFocus={() => {
							focus(true);
						}}
						onBlur={() => {
							focus(false);
						}}
						onKeyDown={(event) => {
							event.stopPropagation();
						}}
						onClick={() => {
							if (!disabled) choose(target);
						}}
					>
						{text}
					</button>
				);
			})}
		</div>
	);
}

export function ReaderPage({
	table: data,
	caption,
	name,
	noValue,
	words = ENGLISH,
	hidden,
}: Props) {
	const [chosen, choose] = useState(0);
	const [focused, focus] = useState(false);
	const id = useId();
	const view = windowOf(data, chosen);
	return (
		<div
			className={focused ? "dd-c-reader-open" : "dd-sr-only"}
			style={focused ? openStyle : hidden}
		>
			<PageControls view={view} data={data} words={words} choose={choose} focus={focus} id={id} />
			<Grid view={view} caption={caption ?? { name }} noValue={noValue} heads={data} id={id} />
		</div>
	);
}

/** Keyboard focus reveals the same controls and cells to a sighted reader, even without theme.css. */
const openStyle: CSSProperties = {
	position: "absolute",
	inset: 0,
	zIndex: 2,
	overflow: "auto",
	padding: 8,
	background: "var(--dd-surface, Canvas)",
	color: "var(--dd-ink, CanvasText)",
};

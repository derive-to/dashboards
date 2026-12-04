import {
	displayOf,
	isMark,
	parseTextTime,
	type ResultCell,
	type ResultColumn,
	type Widget,
} from "@derive-to/dashboards-core";
import { memo, type ReactNode, useMemo, useRef } from "react";
import { agoText } from "../ago";
import { isValue } from "../columns";
import type { LinkComponent } from "../context";
import { RecordsInPlace } from "../drill/lazy";
import { formatCell, rawCellText } from "../format";
import { useNow } from "../now";
import { RowBody } from "../RowBody";
import { answerIds } from "./entries";
import type { TileRendererProps } from "./index";
import { listParts } from "./list-parts";
import { MoreRows, useRowLimit } from "./more-rows";
import { fitted } from "./props";

/**
 * How a list draws its rows, by the query's entry ids. Every key is optional: with none, the
 * first group is the title, the other groups the subtitle, and the last value the number.
 */
export type ListDisplay = {
	/** The entry shown as the row's title. */
	title?: string;
	/** Entries shown under the title, joined with a dot. */
	subtitle?: readonly string[];
	/** The entry whose initials make the row's avatar. */
	avatar?: string;
	/** The number at the end of the row. */
	meta?: string;
	/** A link per row, with `{entry}` replaced by that entry's value: "/a/{t}". */
	href?: string;
};

const initials = (text: string) =>
	text
		.split(/[\s._@-]+/u)
		.filter(Boolean)
		.slice(0, 2)
		.map((word) => word[0]?.toUpperCase())
		.join("");

/**
 * The line a row opens: the value it ends in, or, when it ends in something that is no value (the
 * time it happened, a name), the answer's last value, as a row with no end named ends in. A drill
 * is of a value: a group's id sent as its line is refused by the server.
 */
function lineOf(columns: readonly ResultColumn[], meta: string | undefined): string | undefined {
	const named = columns.find((c) => c.id === meta);
	return named !== undefined && isValue(named) ? named.id : columns.findLast((c) => isValue(c))?.id;
}

function readDisplay(widget: Widget, columns: readonly ResultColumn[]) {
	const display = displayOf("list", widget.display);
	const answerId = answerIds(widget);
	const id = (entry: string | undefined) => (entry === undefined ? undefined : answerId(entry));
	const parts = listParts(
		{
			title: id(display.title),
			subtitle: display.subtitle?.map((entry) => id(entry) ?? entry),
			avatar: id(display.avatar),
			meta: id(display.meta),
		},
		{
			groups: columns.filter((c) => !isValue(c)).map((c) => c.id),
			value: columns.findLast((c) => isValue(c))?.id,
		},
	);
	return {
		...parts,
		line: lineOf(columns, parts.meta),
		href: display.href?.replaceAll(
			/\{([^}]+)\}/gu,
			(_, entry: string) => `{${id(entry) ?? entry}}`,
		),
	};
}

type Line = {
	cells: readonly ResultCell[];
	at: (id: string | undefined) => number;
	props: TileRendererProps;
	/** The time now, once the page is in the browser (`useNow`). */
	now: number | undefined;
};

const text = ({ cells, at, props }: Line, id: string | undefined): string => {
	const index = at(id);
	if (index === -1) return "";
	const cell = cells[index] ?? null;
	return cell === null ? "" : formatCell(cell, props.answer.columns[index], props);
};

/** Whether a column holds instants: times that are no bucket of a grain. */
const holdsInstants = (column: ResultColumn | undefined) =>
	column?.type === "time" && column.grain === undefined;

/** A cell of a column of instants, in milliseconds; none for anything else. */
function instantOf(cell: ResultCell | undefined, column: ResultColumn | undefined) {
	const micros =
		typeof cell === "string" && holdsInstants(column) ? parseTextTime(cell) : undefined;
	return micros === undefined ? undefined : Number(micros / 1000n);
}

/**
 * What ends a row: its value as written, or, when that is an instant inside a week of now, how
 * long ago it was ("41 min. ago"), with the time itself as its title. A list of what just
 * happened is read by how recent each row is.
 */
function endOf(line: Line, id: string | undefined): { value: string; valueTitle?: string } {
	const value = text(line, id);
	const ago = agoOf(line, id);
	return ago === undefined ? { value } : { value: ago, valueTitle: value };
}

/** How long ago a row's end was, in words, when it is an instant and the clock is read; none otherwise. */
function agoOf(line: Line, id: string | undefined): string | undefined {
	const index = line.at(id);
	const instant = instantOf(line.cells[index], line.props.answer.columns[index]);
	return instant === undefined || line.now === undefined
		? undefined
		: agoText(instant, line.now, line.props.locale);
}

/** A row's link: each `{entry}` in the template becomes that entry's raw value, encoded. */
const linkOf = (template: string, line: Line): string | undefined => {
	let missing = false;
	const href = template.replaceAll(/\{([^}]+)\}/gu, (_, id: string) => {
		const raw = rawCellText(line.cells[line.at(id)]);
		if (raw === undefined) {
			missing = true;
			return "";
		}
		return encodeURIComponent(raw);
	});
	return missing ? undefined : href;
};

function Anchor(props: { href: string; link: LinkComponent | undefined; children: ReactNode }) {
	const Link = props.link;
	return Link === undefined ? (
		<a className="dd-lines-row" href={props.href}>
			{props.children}
		</a>
	) : (
		<Link className="dd-lines-row" href={props.href}>
			{props.children}
		</Link>
	);
}

/**
 * Rows as a list: an avatar, a title, a subtitle and one number, each row a link into the
 * app (`display.href`) or, without one, a drill like a table row. Summary rows are left out.
 * A long list draws its first rows, and more with each press of the button under them.
 */
/**
 * A list: each group a row (a title, its details, a figure), or with `records`, the tile's
 * records themselves, listed in place as its drill lists them.
 */
export function ListTile(props: TileRendererProps) {
	if (props.widget.display?.["records"] !== true) return <ListRows {...props} />;
	const state = props.drill?.items();
	return state === undefined ? (
		<p className="dd-tile-state">{props.messages.drillNoItems}</p>
	) : (
		// A new answer is a new list: its records start again from its own first page.
		<RecordsInPlace key={`${state.execution} ${JSON.stringify(state.origin)}`} state={state} />
	);
}

function ListRows(props: TileRendererProps) {
	const { answer } = props;
	// Read once for an answer, so a row can tell that nothing it draws from has changed.
	const shown = useMemo(
		() => readDisplay(props.widget, answer.columns),
		[props.widget, answer.columns],
	);
	const at = (id: string | undefined) => answer.columns.findIndex((c) => c.id === id);
	const rows = answer.rows.filter((cells) => !cells.some((cell) => isMark(cell)));
	const { limit, first, drawMore, drawFirst } = useRowLimit(answer, props.fit);
	const list = useRef<HTMLUListElement>(null);
	// The clock is read only for rows that end in an instant.
	const now = useNow(holdsInstants(answer.columns[at(shown.meta)]));
	return (
		<>
			<ul ref={list} className="dd-lines" {...fitted(props.fit)} tabIndex={-1}>
				{rows.slice(0, limit).map((cells) => (
					<ListRow key={JSON.stringify(cells)} line={{ cells, at, props, now }} shown={shown} />
				))}
			</ul>
			<MoreRows
				hidden={Math.max(0, rows.length - limit)}
				of={rows.length}
				first={first}
				onMore={drawMore}
				onFirst={drawFirst}
				rows={list}
				row=":scope > li"
				tile={props}
				className="dd-lines-more"
			/>
		</>
	);
}

type Shown = ReturnType<typeof readDisplay>;

type RowProps = { line: Line; shown: Shown };

/**
 * Whether a row drawn before would be drawn the same now: the same cells of the same tile, read
 * the same way, and the same words for how long ago. The clock ticks each minute for a list
 * that ends in times, and most of its rows say then what they said before ("3 hr. ago", a date
 * from last month): only the rows whose words the minute changed are drawn again.
 */
const sameRow = (a: RowProps, b: RowProps) =>
	a.shown === b.shown &&
	a.line.cells === b.line.cells &&
	a.line.props === b.line.props &&
	agoOf(a.line, a.shown.meta) === agoOf(b.line, b.shown.meta);

/** One row of the list: a link into the app where the widget names one, else a drill. */
const ListRow = memo(function ListRow({ line, shown }: RowProps) {
	const { cells, at, props } = line;
	const title = text(line, shown.title);
	const row = {
		title: title || props.messages.empty,
		meta: shown.subtitle.map((id) => text(line, id)).filter(Boolean),
		lead: shown.avatar === undefined ? undefined : initials(text(line, shown.avatar)),
		...endOf(line, shown.meta),
		valueLabel: props.answer.columns[at(shown.meta)]?.label,
	};
	const body = <RowBody row={row} />;
	const href = shown.href === undefined ? undefined : linkOf(shown.href, line);
	return (
		<li>
			{href === undefined ? (
				<div className="dd-lines-row" {...props.drill?.props(cells, shown.line)}>
					{body}
				</div>
			) : (
				<Anchor href={href} link={props.link}>
					{body}
				</Anchor>
			)}
		</li>
	);
}, sameRow);

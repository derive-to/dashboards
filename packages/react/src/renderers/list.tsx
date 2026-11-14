import {
	isMark,
	type ResultCell,
	type ResultColumn,
	type Widget,
} from "@derive-to/dashboards-core";
import type { ReactNode } from "react";
import type { LinkComponent } from "../context";
import { formatCell } from "../format";
import type { TileRendererProps } from "./index";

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

const asText = (value: unknown): string | undefined =>
	typeof value === "string" ? value : undefined;
const asList = (value: unknown): readonly string[] | undefined =>
	Array.isArray(value) && value.every((v) => typeof v === "string") ? value : undefined;

const isValue = (c: ResultColumn) => c.id.startsWith("m") || c.id.startsWith("c");

/** With no display, the first group is the title, the others the subtitle, the last value the number. */
function defaults(columns: readonly ResultColumn[]) {
	const groups = columns.filter((c) => !isValue(c)).map((c) => c.id);
	const meta = columns.findLast((c) => isValue(c))?.id;
	return { title: groups[0], subtitle: groups.slice(1), meta };
}

/**
 * The answer names a query's entries by place (m1.. measures, d1.. groups, c1.. calcs), as the
 * server runs it; `display` names them as the widget's query does. This maps one to the other.
 */
function answerIds(widget: Widget): ReadonlyMap<string, string> {
	const query = widget.queries["main"];
	if (query === undefined) return new Map();
	return new Map([
		...query.measures.map((entry, i) => [entry.id, `m${String(i + 1)}`] as const),
		...(query.dimensions ?? []).map((entry, i) => [entry.id, `d${String(i + 1)}`] as const),
		...(query.calc ?? []).map((entry, i) => [entry.id, `c${String(i + 1)}`] as const),
	]);
}

function readDisplay(widget: Widget, columns: readonly ResultColumn[]) {
	const display = widget.display ?? {};
	const ids = answerIds(widget);
	const id = (entry: string | undefined) =>
		entry === undefined ? undefined : (ids.get(entry) ?? entry);
	const fallback = defaults(columns);
	const href = asText(display["href"]);
	return {
		title: id(asText(display["title"])) ?? fallback.title,
		subtitle: asList(display["subtitle"])?.map((entry) => id(entry) ?? entry) ?? fallback.subtitle,
		avatar: id(asText(display["avatar"])),
		meta: id(asText(display["meta"])) ?? fallback.meta,
		href: href?.replaceAll(/\{([^}]+)\}/gu, (_, entry: string) => `{${id(entry) ?? entry}}`),
	};
}

type Line = {
	cells: readonly ResultCell[];
	at: (id: string | undefined) => number;
	props: TileRendererProps;
};

const text = ({ cells, at, props }: Line, id: string | undefined): string => {
	const index = at(id);
	if (index === -1) return "";
	const cell = cells[index] ?? null;
	return cell === null ? "" : formatCell(cell, props.answer.columns[index], props);
};

/** A row's link: each `{entry}` in the template becomes that entry's raw value, encoded. */
const linkOf = (template: string, line: Line): string | undefined => {
	let missing = false;
	const href = template.replaceAll(/\{([^}]+)\}/gu, (_, id: string) => {
		const cell = line.cells[line.at(id)];
		if (cell === undefined || cell === null || isMark(cell)) {
			missing = true;
			return "";
		}
		return encodeURIComponent(typeof cell === "object" ? cell.v : String(cell));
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
 */
export function ListTile(props: TileRendererProps) {
	const { answer } = props;
	const shown = readDisplay(props.widget, answer.columns);
	const at = (id: string | undefined) => answer.columns.findIndex((c) => c.id === id);
	const rows = answer.rows.filter((cells) => !cells.some((cell) => isMark(cell)));
	return (
		<ul className="dd-lines">
			{rows.map((cells) => {
				const line = { cells, at, props };
				const title = text(line, shown.title);
				const body = (
					<>
						{shown.avatar === undefined ? null : (
							<span className="dd-lines-avatar" aria-hidden="true">
								{initials(text(line, shown.avatar))}
							</span>
						)}
						<span className="dd-lines-text">
							<span className="dd-lines-title">{title || props.messages.empty}</span>
							<span className="dd-lines-sub">
								{shown.subtitle
									.map((id) => text(line, id))
									.filter(Boolean)
									.join(" · ")}
							</span>
						</span>
						<span className="dd-lines-meta">{text(line, shown.meta)}</span>
					</>
				);
				const href = shown.href === undefined ? undefined : linkOf(shown.href, line);
				return (
					<li key={JSON.stringify(cells)}>
						{href === undefined ? (
							<div className="dd-lines-row" {...props.drill?.props(cells)}>
								{body}
							</div>
						) : (
							<Anchor href={href} link={props.link}>
								{body}
							</Anchor>
						)}
					</li>
				);
			})}
		</ul>
	);
}

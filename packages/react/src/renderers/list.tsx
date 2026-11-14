import { isMark, type ResultCell, type ResultColumn } from "@derive-to/dashboards-core";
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

function readDisplay(display: Record<string, unknown> = {}, columns: readonly ResultColumn[]) {
	const fallback = defaults(columns);
	return {
		title: asText(display["title"]) ?? fallback.title,
		subtitle: asList(display["subtitle"]) ?? fallback.subtitle,
		avatar: asText(display["avatar"]),
		meta: asText(display["meta"]) ?? fallback.meta,
		href: asText(display["href"]),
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
	const shown = readDisplay(props.widget.display, answer.columns);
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

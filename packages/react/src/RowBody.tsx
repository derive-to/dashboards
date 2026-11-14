import type { ReactNode } from "react";

/**
 * What one row of a list shows, for a drill's Items and the list widget alike: a title, a meta
 * line, an optional lead (an avatar), badge and trailing value, and a chevron when it opens.
 */
export type RowContent = {
	title: string;
	meta: readonly string[];
	badge?: { text: string; tone?: string | undefined } | undefined;
	/** Before the text: an avatar's initials. */
	lead?: string | undefined;
	/** After the text: one number. */
	value?: string | undefined;
	/** The row opens something: a chevron says so. */
	opens?: boolean;
};

/** The class names of one family of rows: `dd-item-*` (Items) or `dd-lines-*` (the list widget). */
const CLASSES = {
	item: {
		lead: "dd-item-lead",
		text: "dd-item-text",
		title: "dd-item-title",
		meta: "dd-item-meta",
		value: "dd-item-value",
	},
	lines: {
		lead: "dd-lines-avatar",
		text: "dd-lines-text",
		title: "dd-lines-title",
		meta: "dd-lines-sub",
		value: "dd-lines-meta",
	},
} as const;

/** One row's parts, the one markup every list of rows shares. */
export function RowBody({
	row,
	family,
}: {
	row: RowContent;
	family: keyof typeof CLASSES;
}): ReactNode {
	const c = CLASSES[family];
	return (
		<>
			{row.lead === undefined ? null : (
				<span className={c.lead} aria-hidden="true">
					{row.lead}
				</span>
			)}
			<span className={c.text}>
				<strong className={c.title}>{row.title}</strong>
				{family === "item" && row.meta.length === 0 ? null : (
					<span className={c.meta}>{row.meta.join(" · ")}</span>
				)}
			</span>
			{row.badge === undefined ? null : (
				<span className="dd-item-badge" data-tone={row.badge.tone ?? "neutral"}>
					{row.badge.text}
				</span>
			)}
			{row.value === undefined ? null : <span className={c.value}>{row.value}</span>}
			{row.opens === true ? (
				<span className="dd-item-go" aria-hidden="true">
					›
				</span>
			) : null}
		</>
	);
}

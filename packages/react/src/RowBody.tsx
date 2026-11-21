import type { ReactNode } from "react";

/**
 * Display values for list tiles and drill records.
 */
export type RowContent = {
	title: string;
	meta: readonly string[];
	badge?: { text: string; tone?: string | undefined } | undefined;
	/** Before the text: an avatar's initials. */
	lead?: string | undefined;
	/** After the text: one number. */
	value?: string | undefined;
	valueLabel?: string | undefined;
	/** The value in full, a pointer away, where it is written short ("41 min. ago"). */
	valueTitle?: string | undefined;
};

/** A value of this many characters or fewer keeps its place at the end of a narrow row. */
const BRIEF = 12;

/** A list tile can carry a leading avatar and a trailing measure beside its title. */
export function RowBody({ row }: { row: RowContent }): ReactNode {
	return (
		<>
			{row.lead === undefined ? null : (
				<span className="dd-lines-avatar" aria-hidden="true">
					{row.lead}
				</span>
			)}
			<span className="dd-lines-text">
				<strong className="dd-lines-title">{row.title}</strong>
				{row.meta.length === 0 ? null : (
					<span className="dd-lines-sub">{row.meta.join(" · ")}</span>
				)}
			</span>
			{row.value === undefined ? null : (
				<span
					className="dd-lines-meta"
					title={row.valueTitle}
					data-brief={row.value.length <= BRIEF ? "true" : undefined}
				>
					{row.valueLabel !== undefined && <span className="dd-sr-only">{row.valueLabel} </span>}
					{row.value}
				</span>
			)}
		</>
	);
}

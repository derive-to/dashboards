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
};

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
				<span className="dd-lines-sub">{row.meta.join(" · ")}</span>
			</span>
			{row.value === undefined ? null : (
				<span className="dd-lines-meta">
					{row.valueLabel !== undefined && <span className="dd-sr-only">{row.valueLabel} </span>}
					{row.value}
				</span>
			)}
		</>
	);
}

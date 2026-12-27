import type { TileAnswer } from "@derive-to/dashboards-core";
import { type RefObject, useState } from "react";
import { flushSync } from "react-dom";
import { formatCell } from "../format";
import type { TileRendererProps } from "./props";
import { ROWS_DRAWN, ROWS_FITTED } from "./table-measure";

// A table or a list of many rows draws its first, and more with each press of a button under
// them. How many are first turns on how its tile is sized: one that is as tall as what it holds
// (`fit`) draws few, so the tile stays about a screen's worth and nothing is cut where no one
// can see it is; one that scrolls inside its box draws many.

/**
 * How many rows are drawn: the first, and more with each press, or the first again. Another
 * answer, or another way of sizing the tile, is drawn from its first rows again.
 */
export function useRowLimit(
	answer: TileAnswer,
	fit: boolean | undefined,
	first = fit === true ? ROWS_FITTED : ROWS_DRAWN,
) {
	const [limit, setLimit] = useState(first);
	const [seen, setSeen] = useState({ answer, first });
	if (seen.answer !== answer || seen.first !== first) {
		setSeen({ answer, first });
		setLimit(first);
	}
	const drawMore = () => {
		setLimit((now) => now + ROWS_DRAWN);
	};
	const drawFirst = () => {
		setLimit(first);
	};
	return { limit, first, drawMore, drawFirst };
}

/** The rows a button under them stands for: those not drawn yet, all there are, and those drawn at first. */
export type Held = { hidden: number; of: number; first: number };

/** Whether rows have a button under them: some are not drawn, or more than the first are and can be folded back. */
export const holdsRows = ({ hidden, of, first }: Held) => hidden > 0 || of > first;

type MoreProps = Held & {
	onMore: () => void;
	onFirst: () => void;
	/** What holds the rows, and which of its elements are rows (a CSS selector), in their order. */
	rows: RefObject<HTMLElement | null>;
	row: string;
	tile: Pick<TileRendererProps, "locale" | "messages">;
	className: string;
};

/**
 * Focus for a row: the row itself where it takes focus (one that opens), else the first thing
 * in it that does (its link), else the row, made to take it.
 */
function focusRow(row: HTMLElement): void {
	const inside = row.matches("[tabindex]")
		? row
		: row.querySelector<HTMLElement>("a[href], button, [tabindex]");
	if (inside === null) row.tabIndex = -1;
	(inside ?? row).focus();
}

/**
 * Under rows of which only the first are drawn: the button that draws more, and once they are
 * all drawn the same button folds them back to the first, so a long table need not stay a long
 * page. Nothing under rows that were drawn whole from the start.
 */
export function MoreRows(props: MoreProps) {
	const { hidden, of, first, rows, row, tile } = props;
	if (!holdsRows(props)) return null;
	const written = (count: number) => formatCell(count, { type: "int" }, tile);
	const more = () => {
		if (hidden > ROWS_DRAWN) {
			props.onMore();
			return;
		}
		// The last rows are drawn at once, and focus goes to the first of them, where reading
		// stopped, not back to the top.
		const drawn = of - hidden;
		flushSync(props.onMore);
		const next = rows.current?.querySelectorAll<HTMLElement>(row)[drawn];
		if (next !== undefined) focusRow(next);
	};
	return (
		<button
			type="button"
			className={props.className}
			aria-expanded={hidden <= 0}
			onClick={hidden > 0 ? more : props.onFirst}
		>
			{hidden > 0
				? tile.messages.showMoreRows(written(Math.min(hidden, ROWS_DRAWN)), written(of))
				: tile.messages.showFirstRows(written(first))}
		</button>
	);
}

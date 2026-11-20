import type { TileAnswer } from "@derive-to/dashboards-core";
import { type RefObject, useState } from "react";
import { formatCell } from "../format";
import type { TileRendererProps } from "./props";
import { ROWS_DRAWN, ROWS_FITTED } from "./table-measure";

// A table or a list of many rows draws its first, and more with each press of a button under
// them. How many are first turns on how its tile is sized: one that is as tall as what it holds
// (`fit`) draws few, so the tile stays about a screen's worth and nothing is cut where no one
// can see it is; one that scrolls inside its box draws many.

/**
 * How many rows are drawn: the first, and more with each press. Another answer, or another way
 * of sizing the tile, is drawn from its first rows again.
 */
export function useRowLimit(answer: TileAnswer, fit: boolean | undefined) {
	const first = fit === true ? ROWS_FITTED : ROWS_DRAWN;
	const [limit, setLimit] = useState(first);
	const [seen, setSeen] = useState({ answer, first });
	if (seen.answer !== answer || seen.first !== first) {
		setSeen({ answer, first });
		setLimit(first);
	}
	const drawMore = () => {
		setLimit((now) => now + ROWS_DRAWN);
	};
	return { limit, drawMore };
}

type MoreProps = {
	/** The rows not drawn yet, and how many there are in all. */
	hidden: number;
	of: number;
	onMore: () => void;
	/** What takes focus when the last rows are drawn and this button goes. */
	rows: RefObject<HTMLElement | null>;
	tile: TileRendererProps;
	className: string;
};

/** Under rows of which only the first are drawn: the button that draws more. Nothing under rows drawn whole. */
export function MoreRows({ hidden, of, onMore, rows, tile, className }: MoreProps) {
	if (hidden <= 0) return null;
	const written = (count: number) => formatCell(count, { type: "int" }, tile);
	return (
		<button
			type="button"
			className={className}
			onClick={() => {
				// Return focus to the rows when the final page removes this button.
				if (hidden <= ROWS_DRAWN) rows.current?.focus();
				onMore();
			}}
		>
			{tile.messages.showMoreRows(written(Math.min(hidden, ROWS_DRAWN)), written(of))}
		</button>
	);
}

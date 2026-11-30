import type { KeyboardEvent } from "react";
import { useDashboards } from "../context";
import { formatCell } from "../format";
import type { Siblings } from "./modal-context";
import { ENGLISH_DRILL } from "./words";

// The marks beside the one a drill is of: which of them this is ("2 of 8"), and a button to
// the one before and the one after, so a reader goes along a chart's bars without going back
// to the chart. The arrow keys do the same from anywhere in the panel that has no use of its
// own for them.

const chevron = (d: string) => (
	<svg viewBox="0 0 16 16" width="14" height="14" fill="none" aria-hidden="true">
		<path
			d={d}
			stroke="currentColor"
			strokeWidth="1.6"
			strokeLinecap="round"
			strokeLinejoin="round"
		/>
	</svg>
);
const BEFORE = chevron("M9.5 3.5 5 8l4.5 4.5");
const AFTER = chevron("M6.5 3.5 11 8l-4.5 4.5");

/** Which mark this is among those beside it, and the way to the one before and after. */
export function Beside({ siblings }: { siblings: Siblings }) {
	const format = useDashboards();
	const { messages } = format;
	const whole = (n: number) => formatCell(n, { type: "int" }, format);
	const said = messages.drillBesideAt ?? ENGLISH_DRILL.drillBesideAt;
	const before = messages.drillBesidePrevious ?? ENGLISH_DRILL.drillBesidePrevious;
	const after = messages.drillBesideNext ?? ENGLISH_DRILL.drillBesideNext;
	return (
		<span className="dd-drill-beside">
			<button
				type="button"
				className="dd-drill-icon dd-direction"
				aria-label={before}
				title={before}
				aria-keyshortcuts="ArrowLeft"
				disabled={siblings.at === 0}
				onClick={() => {
					siblings.step(-1);
				}}
			>
				{BEFORE}
			</button>
			<span className="dd-drill-beside-at">
				{said?.(whole(siblings.at + 1), whole(siblings.count))}
			</span>
			<button
				type="button"
				className="dd-drill-icon dd-direction"
				aria-label={after}
				title={after}
				aria-keyshortcuts="ArrowRight"
				disabled={siblings.at === siblings.count - 1}
				onClick={() => {
					siblings.step(1);
				}}
			>
				{AFTER}
			</button>
		</span>
	);
}

/**
 * What has a use of its own for the arrow keys: a field's caret, a row of tabs, a chart's marks,
 * a table that scrolls, and the tile's chart drawn over the details, whose keys go along its own
 * marks and never also step the drill.
 */
const USES_ARROWS =
	"input, textarea, select, [contenteditable], [role=tab], [role=tablist], [role=group], [data-roving], table, .dd-tile";

const isArrow = (event: KeyboardEvent) =>
	(event.key === "ArrowLeft" || event.key === "ArrowRight") &&
	!(event.altKey || event.ctrlKey || event.metaKey || event.shiftKey);

/** Whether a key was pressed on something that uses the arrow keys itself. */
const taken = (event: KeyboardEvent) =>
	event.defaultPrevented ||
	(event.target instanceof Element && event.target.closest(USES_ARROWS) !== null);

/**
 * The arrow keys step to the mark before and after, as the buttons do: the one toward the
 * line's end is the next, whichever way the page reads.
 */
export function stepOnArrow(event: KeyboardEvent, siblings: Siblings | undefined) {
	if (siblings === undefined || !isArrow(event) || taken(event)) return;
	const rightToLeft = getComputedStyle(event.currentTarget).direction === "rtl";
	event.preventDefault();
	siblings.step((event.key === "ArrowRight") === rightToLeft ? -1 : 1);
}

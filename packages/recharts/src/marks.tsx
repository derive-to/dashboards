import type { TileRendererProps } from "@derive-to/dashboards-react";
import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import type { Drawn, Series } from "./series";

/** The line a series draws: its own column, or for a split chart the value it splits. */
const entryOf = (s: Series) => s.column.id;

/** Opens the drill of the row behind a point of a series, if a row stands behind it. */
export function openPoint(
	drill: TileRendererProps["drill"],
	drawn: Drawn,
	at: { point: number; series: Series },
): void {
	const row = drawn.rowAt(at.point, at.series.key);
	if (drill !== undefined && row !== undefined) drill.open(row, entryOf(at.series));
}

/**
 * Whether a pointer is down, read when a mark loses focus: a blur from a press waits for the
 * click to land before the chart redraws, since a redraw between press and release would swallow
 * the click on the bar pressed. A blur from the keyboard clears at once.
 */
function usePressing() {
	const pressing = useRef(false);
	useEffect(() => {
		const down = () => {
			pressing.current = true;
		};
		const up = () => {
			queueMicrotask(() => {
				pressing.current = false;
			});
		};
		globalThis.addEventListener("pointerdown", down, true);
		globalThis.addEventListener("pointerup", up, true);
		return () => {
			globalThis.removeEventListener("pointerdown", down, true);
			globalThis.removeEventListener("pointerup", up, true);
		};
	}, []);
	return (clear: () => void) => {
		if (!pressing.current) {
			clear();
			return;
		}
		globalThis.addEventListener("click", clear, { once: true });
		globalThis.addEventListener("pointercancel", clear, { once: true });
	};
}

/** The mark a keyboard is on: its point and series. */
export type Focused = { point: number; key: string } | null;

/** A mark: a point of a series. One is another when both are the same, for the touch model. */
export type Mark = NonNullable<Focused>;
export const sameMark = (a: Mark, b: Mark): boolean => a.point === b.point && a.key === b.key;

/**
 * The mark the tile's open drill started from, so the picture can keep it at full strength
 * while what is behind it is read; none while no drill of the tile is open, or where the drill
 * started from no mark here (a link, the tile's Rows button).
 */
export function openMark(drill: TileRendererProps["drill"], drawn: Drawn): Mark | undefined {
	const isOpen = drill?.isOpen;
	if (isOpen === undefined) return undefined;
	return drawn.series
		.flatMap((s) => drawn.points.map((_point, point) => ({ point, key: s.key, entry: entryOf(s) })))
		.find((mark) => {
			const row = drawn.rowAt(mark.point, mark.key);
			return row !== undefined && isOpen(row, mark.entry);
		});
}

/** Where an arrow key moves along `count` marks from `at`; undefined for any other key. */
function nextMark(key: string, at: number, count: number): number | undefined {
	if (key === "ArrowRight" || key === "ArrowDown") return Math.min(at + 1, count - 1);
	if (key === "ArrowLeft" || key === "ArrowUp") return Math.max(at - 1, 0);
	if (key === "Home") return 0;
	return key === "End" ? count - 1 : undefined;
}

type Opener = { key: string; point: number; series: string; props: Record<string, unknown> };

/** The marks that open a row, in reading order: by point, then by series. */
function marksOf(drill: NonNullable<TileRendererProps["drill"]>, drawn: Drawn, rows: number) {
	return drawn.points.flatMap((_p, i) =>
		drawn.series.flatMap((s): Opener[] => {
			const row = drawn.rowAt(i, s.key);
			const props = row === undefined || row >= rows ? undefined : drill.props(row, entryOf(s));
			if (props === undefined) return [];
			const { role: _role, tabIndex: _tab, ...rest } = props;
			return [{ key: `${String(i)}-${s.key}`, point: i, series: s.key, props: rest }];
		}),
	);
}

/** Arrow keys move focus along the list from the mark that has it, so the chart is one tab stop. */
function moveFocus(event: KeyboardEvent<HTMLUListElement>) {
	const buttons = [...event.currentTarget.querySelectorAll("button")];
	const at = buttons.findIndex((b) => b === event.target);
	const next = at < 0 ? undefined : nextMark(event.key, at, buttons.length);
	if (next === undefined) return;
	event.preventDefault();
	buttons[next]?.focus();
}

/**
 * Every mark that opens, as a list of buttons a keyboard reaches, so the chart opens without a
 * pointer. The list is one tab stop: arrow keys, Home and End move along it, however many marks
 * there are. It stays visually hidden and out of the chart's layout; the chart outlines the mark
 * that has focus (`onFocusMark`). Each says its group and value, as a screen reader reads it.
 * Nothing when drilling is off: the chart's data table carries its values then.
 */
export function Marks(at: {
	drill: TileRendererProps["drill"];
	drawn: Drawn;
	rows: number;
	label: string;
	onFocusMark: (focused: Focused) => void;
}) {
	const clearAfterClick = usePressing();
	const [current, setCurrent] = useState(0);
	if (at.drill === undefined) return null;
	const marks = marksOf(at.drill, at.drawn, at.rows);
	if (marks.length === 0) return null;
	const stop = Math.min(current, marks.length - 1);
	return (
		<ul className="dd-chart-marks" aria-label={at.label} onKeyDown={moveFocus}>
			{marks.map(({ key, point, series, props }, i) => (
				<li key={key}>
					<button
						type="button"
						{...props}
						tabIndex={i === stop ? 0 : -1}
						onFocus={() => {
							setCurrent(i);
							at.onFocusMark({ point, key: series });
						}}
						onBlur={() => {
							clearAfterClick(() => {
								at.onFocusMark(null);
							});
						}}
					>
						{String(props["aria-label"])}
					</button>
				</li>
			))}
		</ul>
	);
}

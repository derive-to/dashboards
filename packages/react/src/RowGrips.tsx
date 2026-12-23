import {
	arrangeCommands,
	type LayoutItem,
	layoutRows,
	rowPlaced,
	rowsMoved,
	type Tab,
} from "@derive-to/dashboards-core";
import { type PointerEvent, useRef, useState } from "react";
import { useDashboards } from "./context";
import type { DraftEditor } from "./draft";
import { placeOf } from "./place";
import { madeTab } from "./steps-context";

const topOf = (row: readonly LayoutItem[]) => Math.min(...row.map((item) => item.y));
const bottomOf = (row: readonly LayoutItem[]) => Math.max(...row.map((item) => item.y + item.h));

/** The row a pointer is over the top half of, as the tiles are drawn; one past the last below them all. */
function rowUnder(grid: Element | null, rows: readonly LayoutItem[][], y: number): number {
	const at = rows.findIndex((row) => {
		const boxes = row.flatMap(({ widget }) => {
			const cell = `.dd-cell[data-widget="${CSS.escape(widget)}"]`;
			return [...(grid?.querySelectorAll(cell) ?? [])].map((drawn) =>
				drawn.getBoundingClientRect(),
			);
		});
		const [top, bottom] = [
			Math.min(...boxes.map((box) => box.top)),
			Math.max(...boxes.map((box) => box.bottom)),
		];
		return y < (top + bottom) / 2;
	});
	return at === -1 ? rows.length : at;
}

/**
 * The grip at the start of each row of more than one tile, which moves them together: dragged,
 * a line shows where the row will go; by the keyboard, Up and Down pass the row next to it.
 */
export function RowGrips({ tab, edit }: { tab: Tab; edit: DraftEditor }) {
	const { messages } = useDashboards();
	const [to, setTo] = useState<number>();
	const from = useRef<number | undefined>(undefined);
	const rows = layoutRows(tab.layout);
	/** A row moved on the tab with every edit made to it, saved yet or not. */
	const send = (moved: (layout: Tab["layout"]) => LayoutItem[]) => {
		const now = madeTab(edit, tab);
		const commands = arrangeCommands(now, moved(now.layout));
		if (commands.length > 0) void edit.apply(commands);
	};
	const over = (event: PointerEvent<HTMLElement>) =>
		rowUnder(event.currentTarget.closest(".dd-grid"), rows, event.clientY);
	const end = () => {
		from.current = undefined;
		setTo(undefined);
	};
	const line = to === undefined ? undefined : (rows[to]?.map((i) => i.y) ?? [bottomOf(tab.layout)]);
	return (
		<>
			{rows.map((row, i) => {
				const [first] = row;
				if (first === undefined || row.length < 2) return null;
				const y = topOf(row);
				return (
					<button
						key={first.widget}
						type="button"
						className="dd-row-move"
						aria-label={messages.moveRow(i + 1)}
						aria-keyshortcuts="ArrowUp ArrowDown"
						style={placeOf({ x: 0, y, w: 1, h: bottomOf(row) - y })}
						onPointerDown={(event) => {
							if (event.button !== 0) return;
							event.currentTarget.setPointerCapture?.(event.pointerId);
							from.current = i;
						}}
						onPointerMove={(event) => {
							if (from.current !== undefined) setTo(over(event));
						}}
						onPointerUp={(event) => {
							if (from.current === undefined) return;
							const at = over(event);
							send((layout) => rowPlaced(layout, first.widget, at));
							end();
						}}
						onPointerCancel={end}
						onKeyDown={(event) => {
							if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
							event.preventDefault();
							const by = event.key === "ArrowUp" ? -1 : 1;
							send((layout) => rowsMoved(layout, [first.widget], by));
						}}
					>
						<span aria-hidden="true">⠿</span>
					</button>
				);
			})}
			{line === undefined ? null : (
				<div
					className="dd-row-drop"
					aria-hidden="true"
					style={placeOf({ x: 0, y: Math.min(...line), w: 12, h: 1 })}
				/>
			)}
		</>
	);
}

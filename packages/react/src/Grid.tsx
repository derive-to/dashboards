import type { Doc, LayoutItem, Tab, TileResult } from "@derive-dashboards/core";
import { useMemo, useRef } from "react";
import { useArrange } from "./arrange";
import { commit } from "./arrange-steps";
import { Cell } from "./Cell";
import type { DraftEditor } from "./draft";
import type { Ghost, Mark } from "./marks";
import { placeOf } from "./place";
import { Spaces } from "./Spaces";
import { useSameWidgets, useStable } from "./stable";

export type GridProps = {
	doc: Doc;
	tab: Tab;
	results: ReadonlyMap<string, TileResult>;
	pending: ReadonlySet<string>;
	edit: DraftEditor;
	onEdit: (widgetId: string) => void;
	/** The widget just added or changed: brought into view and marked for a moment. */
	fresh?: string | undefined;
	/** What each changed tile shows it is, and the removed ones drawn where they were. */
	marks?: ReadonlyMap<string, Mark> | undefined;
	ghosts?: readonly Ghost[] | undefined;
	/** The tile a review row points at: lit up, and scrolled to. */
	highlight?: string | undefined;
	/** False draws the tiles without editing handles, as an earlier version's preview does. */
	arrangeable?: boolean;
};

/** Each filter control's label by id, made once per set of controls rather than per tile. */
function useControlLabels(controls: Doc["controls"]) {
	return useMemo(() => new Map(controls.map((c) => [c.id, c.label])), [controls]);
}

/** Focuses the first of `selectors` that matches in a widget's cell, once it is drawn. */
function focusIn(widget: string, ...selectors: readonly string[]) {
	requestAnimationFrame(() => {
		const cell = document.querySelector(`.dd-cell[data-widget="${CSS.escape(widget)}"]`);
		const found = selectors
			.map((s) => cell?.querySelector(s))
			.find((e): e is HTMLElement => e instanceof HTMLElement);
		found?.focus();
	});
}

/** Top to bottom, then left to right: the order tiles stack in on a phone. */
const readingOrder = (layout: readonly LayoutItem[]) =>
	layout.toSorted((a, b) => a.y - b.y || a.x - b.x);

/**
 * Stacked on a phone, a tile passes its neighbour in reading order. Up, it takes the place of
 * the tile above, which makes room below it; down is the tile below moving up the same way. One
 * move, by the rule a drag follows, so the two trade turns and nothing else jumps ahead.
 */
function useStep(edit: DraftEditor, current: Tab) {
	const tab = useRef(current);
	tab.current = current;
	return useStable((id: string, by: -1 | 1) => {
		const order = readingOrder(tab.current.layout);
		const at = order.findIndex((i) => i.widget === id);
		const [upper, lower] = by < 0 ? [order[at - 1], order[at]] : [order[at], order[at + 1]];
		if (upper === undefined || lower === undefined) return;
		// The tile moves in the page; focus stays on the button that moved it, or its other one at an end.
		const step = async () => {
			await commit(edit, tab.current, { ...lower, x: upper.x, y: upper.y }, keep);
			focusIn(
				id,
				`[data-step="${by < 0 ? "up" : "down"}"]:not(:disabled)`,
				"[data-step]:not(:disabled)",
			);
		};
		void step();
	});
}

const keep = () => {
	// The tile is drawn where the draft puts it; there is no outline to show.
};

/** What a tile's own buttons call, each keeping one identity so tiles do not draw again. */
function useTileCalls(edit: DraftEditor, props: Pick<GridProps, "tab" | "onEdit">) {
	const onEdit = useStable(props.onEdit);
	const tab = useRef(props.tab);
	tab.current = props.tab;
	// The removed tile's buttons go with it: focus goes to the next tile's, or the one before.
	const onRemove = useStable((id: string) => {
		const order = readingOrder(tab.current.layout).map((i) => i.widget);
		const at = order.indexOf(id);
		const next = order[at + 1] ?? order[at - 1];
		const remove = async () => {
			await edit.apply([{ type: "widget.remove", id }]);
			if (next !== undefined) focusIn(next, ".dd-tile-remove");
		};
		void remove();
	});
	return { onEdit, onRemove, onStep: useStep(edit, props.tab) };
}

/**
 * The tiles in the saved layout's reading order, wherever a preview draws them. The order of
 * the cells never changes during a drag: moving the dragged tile's element in the page would
 * make the browser let go of the pointer.
 */
function useReadingOrder(saved: readonly LayoutItem[], drawn: readonly LayoutItem[]) {
	const order = useMemo(() => new Map(readingOrder(saved).map((i, n) => [i.widget, n])), [saved]);
	const at = (i: LayoutItem) => order.get(i.widget) ?? order.size;
	return drawn.toSorted((a, b) => at(a) - at(b));
}

/**
 * The tab's tiles on a 12-column grid. While editing, each can be dragged and resized, with an
 * outline where a dragged tile will land; changed tiles carry a mark, removed ones stay hatched
 * until publish, and gaps a removal left show where they are with Pull tiles left. A tile draws
 * again only when what it shows changed.
 */
export function Grid(props: GridProps) {
	const { doc, edit, marks, arrangeable = true } = props;
	const arrange = useArrange(edit, props.tab);
	const controlLabels = useControlLabels(doc.controls);
	const widgets = useSameWidgets(doc.widgets);
	const { onEdit, onRemove, onStep } = useTileCalls(edit, props);
	const editing = edit.draft !== undefined && arrangeable;
	const cells = useReadingOrder(props.tab.layout, arrange.layout);
	return (
		<div ref={arrange.gridRef} className="dd-grid">
			{edit.draft === undefined ? null : (
				<Spaces
					tab={props.tab}
					edit={edit}
					ghosts={props.ghosts ?? []}
					highlight={props.highlight}
					arrangeable={arrangeable}
				/>
			)}
			{arrange.drop === undefined ? null : (
				<div className="dd-drop" aria-hidden="true" style={placeOf(arrange.drop)} />
			)}
			{cells.map((item) => {
				const widget = widgets[item.widget];
				return widget === undefined ? null : (
					<Cell
						key={item.widget}
						item={item}
						widget={widget}
						result={props.results.get(item.widget)}
						loading={props.pending.has(item.widget)}
						controlLabels={controlLabels}
						mark={marks?.get(item.widget)}
						fresh={props.fresh === item.widget}
						lit={props.highlight === item.widget}
						moving={arrange.moving === item.widget}
						editing={editing}
						busy={edit.busy}
						handle={arrange.handle}
						onEdit={onEdit}
						onRemove={onRemove}
						onStep={onStep}
						first={cells[0]?.widget === item.widget}
						last={cells.at(-1)?.widget === item.widget}
					/>
				);
			})}
		</div>
	);
}

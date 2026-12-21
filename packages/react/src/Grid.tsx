import {
	type Doc,
	type LayoutItem,
	readingOrder,
	stepCommands,
	type Tab,
	type TileResult,
} from "@derive-to/dashboards-core";
import { useMemo, useRef } from "react";
import { useArrange } from "./arrange";
import { Cell } from "./Cell";
import { useDashboards } from "./context";
import type { DraftEditor } from "./draft";
import type { Ghost, Mark } from "./marks";
import { Drop, Spaces } from "./Spaces";
import { useSameWidgets, useStable } from "./stable";
import { useViewGrid } from "./view-grid";

export type GridProps = {
	doc: Doc;
	tab: Tab;
	results: ReadonlyMap<string, TileResult>;
	/** Tiles whose answer for these filters has not come: they are busy, and act on no old answer. */
	pending: ReadonlySet<string>;
	/** Of those, the ones a request asks for now: they show the moving line. */
	asked: ReadonlySet<string>;
	/** The dashboard says the dates its tiles cover, so they need not. */
	datesSaid: boolean;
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
export function useControlLabels(controls: Doc["controls"]) {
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

/** Stacked on a phone, a tile passes its neighbour in reading order (core's `stepCommands`), in one edit. */
function useStep(edit: DraftEditor, current: Tab) {
	const tab = useRef(current);
	tab.current = current;
	return useStable((id: string, by: -1 | 1) => {
		const moves = stepCommands(tab.current, id, by);
		if (moves.length === 0) return;
		// The tile moves in the page; focus stays on the button that moved it, or its other one at an end.
		const step = async () => {
			await edit.apply(moves);
			focusIn(
				id,
				`[data-step="${by < 0 ? "up" : "down"}"]:not(:disabled)`,
				"[data-step]:not(:disabled)",
			);
		};
		void step();
	});
}

/** What a tile's own buttons call, each keeping one identity so tiles do not draw again. */
function useTileCalls(edit: DraftEditor, props: Pick<GridProps, "tab" | "onEdit" | "doc">) {
	const { messages } = useDashboards();
	const onEdit = useStable(props.onEdit);
	const tab = useRef(props.tab);
	tab.current = props.tab;
	const doc = useRef(props.doc);
	doc.current = props.doc;
	// The removed tile's buttons go with it: focus goes to the next tile's Edit (never its
	// Remove, where a second Enter would remove a second tile), and the removal is said.
	const onRemove = useStable((id: string) => {
		const order = readingOrder(tab.current.layout).map((i) => i.widget);
		const at = order.indexOf(id);
		const next = order[at + 1] ?? order[at - 1];
		const title = doc.current.widgets[id]?.title ?? "";
		const remove = async () => {
			if (!(await edit.apply([{ type: "widget.remove", id }]))) return;
			if (next !== undefined) focusIn(next, ".dd-tile-edit");
			const said = document.querySelector(".dd-placed");
			if (said !== null) said.textContent = messages.removedTile(title);
		};
		void remove();
	});
	return { onEdit, onRemove, onStep: useStep(edit, props.tab) };
}

/**
 * The tiles in a layout's reading order (`by`), wherever a preview draws them. The order of the
 * cells never changes during a drag: moving the dragged tile's element in the page would make
 * the browser let go of the pointer.
 */
function useReadingOrder(by: readonly LayoutItem[], drawn: readonly LayoutItem[]) {
	const order = useMemo(() => new Map(readingOrder(by).map((i, n) => [i.widget, n])), [by]);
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
	const view = useViewGrid(props.tab.layout, widgets, props.results, {
		editingLayout: editing ? arrange.layout : undefined,
		said: props.datesSaid,
	});
	// Read, the order is the drawn layout's, with overlaps a host's older layout keeps resolved;
	// edited, the saved one's, which a drag never reorders.
	const cells = useReadingOrder(editing ? props.tab.layout : view.layout, view.layout);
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
			<Drop at={arrange.drop} />
			{cells.map((item) => {
				const widget = widgets[item.widget];
				return widget === undefined ? null : (
					<Cell
						key={item.widget}
						item={item}
						widget={widget}
						result={props.results.get(item.widget)}
						loading={props.pending.has(item.widget)}
						asking={props.asked.has(item.widget)}
						controlLabels={controlLabels}
						mark={marks?.get(item.widget)}
						fresh={props.fresh === item.widget}
						lit={props.highlight === item.widget}
						moving={arrange.moving === item.widget}
						editing={editing}
						busy={editing && edit.busy}
						handle={arrange.handle}
						onEdit={onEdit}
						onRemove={onRemove}
						onStep={onStep}
						first={cells[0]?.widget === item.widget}
						last={cells.at(-1)?.widget === item.widget}
						sharedSpan={view.sharedSpan}
					/>
				);
			})}
		</div>
	);
}

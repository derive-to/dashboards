import type { Doc, LayoutItem, Tab, TileResult } from "@derive-dashboards/core";
import { useEffect, useRef } from "react";
import { type Arranger, useArrange } from "./arrange";
import { useDashboards } from "./context";
import type { DraftEditor } from "./draft";
import { TileActions } from "./Editing";
import { Tile } from "./Tile";

export type GridProps = {
	doc: Doc;
	tab: Tab;
	results: ReadonlyMap<string, TileResult>;
	pending: ReadonlySet<string>;
	edit: DraftEditor;
	onEdit: (widgetId: string) => void;
	/** The widget just added or changed: brought into view and marked for a moment. */
	fresh?: string | undefined;
};

/** Brings a cell into view when it is the one just added, without motion if asked for none. */
function useBringIntoView(fresh: boolean) {
	const ref = useRef<HTMLDivElement>(null);
	useEffect(() => {
		const still =
			typeof globalThis.matchMedia === "function" &&
			globalThis.matchMedia("(prefers-reduced-motion: reduce)").matches;
		if (fresh)
			ref.current?.scrollIntoView?.({ block: "nearest", behavior: still ? "auto" : "smooth" });
	}, [fresh]);
	return ref;
}

/** The grip that moves a tile, and the corner that resizes it, while the dashboard is a draft. */
function Handles({ item, title, arrange }: { item: LayoutItem; title: string; arrange: Arranger }) {
	const { messages } = useDashboards();
	return (
		<>
			<button
				type="button"
				className="dd-move"
				aria-label={messages.moveWidget(title)}
				aria-keyshortcuts="ArrowUp ArrowDown ArrowLeft ArrowRight Shift+ArrowRight Shift+ArrowDown"
				title={messages.arrangeHint}
				{...arrange.handle(item, "move")}
			>
				<span aria-hidden="true">⠿</span>
			</button>
			<button
				type="button"
				className="dd-resize"
				aria-label={messages.resizeWidget(title)}
				title={messages.arrangeHint}
				{...arrange.handle(item, "resize")}
			/>
		</>
	);
}

/** One widget in its place on the grid; while editing, with its grip, corner, Edit and Remove. */
function Cell({ item, arrange, ...grid }: GridProps & { item: LayoutItem; arrange: Arranger }) {
	const widget = grid.doc.widgets[item.widget];
	const fresh = grid.fresh === item.widget;
	const ref = useBringIntoView(fresh);
	if (widget === undefined) return null;
	const editing = grid.edit.draft !== undefined;
	const place = {
		gridColumn: `${item.x + 1} / span ${item.w}`,
		gridRow: `${item.y + 1} / span ${item.h}`,
	};
	const actions = editing ? (
		<TileActions
			edit={grid.edit}
			widgetId={item.widget}
			title={widget.title}
			onEdit={() => {
				grid.onEdit(item.widget);
			}}
		/>
	) : null;
	return (
		<div
			ref={ref}
			className="dd-cell"
			data-kind={widget.kind}
			data-fresh={fresh}
			data-moving={arrange.moving === item.widget}
			style={place}
		>
			{editing ? <Handles item={item} title={widget.title} arrange={arrange} /> : null}
			<Tile
				widgetId={item.widget}
				widget={widget}
				result={grid.results.get(item.widget)}
				loading={grid.pending.has(item.widget)}
				controlLabels={new Map(grid.doc.controls.map((c) => [c.id, c.label]))}
				actions={actions}
			/>
		</div>
	);
}

/** The tab's tiles on a 12-column grid; while editing, each can be dragged and resized. */
export function Grid(props: GridProps) {
	const arrange = useArrange(props.edit, props.tab);
	return (
		<div ref={arrange.gridRef} className="dd-grid">
			{arrange.layout.map((item) => (
				<Cell key={item.widget} item={item} arrange={arrange} {...props} />
			))}
		</div>
	);
}

import {
	closeGaps,
	type Doc,
	type LayoutItem,
	layoutGaps,
	type Tab,
	type TileResult,
} from "@derive-dashboards/core";
import { useEffect, useRef } from "react";
import { type Arranger, useArrange } from "./arrange";
import { useDashboards } from "./context";
import type { DraftEditor } from "./draft";
import { TileActions } from "./Editing";
import type { Ghost, Mark } from "./marks";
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
	/** What each changed tile shows it is, and the removed ones drawn where they were. */
	marks?: ReadonlyMap<string, Mark> | undefined;
	ghosts?: readonly Ghost[] | undefined;
	/** The tile a review row points at: lit up, and scrolled to. */
	highlight?: string | undefined;
	/** False draws the tiles without editing handles, as an earlier version's preview does. */
	arrangeable?: boolean;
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

type Box = { x: number; y: number; w: number; h: number };

const overlaps = (a: Box, b: Box) =>
	a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

const placeOf = (item: Box) => ({
	gridColumn: `${item.x + 1} / span ${item.w}`,
	gridRow: `${item.y + 1} / span ${item.h}`,
});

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
	const { messages } = useDashboards();
	const widget = grid.doc.widgets[item.widget];
	const fresh = grid.fresh === item.widget;
	const lit = grid.highlight === item.widget;
	const ref = useBringIntoView(fresh || lit);
	if (widget === undefined) return null;
	const editing = grid.edit.draft !== undefined && grid.arrangeable !== false;
	const mark = grid.marks?.get(item.widget);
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
			data-lit={lit}
			data-mark={mark}
			data-moving={arrange.moving === item.widget}
			style={placeOf(item)}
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
			{mark === undefined ? null : <span className="dd-mark">{messages.marks[mark]}</span>}
		</div>
	);
}

/** Pull tiles left: the moves that close every side gap on the tab, as one edit. */
function PullLeft({ tab, edit }: { tab: Tab; edit: DraftEditor }) {
	const { messages } = useDashboards();
	const close = () => {
		const commands = closeGaps(tab.layout).moves.map(({ widget: id, ...at }) => ({
			type: "widget.move" as const,
			id,
			tab: tab.id,
			at,
		}));
		void edit.apply(commands);
	};
	return (
		<button type="button" className="dd-button dd-quiet" disabled={edit.busy} onClick={close}>
			{messages.pullLeft}
		</button>
	);
}

/**
 * A removed widget, hatched where it was until the draft is published or the removal undone;
 * drawn only where nothing has moved into its place. When it is a gap, Pull tiles left is on it.
 */
function GhostCell(props: {
	ghost: Ghost;
	lit: boolean;
	gap: boolean;
	arrangeable: boolean;
	tab: Tab;
	edit: DraftEditor;
}) {
	const { messages } = useDashboards();
	const { ghost } = props;
	return (
		<div className="dd-ghost" data-lit={props.lit} style={placeOf(ghost.place.at)}>
			<span className="dd-ghost-title">{ghost.title}</span>
			<span className="dd-mark">{messages.marks.removed}</span>
			{props.gap && props.arrangeable ? <PullLeft tab={props.tab} edit={props.edit} /> : null}
		</div>
	);
}

/**
 * The removed widgets with room to be drawn, and the side gaps that no removed widget covers.
 * While the canvas cannot be arranged (a review is open), the gaps show without their action.
 */
function Spaces({ tab, edit, ghosts, highlight, arrangeable = true }: GridProps) {
	const gaps = layoutGaps(tab.layout);
	const free = (ghosts ?? []).filter((g) => !tab.layout.some((i) => overlaps(i, g.place.at)));
	return (
		<>
			{free.map((ghost) => (
				<GhostCell
					key={`${ghost.widget}-ghost`}
					ghost={ghost}
					lit={highlight === ghost.widget}
					gap={gaps.some((g) => overlaps(g, ghost.place.at))}
					arrangeable={arrangeable}
					tab={tab}
					edit={edit}
				/>
			))}
			{gaps
				.filter((g) => !free.some((ghost) => overlaps(g, ghost.place.at)))
				.map((gap) => (
					<div key={`${gap.widget}-gap`} className="dd-gap" style={placeOf(gap)}>
						{arrangeable ? <PullLeft tab={tab} edit={edit} /> : null}
					</div>
				))}
		</>
	);
}

/**
 * The tab's tiles on a 12-column grid. While editing, each can be dragged and resized; changed
 * tiles carry a mark, removed ones stay hatched in place, and gaps a removal left show where
 * they are with Pull tiles left.
 */
export function Grid(props: GridProps) {
	const arrange = useArrange(props.edit, props.tab);
	return (
		<div ref={arrange.gridRef} className="dd-grid">
			{props.edit.draft === undefined ? null : <Spaces {...props} />}
			{arrange.layout.map((item) => (
				<Cell key={item.widget} item={item} arrange={arrange} {...props} />
			))}
		</div>
	);
}

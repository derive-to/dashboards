import type { LayoutItem, TileResult, Widget } from "@derive-to/dashboards-core";
import { createContext, memo, useContext, useEffect, useMemo } from "react";
import type { Arranger } from "./arrange";
import { useDashboards } from "./context";
import { TileActions } from "./Editing";
import type { Mark } from "./marks";
import { placeOf, useBringIntoView } from "./place";
import { Tile } from "./Tile";

/**
 * Whether a dashboard's tiles keep the heights they were saved with (`tileHeight="saved"`): each
 * then fills its rows and scrolls inside, as a tile on a host's own page does.
 */
export const SavedHeightsContext = createContext(false);

/** The grip that moves a tile, and the corner that resizes it, while the dashboard is a draft. */
function Handles(props: { item: LayoutItem; title: string; handle: Arranger["handle"] }) {
	const { messages } = useDashboards();
	return (
		<>
			<button
				type="button"
				className="dd-move"
				aria-label={messages.moveWidget(props.title)}
				aria-keyshortcuts="ArrowUp ArrowDown ArrowLeft ArrowRight Shift+ArrowRight Shift+ArrowDown"
				title={messages.arrangeHint}
				{...props.handle(props.item, "move")}
			>
				<span aria-hidden="true">⠿</span>
			</button>
			<button
				type="button"
				className="dd-resize"
				aria-label={messages.resizeWidget(props.title)}
				title={messages.arrangeHint}
				{...props.handle(props.item, "resize")}
			/>
		</>
	);
}

/** Everything one cell draws from: plain values and functions that keep their identity. */
export type CellProps = {
	item: LayoutItem;
	widget: Widget;
	result: TileResult | undefined;
	loading: boolean;
	asking: boolean;
	controlLabels: ReadonlyMap<string, string>;
	mark: Mark | undefined;
	fresh: boolean;
	lit: boolean;
	moving: boolean;
	editing: boolean;
	busy: boolean;
	handle: Arranger["handle"];
	onEdit: (widgetId: string) => void;
	onRemove: (widgetId: string) => void;
	/** Moves the tile one place up (-1) or down (1) in reading order, where there is a tile to pass. */
	onStep: (widgetId: string, by: -1 | 1) => void;
	first: boolean;
	last: boolean;
	/** The span the dashboard says once; a tile covering it leaves it out. */
	sharedSpan: string | undefined;
};

const samePlace = (a: LayoutItem, b: LayoutItem) =>
	a.widget === b.widget && a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;

/** A cell draws again only when something it shows changed; a new layout list with its place unchanged is not that. */
const sameCell = (a: CellProps, b: CellProps) =>
	samePlace(a.item, b.item) &&
	Object.entries(a).every(
		([key, value]) => key === "item" || Object.is(value, Reflect.get(b, key)),
	);

/** A tile's own buttons while editing: Edit, Remove, and on a phone Move up and Move down. */
function useActions(props: CellProps) {
	const { item, widget, editing, busy, onEdit, onRemove, onStep, first, last } = props;
	return useMemo(() => {
		const step = (by: -1 | 1) => () => {
			onStep(item.widget, by);
		};
		return editing ? (
			<TileActions
				busy={busy}
				title={widget.title}
				onEdit={() => {
					onEdit(item.widget);
				}}
				onRemove={() => {
					onRemove(item.widget);
				}}
				onUp={first ? undefined : step(-1)}
				onDown={last ? undefined : step(1)}
			/>
		) : null;
	}, [editing, busy, widget.title, item.widget, onEdit, onRemove, onStep, first, last]);
}

/** One widget in its place on the grid; while editing, with its grip, corner, Edit and Remove. */
export const Cell = memo(function Cell(props: CellProps) {
	const { messages } = useDashboards();
	const savedHeights = useContext(SavedHeightsContext);
	const { item, widget, mark, editing } = props;
	const ref = useBringIntoView(props.fresh || props.lit);
	// Just saved from the builder: focus comes back to the tile it made or changed.
	useEffect(() => {
		if (props.fresh && editing) ref.current?.querySelector<HTMLElement>(".dd-tile-edit")?.focus();
	}, [props.fresh, editing, ref]);
	const actions = useActions(props);
	const badge = useMemo(
		() =>
			mark === undefined ? undefined : <span className="dd-mark">{messages.marks[mark]}</span>,
		[mark, messages],
	);
	return (
		<div
			ref={ref}
			className="dd-cell"
			data-saved={savedHeights ? "" : undefined}
			data-widget={item.widget}
			data-kind={widget.kind}
			data-fresh={props.fresh}
			data-lit={props.lit}
			data-mark={mark}
			data-moving={props.moving}
			style={placeOf(item)}
		>
			{editing ? <Handles item={item} title={widget.title} handle={props.handle} /> : null}
			<Tile
				widgetId={item.widget}
				widget={widget}
				result={props.result}
				loading={props.loading}
				asking={props.asking}
				controlLabels={props.controlLabels}
				actions={actions}
				badge={badge}
				sharedSpan={props.sharedSpan}
				// A tile is as tall as what it holds, read and edited: the page arranged is the page read.
				// With saved heights it fills its rows instead.
				fit={!savedHeights}
			/>
		</div>
	);
}, sameCell);

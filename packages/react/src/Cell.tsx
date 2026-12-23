import type { LayoutItem, TileResult, Widget } from "@derive-to/dashboards-core";
import { createContext, memo, type RefObject, useContext, useEffect, useMemo } from "react";
import type { Arranger } from "./arrange";
import { useDashboards } from "./context";
import { TileActions } from "./Editing";
import { type EditingHere, TileEditingContext } from "./kinds/context";
import { type EntryCalls, useEnteredCell } from "./kinds/entry";
import { viewOf } from "./kinds/made";
import { kindName, opensOf } from "./kinds/opens";
import { lazyPart } from "./lazy";
import type { Mark } from "./marks";
import { placeOf, useBringIntoView } from "./place";
import { Tile } from "./Tile";

/**
 * Whether a dashboard's tiles keep the heights they were saved with (`tileHeight="saved"`): each
 * then fills its rows and scrolls inside, as a tile on a host's own page does.
 */
export const SavedHeightsContext = createContext(false);

const TileMenu = lazyPart(async () => (await import("./TileMenu")).TileMenu);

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
	/** Picked, to be changed with others. */
	selected: boolean;
	editing: boolean;
	/** The person is in this tile, editing what it shows. */
	active: boolean;
	calls: EntryCalls;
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

/** What a widget is called where it must have a name: its title, or its kind's where it has none. */
function useNamed(widget: Widget) {
	const { renderers, messages } = useDashboards();
	if (widget.title !== "") return widget.title;
	const view = viewOf(renderers[widget.kind]);
	return view === undefined ? widget.kind : kindName(view, messages);
}

/** A tile's own buttons while editing: Edit, Remove, and on a phone Move up and Move down. */
function useActions(props: CellProps) {
	const { item, widget, editing, active, onEdit, onRemove, onStep, first, last } = props;
	const { leave } = props.calls;
	const title = useNamed(widget);
	return useMemo(() => {
		const step = (by: -1 | 1) => () => {
			onStep(item.widget, by);
		};
		const remove = () => {
			onRemove(item.widget);
		};
		return editing ? (
			<TileActions
				title={title}
				active={active}
				onEdit={() => {
					if (active) leave();
					else onEdit(item.widget);
				}}
				onRemove={remove}
				onUp={first ? undefined : step(-1)}
				onDown={last ? undefined : step(1)}
				menu={<TileMenu widgetId={item.widget} title={title} onRemove={remove} />}
			/>
		) : null;
	}, [editing, active, title, item.widget, onEdit, onRemove, onStep, leave, first, last]);
}

/** How a tile of a kind (`defineKind`) is edited where it is, and what its cell listens for. */
function useCellEditing(props: CellProps, cell: RefObject<HTMLElement | null>) {
	const { renderers } = useDashboards();
	const { widget, editing, active, calls } = props;
	const widgetId = props.item.widget;
	const own = editing && viewOf(renderers[widget.kind]) !== undefined;
	const inPlace = own && opensOf(renderers, widget.kind) === "nothing";
	const here = useMemo<EditingHere | undefined>(
		() =>
			editing
				? {
						widgetId,
						active,
						activate: () => {
							calls.enter(widgetId);
						},
						done: calls.leave,
						update: (...change) => {
							calls.update(widgetId, ...change);
						},
						...(inPlace
							? {
									retitle: (title: string) => {
										calls.retitle(widgetId, title);
									},
								}
							: {}),
					}
				: undefined,
		[editing, widgetId, active, calls, inPlace],
	);
	return { here, handlers: useEnteredCell({ id: widgetId, cell, active, inPlace, calls }) };
}

/** One widget in its place on the grid; while editing, with its grip, corner, Edit and Remove. */
export const Cell = memo(function Cell(props: CellProps) {
	const { messages } = useDashboards();
	const savedHeights = useContext(SavedHeightsContext);
	const { item, widget, mark, editing, active } = props;
	const name = useNamed(widget);
	const ref = useBringIntoView(props.fresh || props.lit);
	// Just saved from the builder: focus comes back to the tile it made or changed.
	useEffect(() => {
		if (props.fresh && editing && !active)
			ref.current?.querySelector<HTMLElement>(".dd-tile-edit")?.focus();
	}, [props.fresh, editing, active, ref]);
	const actions = useActions(props);
	const { here, handlers } = useCellEditing(props, ref);
	const badge = useMemo(
		() =>
			mark === undefined ? undefined : <span className="dd-mark">{messages.marks[mark]}</span>,
		[mark, messages],
	);
	return (
		// biome-ignore lint/a11y/noStaticElementInteractions: a press on a tile is a shorter way to its Edit button, which a keyboard has.
		<div
			ref={ref}
			{...handlers}
			className="dd-cell"
			data-saved={savedHeights ? "" : undefined}
			data-widget={item.widget}
			data-kind={widget.kind}
			data-fresh={props.fresh}
			data-lit={props.lit}
			data-mark={mark}
			data-moving={props.moving}
			data-active={active ? "" : undefined}
			data-selected={props.selected ? "" : undefined}
			style={placeOf(item)}
		>
			{editing ? <Handles item={item} title={name} handle={props.handle} /> : null}
			<TileEditingContext.Provider value={here}>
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
			</TileEditingContext.Provider>
		</div>
	);
}, sameCell);

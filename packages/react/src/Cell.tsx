import type { LayoutItem, TileResult, Widget } from "@derive-dashboards/core";
import { memo, useMemo } from "react";
import type { Arranger } from "./arrange";
import { useDashboards } from "./context";
import { TileActions } from "./Editing";
import type { Mark } from "./marks";
import { placeOf, useBringIntoView } from "./place";
import { Tile } from "./Tile";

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
};

const samePlace = (a: LayoutItem, b: LayoutItem) =>
	a.widget === b.widget && a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;

/** A cell draws again only when something it shows changed; a new layout list with its place unchanged is not that. */
const sameCell = (a: CellProps, b: CellProps) =>
	samePlace(a.item, b.item) &&
	// Object.keys gives string[]; these are CellProps' own keys, as both objects are CellProps.
	(Object.keys(a) as (keyof CellProps)[]).every((key) => key === "item" || a[key] === b[key]);

/** One widget in its place on the grid; while editing, with its grip, corner, Edit and Remove. */
export const Cell = memo(function Cell(props: CellProps) {
	const { messages } = useDashboards();
	const { item, widget, mark, editing, busy, onEdit, onRemove } = props;
	const ref = useBringIntoView(props.fresh || props.lit);
	const actions = useMemo(
		() =>
			editing ? (
				<TileActions
					busy={busy}
					title={widget.title}
					onEdit={() => {
						onEdit(item.widget);
					}}
					onRemove={() => {
						onRemove(item.widget);
					}}
				/>
			) : null,
		[editing, busy, widget.title, item.widget, onEdit, onRemove],
	);
	const badge = useMemo(
		() =>
			mark === undefined ? undefined : <span className="dd-mark">{messages.marks[mark]}</span>,
		[mark, messages],
	);
	return (
		<div
			ref={ref}
			className="dd-cell"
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
				controlLabels={props.controlLabels}
				actions={actions}
				badge={badge}
			/>
		</div>
	);
}, sameCell);

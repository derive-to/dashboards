import type { TileAnswer, Widget } from "@derive-dashboards/core";
import type { ReactNode } from "react";
import { useDashboards } from "../context";
import { TableTile } from "../renderers/index";
import { type Builder, useBuilder } from "./useBuilder";

/** What the preview's tile shows: the chart, or why there is none. */
function Body({
	b,
	tile,
	widget,
}: {
	b: Builder;
	tile: TileAnswer | undefined;
	widget: Widget;
}): ReactNode {
	const { renderers, locale, messages } = useDashboards();
	const Renderer = renderers[b.state.kind] ?? renderers["table"];
	const { error } = b.preview;
	if (error !== undefined) return <div className="dd-tile-state dd-tile-error">{error}</div>;
	if (tile === undefined) return <div className="dd-tile-state">{messages.loading}</div>;
	if (tile.unreadable === true) return <div className="dd-tile-state">{messages.noAccess}</div>;
	if (tile.rows.length === 0) return <div className="dd-tile-state">{messages.noData}</div>;
	if (Renderer === undefined) return null;
	return (
		<Renderer
			answer={tile}
			widget={widget}
			messages={messages}
			{...(locale === undefined ? {} : { locale })}
		/>
	);
}

/** The rows under the chart, as a table, so the numbers can be read exactly. */
function Data({ tile, widget }: { tile: TileAnswer; widget: Widget }) {
	const { locale, messages } = useDashboards();
	return (
		<div className="dd-tile dd-builder-data">
			<div className="dd-row">
				<b>{messages.data}</b>
				<span className="dd-muted">{messages.rowCount(tile.rows.length)}</span>
			</div>
			<div className="dd-tile-body">
				<TableTile
					answer={tile}
					widget={widget}
					messages={messages}
					{...(locale === undefined ? {} : { locale })}
				/>
			</div>
		</div>
	);
}

/** The live chart, drawn by the same renderer a tile uses; with `data`, its rows under it. */
export function Preview({ b, data = false }: { b: Builder; data?: boolean }) {
	const { messages } = useDashboards();
	const widget = b.widget;
	if (widget === undefined)
		return (
			<div className="dd-builder-empty">
				<b>{messages.pickMeasure}</b>
				<span>{messages.pickMeasureHint}</span>
			</div>
		);
	const answer = b.preview.answer;
	const tile = answer === undefined ? undefined : { ...answer, widgetId: "preview" };
	return (
		<>
			<div className="dd-tile dd-builder-preview" aria-busy={b.preview.loading}>
				<h3 className="dd-tile-title">{b.state.title || messages.untitledWidget}</h3>
				<div className="dd-tile-body">
					<Body b={b} tile={tile} widget={widget} />
				</div>
			</div>
			{data && tile !== undefined && tile.rows.length > 0 ? (
				<Data tile={tile} widget={widget} />
			) : null}
		</>
	);
}

/** A widget drawn from its own query, outside any dashboard: what the builder saved. */
export function WidgetPreview({ widget }: { widget: Widget }) {
	return <Preview b={useBuilder(widget)} />;
}

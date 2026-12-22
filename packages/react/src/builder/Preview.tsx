import type { TileAnswer, Widget } from "@derive-to/dashboards-core";
import { type ReactNode, useContext } from "react";
import { useDashboards } from "../context";
import { ENGLISH } from "../english";
import { isTotal } from "../format";
import { useDashboardMotion } from "../motion";
import { TableTile } from "../renderers/index";
import { SeriesSlotsContext } from "../scope";
import { Loading, queryProblem, Refused, rendererOf, Unrendered } from "../TileState";
import { TileBoundary } from "../tile-boundary";
import { queryNames } from "../tile-queries";
import { KindSketch } from "./KindSketch";
import { type Builder, useBuilder } from "./useBuilder";
import { kindLine } from "./words";

/** What the preview's tile shows: the chart, or why there is none. Explore draws it too. */
export function Body({
	b,
	tile,
	widget,
}: {
	b: Builder;
	tile: TileAnswer | undefined;
	widget: Widget;
}): ReactNode {
	const { renderers, locale, messages } = useDashboards();
	// The dashboard's book, so a value wears here the colour it wears on the board's tiles.
	const slots = useContext(SeriesSlotsContext);
	const error = queryProblem(renderers[widget.kind], widget, messages, b.preview.error);
	if (error !== undefined) return <Refused message={error} />;
	if (tile === undefined) return <Loading />;
	if (tile.unreadable === true) return <div className="dd-tile-state">{messages.noAccess}</div>;
	if (tile.rows.length === 0) return <div className="dd-tile-state">{messages.noData}</div>;
	const Renderer = rendererOf(renderers, widget.kind);
	if (Renderer === undefined) return <Unrendered kind={widget.kind} />;
	// This editor runs one free query. A saved dashboard may have different picks and access.
	if (queryNames(Renderer) !== undefined)
		return (
			<>
				<p className="dd-tile-note">{messages.mainOnly ?? ENGLISH.mainOnly}</p>
				<Data tile={tile} widget={widget} />
			</>
		);
	return (
		<Renderer
			answer={tile}
			widget={widget}
			messages={messages}
			timeZone={tile.receipt.calendar.timezone}
			{...(slots === undefined ? {} : { slots })}
			{...(locale === undefined ? {} : { locale })}
		/>
	);
}

const DATA_ROWS = 5;

/** The first rows under the chart, as a table, so the numbers can be read exactly. */
function Data({ tile, widget }: { tile: TileAnswer; widget: Widget }) {
	const { locale, messages } = useDashboards();
	// A total row stands for every group: it is no row of data of its own. The first rows of
	// data are shown, the total under them, and what is left is counted the same way.
	const data = tile.rows.filter((row) => !row.some((cell) => isTotal(cell)));
	const totals = tile.rows.filter((row) => row.some((cell) => isTotal(cell)));
	const more = data.length - DATA_ROWS;
	const first = { ...tile, rows: [...data.slice(0, DATA_ROWS), ...totals] };
	return (
		<div className="dd-tile dd-builder-data">
			<div className="dd-row">
				<b>{messages.data}</b>
				<span className="dd-muted">{messages.rowCount(data.length)}</span>
			</div>
			<div className="dd-tile-body">
				<TableTile
					answer={first}
					widget={widget}
					messages={messages}
					timeZone={tile.receipt.calendar.timezone}
					{...(locale === undefined ? {} : { locale })}
				/>
				{more > 0 ? <p className="dd-muted">{messages.moreRows(more)}</p> : null}
			</div>
		</div>
	);
}

/**
 * In the chart's place before a measure is picked: a sketch of the kind picked and what to do,
 * the kind's line a pointer away.
 */
function Empty({ b }: { b: Builder }) {
	const { messages } = useDashboards();
	const { kind } = b.state;
	const says = kindLine(messages, kind);
	return (
		<div className="dd-builder-empty">
			<KindSketch kind={kind} />
			<b title={says}>{messages.pickMeasure}</b>
		</div>
	);
}

/** The line under the title, as a tile on a dashboard says it; nothing where there is none. */
function Described({ text }: { text: string | undefined }) {
	return text === undefined || text === "" ? null : <p className="dd-tile-description">{text}</p>;
}

/** The live chart, drawn by the same renderer a tile uses; with `data`, its rows under it. */
export function Preview({ b, data = false }: { b: Builder; data?: boolean }) {
	const { messages, renderers, onError } = useDashboards();
	const { mode } = useDashboardMotion();
	const widget = b.widget;
	if (widget === undefined) return <Empty b={b} />;
	const showRows =
		data && b.state.kind !== "table" && queryNames(renderers[widget.kind]) === undefined;
	const answer = b.preview.answer;
	const tile = answer === undefined ? undefined : { ...answer, widgetId: "preview" };
	return (
		<>
			<div
				className="dd-tile dd-builder-preview"
				data-dd-motion={mode}
				aria-busy={b.preview.loading}
			>
				{/* A tile's header, as on a dashboard: the title grows along it, not down the tile. */}
				<header className="dd-tile-header">
					<h3 className="dd-tile-title">{b.state.title || messages.untitledWidget}</h3>
				</header>
				<Described text={b.state.description} />
				<div className="dd-tile-body">
					{/* A renderer that throws says why here, as on a tile, and the builder goes on. */}
					<TileBoundary
						of={[answer, b.state.kind, renderers]}
						said={messages.tileFailed}
						tile={{ widgetId: "preview", kind: widget.kind }}
						told={onError}
					>
						<Body b={b} tile={tile} widget={widget} />
					</TileBoundary>
				</div>
			</div>
			{showRows && tile !== undefined && tile.rows.length > 0 ? (
				<Data tile={tile} widget={widget} />
			) : null}
		</>
	);
}

/** A widget drawn from its own query, outside any dashboard: what the builder saved. */
export function WidgetPreview({ widget }: { widget: Widget }) {
	return <Preview b={useBuilder(widget)} />;
}

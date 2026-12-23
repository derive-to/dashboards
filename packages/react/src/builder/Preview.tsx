import type { TileAnswer, Widget } from "@derive-to/dashboards-core";
import { type ReactNode, useContext } from "react";
import { useDashboards } from "../context";
import { ENGLISH } from "../english";
import { isTotal } from "../format";
import type { Messages } from "../messages";
import { useDashboardMotion } from "../motion";
import { TableTile } from "../renderers/index";
import { given } from "../renderers/props";
import { SeriesSlotsContext } from "../scope";
import { Loading, queryProblem, Refused, rendererOf, Unrendered } from "../TileState";
import { TileBoundary } from "../tile-boundary";
import { askedOf, missingQuery, queryNames, withAnswers } from "../tile-queries";
import { KindSketch } from "./KindSketch";
import { type BuiltSlots, SlotsContext } from "./slots";
import { type Builder, useBuilder } from "./useBuilder";
import { kindLine } from "./words";

/** Why an answer has no rows to draw, if it has none. */
function nothingToDraw(tile: TileAnswer, messages: Messages): string | undefined {
	if (tile.unreadable === true) return messages.noAccess;
	return tile.rows.length === 0 ? messages.noData : undefined;
}

/** This editor runs one free query. A saved dashboard may have different picks and access. */
function MainOnly(props: { tile: TileAnswer; widget: Widget }) {
	const { messages } = useDashboards();
	return (
		<>
			<p className="dd-tile-note">{messages.mainOnly ?? ENGLISH.mainOnly}</p>
			<Data {...props} />
		</>
	);
}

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
	const colours = useContext(SeriesSlotsContext);
	const slots = useContext(SlotsContext);
	// A kind of named queries is asked about one at a time: the rest are its page's to miss.
	const failed = b.preview.error;
	const error =
		slots === undefined ? queryProblem(renderers[widget.kind], widget, messages, failed) : failed;
	if (error !== undefined) return <Refused message={error} />;
	if (tile === undefined) return <Loading />;
	const none = nothingToDraw(tile, messages);
	if (none !== undefined) return <div className="dd-tile-state">{none}</div>;
	const Renderer = rendererOf(renderers, widget.kind);
	if (Renderer === undefined) return <Unrendered kind={widget.kind} />;
	if (slots !== undefined) return <SlotTile slots={slots} b={b} tile={tile} widget={widget} />;
	if (queryNames(Renderer) !== undefined) return <MainOnly tile={tile} widget={widget} />;
	const { timezone } = tile.receipt.calendar;
	return (
		<Renderer
			{...{ answer: tile, widget, messages, timeZone: timezone }}
			{...given({ slots: colours, locale })}
		/>
	);
}

/**
 * The preview of a kind with named queries: drawn by its view with the one being edited, where
 * that is all it needs, else that query's rows.
 */
function SlotTile(a: { slots: BuiltSlots; b: Builder; tile: TileAnswer; widget: Widget }) {
	const { renderers, locale, messages } = useDashboards();
	const { slots, b, tile } = a;
	const { query } = b.state;
	const Renderer = rendererOf(renderers, a.widget.kind);
	if (query === undefined || Renderer === undefined) return null;
	const widget = { ...a.widget, title: b.state.title, queries: { [slots.slot]: query } };
	if (missingQuery(renderers[widget.kind], widget) !== undefined)
		return <Data tile={tile} widget={a.widget} />;
	const lead = askedOf(renderers[widget.kind], widget)?.lead;
	return (
		<Renderer
			answer={withAnswers(tile, {}, { lead })}
			widget={widget}
			messages={messages}
			timeZone={tile.receipt.calendar.timezone}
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

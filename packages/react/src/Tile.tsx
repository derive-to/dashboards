import {
	isDateRange,
	sharedDisplay,
	type TileResult,
	type Widget,
} from "@derive-to/dashboards-core";
import { memo, type ReactNode, useContext, useState } from "react";
import { useDashboards } from "./context";
import { useTileDrill } from "./drill/host";
import type { TileDrill } from "./drill/props";
import { ExportButton } from "./export/ExportButton";
import { formatPeriod } from "./format-time";
import { Roving } from "./roving";
import { ScopeContext, SeriesSlotsContext } from "./scope";
import { seriesSlots } from "./series-slots";
import { rendererOf, TileState, Unrendered } from "./TileState";

type Props = {
	widgetId: string;
	widget: Widget;
	result: TileResult | undefined;
	loading: boolean;
	/** Control labels by id, to say which filters do not apply to this tile. */
	controlLabels?: ReadonlyMap<string, string>;
	/** Buttons beside the title, such as Edit and Remove while the dashboard is a draft. */
	actions?: ReactNode;
	/** What changed about it, beside its title: New, Edited, Moved, or a preview's mark. */
	badge?: ReactNode;
	/** The span most tiles cover (`spanKey`), said once for the dashboard, not on each tile. */
	sharedSpan?: string | undefined;
	/** Whether the tile is as tall as what it holds: on a dashboard that is being read. */
	fit?: boolean | undefined;
};

/** Notes under a tile: a viewer's filter that could not apply, or an answer cut at the row cap. */
function Notes({ result, controlLabels }: Props) {
	const { messages } = useDashboards();
	if (result === undefined || "error" in result) return null;
	const dropped = result.receipt.coverage.dropped.map((id) => controlLabels?.get(id) ?? id);
	return (
		<>
			{dropped.length === 0 ? null : (
				<p className="dd-tile-note">{messages.notFilteredBy(dropped)}</p>
			)}
			{result.status === "truncated" ? (
				<p className="dd-tile-note">{messages.firstRows(result.rows.length)}</p>
			) : null}
			{result.drill?.reason === undefined ? null : (
				<p className="dd-tile-note">{messages.drillCut}</p>
			)}
		</>
	);
}

type BodyProps = {
	widget: Widget;
	result: TileResult | undefined;
	loading: boolean;
	drill: TileDrill | undefined;
	/** Whether the tile is as tall as what it holds (`TileRendererProps.fit`). */
	fit?: boolean | undefined;
};

/** Whether an answer has rows to draw. */
const drawable = (
	result: TileResult | undefined,
): result is Extract<TileResult, { rows: unknown }> =>
	result !== undefined &&
	!("error" in result) &&
	result.unreadable !== true &&
	result.rows.length > 0;

/** The answer drawn: a memo of its own, so a change to the tile's buttons or badge never draws the chart again. */
const Body = memo(function Body({ widget, result, loading, drill, fit }: BodyProps) {
	const { renderers, locale, messages, link } = useDashboards();
	// Outside a dashboard (one tile on a page of the host's) the tile keeps a book of its own, so
	// a filter still repaints no series of it.
	const shared = useContext(SeriesSlotsContext);
	const [own] = useState(seriesSlots);
	const slots = shared ?? own;
	if (!drawable(result)) {
		const { empty } = sharedDisplay(widget.display);
		return <TileState result={result} loading={loading} empty={empty ?? messages.noData} />;
	}
	const Renderer = rendererOf(renderers, widget.kind);
	return Renderer === undefined ? (
		<Unrendered kind={widget.kind} />
	) : (
		<Renderer
			answer={result}
			widget={widget}
			messages={messages}
			{...(locale === undefined ? {} : { locale })}
			{...(drill === undefined ? {} : { drill })}
			{...(link === undefined ? {} : { link })}
			{...(fit === true ? { fit } : {})}
			timeZone={result.receipt.calendar.timezone}
			slots={slots}
		/>
	);
});

/** A tile's body: its answer or its state, its marks one tab stop with arrow keys between them. */
function TileBody(props: BodyProps) {
	return (
		<Roving className="dd-tile-body">
			<Body {...props} />
		</Roving>
	);
}

/** Whether a tile's answer was read: not refused, and not one the viewer may not see. */
const wasRead = (
	result: TileResult,
): result is Exclude<TileResult, { error: unknown }> & { unreadable?: never } =>
	!("error" in result) && result.unreadable !== true;

/** The time a tile's answer covers, as a key two tiles share when they cover the same days. */
export const spanKey = (result: TileResult | undefined): string | undefined => {
	if (result === undefined || "error" in result) return undefined;
	const range = result.receipt.range;
	return range === undefined ? undefined : `${range.from}|${range.to}`;
};

/** Whether the viewer has picked dates on this dashboard: some pick of theirs is a range of them. */
function useDatesPicked(): boolean {
	const picks = useContext(ScopeContext)?.picks ?? {};
	return Object.values(picks).some((pick) => isDateRange(pick));
}

/**
 * The time a tile's answer covers, as it read it ("Oct 15 to Nov 14"), so a reader knows its
 * window. A tile covering the span most tiles do leaves it to the dashboard, which says it once.
 * A tile that reads every date says "All time" wherever a reader would take it to cover other
 * dates: once the viewer picks some, so a tile their pick does not move is not taken for one
 * that is broken, and wherever the dashboard says dates of its own (`shared`). A tile that read
 * nothing (one the viewer may not see) says nothing of dates.
 */
export function Span({ result, shared }: { result: Props["result"]; shared?: string | undefined }) {
	const format = useDashboards();
	const picked = useDatesPicked();
	if (result === undefined || !wasRead(result)) return null;
	const range = result.receipt.range;
	if (range === undefined)
		return picked || shared !== undefined ? (
			<p className="dd-tile-span">{format.messages.tileAllTime}</p>
		) : null;
	if (shared !== undefined && spanKey(result) === shared) return null;
	const zone = result.receipt.calendar.timezone;
	return <p className="dd-tile-span">{formatPeriod(range, format, zone)}</p>;
}

/**
 * The span most of the tiles cover: more than half of the tiles that read their data, those
 * that read every date among them. The dashboard says it once and the tiles that cover it
 * leave it out. None when the tiles disagree, or when most read every date.
 */
export function sharedSpan(results: ReadonlyMap<string, TileResult>): string | undefined {
	const counts = new Map<string, number>();
	let read = 0;
	for (const result of results.values()) {
		if (!wasRead(result)) continue;
		read += 1;
		const key = spanKey(result);
		if (key !== undefined) counts.set(key, (counts.get(key) ?? 0) + 1);
	}
	const [top] = [...counts].toSorted((a, b) => b[1] - a[1]);
	return top !== undefined && top[1] * 2 > read ? top[0] : undefined;
}

/**
 * One widget: its title, then its answer, a refusal, or an empty state; and the rows behind it
 * on request (Rows opens its drill on Items). It draws again only when one of its props changes.
 */
export const Tile = memo(function Tile(props: Props) {
	const { messages } = useDashboards();
	const drill = useTileDrill(props.widgetId, props.result);
	return (
		<section
			className="dd-tile"
			aria-busy={props.loading}
			data-kind={props.widget.kind}
			data-widget={props.widgetId}
		>
			<header className="dd-tile-header">
				<h3 className="dd-tile-title" title={props.widget.title} tabIndex={-1}>
					{props.widget.title}
				</h3>
				{props.badge}
				<span className="dd-tile-actions">
					{drawable(props.result) && drill !== undefined ? (
						<button
							type="button"
							className="dd-tile-rows"
							aria-label={messages.rowsBehind(props.widget.title)}
							onClick={() => {
								drill.openAll();
							}}
						>
							{messages.rows}
						</button>
					) : null}
					{drawable(props.result) ? (
						<ExportButton title={props.widget.title} answer={props.result} />
					) : null}
					{props.actions}
				</span>
			</header>
			<Span result={props.result} shared={props.sharedSpan} />
			<TileBody
				widget={props.widget}
				result={props.result}
				loading={props.result === undefined && props.loading}
				drill={drill}
				fit={props.fit}
			/>
			<Notes {...props} />
		</section>
	);
});

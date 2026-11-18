import { sharedDisplay, type TileResult, type Widget } from "@derive-to/dashboards-core";
import { memo, type ReactNode, useContext, useState } from "react";
import { useDashboards } from "./context";
import { useTileDrill } from "./drill/host";
import type { TileDrill } from "./drill/props";
import { ExportButton } from "./export/ExportButton";
import { formatInstantAt } from "./format";
import { SeriesSlotsContext } from "./scope";
import { seriesSlots } from "./series-slots";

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
};

/** Refusals that last only until the dashboard is read again, never shown as errors. */
const PASSING: ReadonlySet<string> = new Set(["VERSION_CONFLICT", "TILE_UNKNOWN"]);

/** The answer's state when there is nothing to draw yet or instead: waiting, refused, unreadable, empty. */
function TileState({
	result,
	loading,
	empty,
}: Pick<Props, "result" | "loading"> & { empty: string }) {
	const { messages } = useDashboards();
	// No answer yet, or a refusal that passes once the dashboard is read again: it is on its way.
	if (result === undefined || ("error" in result && PASSING.has(result.error.code))) {
		const busy = result !== undefined || loading;
		return (
			<div className="dd-tile-state" aria-busy={busy}>
				{busy ? messages.loading : ""}
			</div>
		);
	}
	// The request for every tile failed at once (offline, say): each says so quietly, not as
	// one alert per tile.
	if ("error" in result && result.error.code === "TILES_FAILED")
		return <div className="dd-tile-state dd-tile-error">{messages.tileUnreachable}</div>;
	if ("error" in result)
		return (
			<div className="dd-tile-state dd-tile-error" role="alert">
				{result.error.message}
			</div>
		);
	if (result.unreadable === true) return <div className="dd-tile-state">{messages.noAccess}</div>;
	return <div className="dd-tile-state">{empty}</div>;
}

/** Whether an answer has rows to draw. */
const drawable = (
	result: TileResult | undefined,
): result is Extract<TileResult, { rows: unknown }> =>
	result !== undefined &&
	!("error" in result) &&
	result.unreadable !== true &&
	result.rows.length > 0;

/** The answer drawn: a memo of its own, so a change to the tile's buttons or badge never draws the chart again. */
const Body = memo(function Body({
	widget,
	result,
	loading,
	drill,
}: Pick<Props, "widget" | "result" | "loading"> & { drill: TileDrill | undefined }) {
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
	const Renderer = renderers[widget.kind] ?? renderers.table;
	return Renderer === undefined ? null : (
		<Renderer
			answer={result}
			widget={widget}
			messages={messages}
			{...(locale === undefined ? {} : { locale })}
			{...(drill === undefined ? {} : { drill })}
			{...(link === undefined ? {} : { link })}
			slots={slots}
		/>
	);
});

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

/** Whether a tile has rows behind it to show: an answer the viewer can read. */
const hasRows = (result: TileResult | undefined) =>
	result !== undefined &&
	!("error" in result) &&
	result.unreadable !== true &&
	result.rows.length > 0;

/** The time a tile's answer covers, as a key two tiles share when they cover the same days. */
export const spanKey = (result: TileResult | undefined): string | undefined => {
	if (result === undefined || "error" in result) return undefined;
	const range = result.receipt.range;
	return range === undefined ? undefined : `${range.from}|${range.to}`;
};

/**
 * The time a tile's answer covers, as it read it ("Oct 15 to Nov 14"), so a reader knows its
 * window. A tile covering the span most tiles do leaves it to the dashboard, which says it once.
 */
export function Span({ result, shared }: { result: Props["result"]; shared?: string | undefined }) {
	const format = useDashboards();
	if (result === undefined || "error" in result) return null;
	const range = result.receipt.range;
	if (range === undefined || (shared !== undefined && spanKey(result) === shared)) return null;
	const zone = result.receipt.calendar.timezone;
	const day = (at: string) => formatInstantAt(at, "day", format.locale, zone);
	return (
		<p className="dd-tile-span">{format.messages.drillRange(day(range.from), day(range.to))}</p>
	);
}

/**
 * The span most of the tiles cover, when at least two do and they are most of them: the
 * dashboard says it once and those tiles leave it out. None when the tiles disagree.
 */
export function sharedSpan(results: ReadonlyMap<string, TileResult>): string | undefined {
	const counts = new Map<string, number>();
	let spans = 0;
	for (const result of results.values()) {
		const key = spanKey(result);
		if (key === undefined) continue;
		spans += 1;
		counts.set(key, (counts.get(key) ?? 0) + 1);
	}
	const [top] = [...counts].toSorted((a, b) => b[1] - a[1]);
	return top !== undefined && top[1] >= 2 && top[1] * 2 > spans ? top[0] : undefined;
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
					{hasRows(props.result) && drill !== undefined ? (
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
			<div className="dd-tile-body">
				<Body
					widget={props.widget}
					result={props.result}
					loading={props.result === undefined && props.loading}
					drill={drill}
				/>
			</div>
			<Notes {...props} />
		</section>
	);
});

import type { TileResult, Widget } from "@derive-to/dashboards-core";
import { memo, type ReactNode } from "react";
import { useDashboards } from "./context";
import { useTileDrill } from "./drill/host";
import { ExportButton } from "./export/ExportButton";
import { formatPeriod } from "./format-time";
import { drawable, TileBody } from "./TileBody";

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
	return <p className="dd-tile-span">{formatPeriod(range, format, zone)}</p>;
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

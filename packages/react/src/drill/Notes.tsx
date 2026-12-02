import type { DrillSummary, ResolvedRange } from "@derive-to/dashboards-core";
import { useDashboards } from "../context";
import { formatPeriod } from "../format-time";
import { formatFull } from "../headline";
import { daysInPrevious } from "../renderers/number-period";
import { trendWindowLabel } from "./words";

/** The value as the line reads it: a ratio as a percent when its column says so. */
export const valueColumn = (summary: DrillSummary) =>
	summary.semantics === "ratio" && summary.column?.format === undefined
		? {
				...summary.column,
				format: "percent" as const,
				fraction: true as const,
				type: "float" as const,
			}
		: summary.column;

/** Show a trend's window separately only when it differs from the selection. */
export function TrendPeriod({
	range,
	summary,
}: {
	range: DrillSummary["range"];
	summary: DrillSummary | undefined;
}) {
	const format = useDashboards();
	const selected = summary?.range;
	if (range === undefined || (range.from === selected?.from && range.to === selected.to))
		return null;
	const period = formatPeriod(range, format, summary?.receipt.calendar.timezone);
	const window = format.messages.drillTrendWindow ?? trendWindowLabel;
	return <span className="dd-drill-range">{summary && !selected ? window(period) : period}</span>;
}

/** The dates a step's value is of, and that they are the period before's where they are. */
function Period({ summary, range }: { summary: DrillSummary; range: ResolvedRange | undefined }) {
	const format = useDashboards();
	const { messages } = format;
	if (range === undefined) return null;
	const period = formatPeriod(range, format, summary.receipt.calendar.timezone);
	return (
		<p className="dd-drill-period">
			{summary.previous === true
				? messages.drillEarlier(
						period,
						range === summary.range ? daysInPrevious(range, summary.followingRange) : undefined,
					)
				: period}
		</p>
	);
}

/**
 * The notes under the value: its dates (its own time step's, else the tile's), a moved value
 * (the viewer's own link only), a shared link's limits.
 */
export function Notes({
	summary,
	period,
	value,
	onRefresh,
}: {
	summary: DrillSummary;
	period?: ResolvedRange | undefined;
	value: string;
	onRefresh: () => void;
}) {
	const format = useDashboards();
	const { messages } = format;
	const clicked = summary.clicked;
	// The value clicked is written as the value beside it is (`formatFull`), so the two differ
	// only when the value moved.
	const previous =
		clicked === undefined || summary.foreign === true
			? undefined
			: formatFull(clicked, valueColumn(summary), format);

	return (
		<>
			<Period summary={summary} range={period ?? summary.range} />
			{previous !== undefined && previous !== value ? (
				<p className="dd-tile-note" role="status">
					{messages.drillMoved(value, previous)}{" "}
					<button type="button" className="dd-button dd-quiet" onClick={onRefresh}>
						{messages.drillRefresh}
					</button>
				</p>
			) : null}
			{summary.omitted === true ? (
				<p className="dd-tile-note" role="status">
					{messages.drillOmitted}
				</p>
			) : null}
			{summary.foreign === true ? (
				<p className="dd-tile-note">
					{messages.drillYours(summary.noun?.other ?? messages.drillNoun(2))}
				</p>
			) : null}
		</>
	);
}

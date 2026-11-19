import type { DrillSummary } from "@derive-to/dashboards-core";
import { useDashboards } from "../context";
import { formatCell, formatInstantAt } from "../format";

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

/** Labels the included days of a half-open drill range in the dashboard's calendar. */
export function drillPeriod(
	range: NonNullable<DrillSummary["range"]>,
	format: ReturnType<typeof useDashboards>,
	zone: string | undefined,
) {
	const day = (at: string) => formatInstantAt(at, "day", format.locale, zone);
	// An end with sub-millisecond digits still includes its truncated millisecond.
	const end = Date.parse(range.to) - (/\.\d{3}\d*[1-9]\d*(?:Z|[+-])/u.test(range.to) ? 0 : 1);
	return format.messages.drillRange(day(range.from), day(new Date(end).toISOString()));
}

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
	return (
		<span className="dd-drill-range">
			{drillPeriod(range, format, summary?.receipt.calendar.timezone)}
		</span>
	);
}

function Period({ summary }: { summary: DrillSummary }) {
	const format = useDashboards();
	const { messages } = format;
	if (summary.range === undefined) return null;
	const period = drillPeriod(summary.range, format, summary.receipt.calendar.timezone);
	return (
		<p className="dd-drill-period">
			{summary.previous === true ? messages.drillEarlier(period) : period}
		</p>
	);
}

/** The notes under the value: the period before, a moved value (the viewer's own link only), a shared link's limits. */
export function Notes({
	summary,
	value,
	onRefresh,
}: {
	summary: DrillSummary;
	value: string;
	onRefresh: () => void;
}) {
	const format = useDashboards();
	const { messages } = format;
	const clicked = summary.clicked;
	const moved =
		summary.foreign !== true &&
		clicked !== undefined &&
		JSON.stringify(clicked) !== JSON.stringify(summary.value);
	return (
		<>
			<Period summary={summary} />
			{moved ? (
				<p className="dd-tile-note" role="status">
					{messages.drillMoved(value, formatCell(clicked, valueColumn(summary), format))}{" "}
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

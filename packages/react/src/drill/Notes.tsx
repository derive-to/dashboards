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

/** For the period before: the note that these are its rows, with its dates. */
function Earlier({ summary }: { summary: DrillSummary }) {
	const format = useDashboards();
	const { messages } = format;
	const { range } = summary;
	if (summary.previous !== true || range === undefined) return null;
	const zone = summary.receipt.calendar.timezone;
	const day = (at: string) => formatInstantAt(at, "day", format.locale, zone);
	return (
		<p className="dd-drill-period">
			{messages.drillEarlier(messages.drillRange(day(range.from), day(range.to)))}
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
			<Earlier summary={summary} />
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

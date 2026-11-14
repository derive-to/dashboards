import { useDashboards } from "../context";
import { DashboardsError } from "../errors";
import { countText } from "./counts";
import type { DrillController } from "./useDrill";

/** A failed read in words a person can act on: out of date (close it), or could not load (try again). */
export function Failed({ d, close }: { d: DrillController; close: () => void }) {
	const { messages } = useDashboards();
	const code = d.error instanceof DashboardsError ? d.error.code : undefined;
	const stale = code === "SELECTION_INVALID" || code === "DRILL_STALE";
	return (
		<p className="dd-tile-error" role="alert">
			{stale ? messages.drillStale : messages.drillFailed}{" "}
			<button type="button" className="dd-button dd-quiet" onClick={stale ? close : d.retry}>
				{stale ? messages.drillStaleClose : messages.drillRetry}
			</button>
		</p>
	);
}

/** On a phone, before the full page: a button with how many rows there are. */
export function SeeRows({ d, onExpand }: { d: DrillController; onExpand: () => void }) {
	const format = useDashboards();
	const count = d.summary?.itemCount;
	return (
		<button type="button" className="dd-button dd-drill-see" onClick={onExpand}>
			{format.messages.drillSee(count === undefined ? "" : countText(count, format))}
		</button>
	);
}

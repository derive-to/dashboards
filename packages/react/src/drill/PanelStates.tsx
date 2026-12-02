import { useEffect } from "react";
import { useDashboards } from "../context";
import { DashboardsError } from "../errors";
import { forSetup, tellSetup, turnedAway } from "../failure-words";
import { countText } from "./counts";
import type { DrillController } from "./useDrill";

/** A refusal the server named (rows a source does not serve, an engine that failed): why, in its words. */
function Why({ error, quiet }: { error: unknown; quiet: boolean }) {
	if (quiet || !(error instanceof DashboardsError) || error.code === "INTERNAL") return null;
	return <span className="dd-drill-why">{error.message} </span>;
}

/** A failed read in words a person can act on: out of date (close it), or could not load (try again). */
export function Failed({ d, close }: { d: DrillController; close: () => void }) {
	const { messages } = useDashboards();
	const code = d.error instanceof DashboardsError ? d.error.code : undefined;
	const stale = code === "SELECTION_INVALID" || code === "DRILL_STALE";
	// What the client says when no handler answered is for whoever set the page up: the console.
	const advice =
		d.error instanceof DashboardsError && forSetup(d.error) ? d.error.message : undefined;
	useEffect(() => {
		if (advice !== undefined) tellSetup(advice);
	}, [advice]);
	const failed = turnedAway(d.error) ? messages.dashboardSignedOut : messages.drillFailed;
	return (
		<p className="dd-tile-error" role="alert">
			{stale ? messages.drillStale : failed}{" "}
			<Why error={d.error} quiet={stale || advice !== undefined} />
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

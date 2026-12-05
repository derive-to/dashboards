import { useEffect } from "react";
import { useDashboards } from "../context";
import { DashboardsError } from "../errors";
import { forSetup, mayPass, tellSetup, turnedAway } from "../failure-words";
import type { Messages } from "../messages";
import { countText } from "./counts";
import type { DrillController } from "./useDrill";

const setupAdvice = (error: unknown) =>
	error instanceof DashboardsError && forSetup(error) ? error.message : undefined;

/** A refusal the server named (rows a source does not serve, an engine that failed): why, in its words. */
function Why(props: { error: unknown; stale: boolean; advice: string | undefined }) {
	const { error } = props;
	if (props.stale || props.advice !== undefined) return null;
	if (!(error instanceof DashboardsError) || error.code === "INTERNAL") return null;
	return <span className="dd-drill-why">{error.message} </span>;
}

/**
 * A refusal that asking again gets again (a drill the source does not serve, a request it
 * cannot read): it says only why, with no Try again that cannot work.
 */
function refusedAgain(refusal: DashboardsError, saidOtherwise: boolean) {
	if (refusal.code === "DRILL_UNSUPPORTED") return true;
	return !saidOtherwise && refusal.code !== "INTERNAL" && !mayPass(refusal);
}

/** What a failed read says first: out of date, signed out, or could not load. */
function failedWords(error: unknown, stale: boolean, messages: Messages) {
	if (stale) return messages.drillStale;
	return turnedAway(error) ? messages.dashboardSignedOut : messages.drillFailed;
}

/** A failed read in words a person can act on: out of date (close it), or could not load (try again). */
export function Failed({ d, close }: { d: DrillController; close: () => void }) {
	const { messages } = useDashboards();
	const refusal = d.error instanceof DashboardsError ? d.error : undefined;
	const code = refusal?.code;
	const stale = code === "SELECTION_INVALID" || code === "DRILL_STALE";
	// What the client says when no handler answered is for whoever set the page up: the console.
	const advice = setupAdvice(d.error);
	useEffect(() => {
		if (advice !== undefined) tellSetup(advice);
	}, [advice]);
	if (refusal !== undefined && refusedAgain(refusal, stale || advice !== undefined))
		return (
			<p className="dd-tile-error" role="alert">
				{refusal.message}
			</p>
		);
	return (
		<p className="dd-tile-error" role="alert">
			{failedWords(d.error, stale, messages)} <Why error={d.error} stale={stale} advice={advice} />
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

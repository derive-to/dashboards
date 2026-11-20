import { useEffect } from "react";
import { useDashboards } from "./context";
import type { Messages } from "./messages";

// A dashboard that could not be read, said to the person looking at it in words they can act
// on. The handler's own refusals are written for them. What the client says when no handler
// answered is written for whoever set the page up, so it goes to the console.

type Failure = { status: number; code: string; message: string };

/**
 * Failures the client words for whoever set the page up, not for the person looking at it: no
 * handler answered at the path, so the message says where to mount one and which header to
 * expose. A viewer meets it when their session ends and the host's sign-in layer answers in the
 * handler's place.
 */
const FOR_SETUP: ReadonlySet<string> = new Set(["NO_HANDLER"]);

/** The setup advice already told, so each is told once, not on every draw. */
const told = new Set<string>();

/** Tells setup advice where its reader looks, the console, and says whether there was any. */
function useSetupAdvice(failure: Failure | undefined) {
	const advice = failure !== undefined && FOR_SETUP.has(failure.code) ? failure.message : undefined;
	useEffect(() => {
		if (advice === undefined || told.has(advice)) return;
		told.add(advice);
		// oxlint-disable-next-line no-console -- setup advice has no other surface: the page shows a viewer what a viewer can do.
		console.error(`derive-dashboards: ${advice}`);
	}, [advice]);
	return advice !== undefined;
}

/**
 * What follows "This dashboard could not be loaded.": why, in the handler's own words, for a
 * refusal that will not pass on a retry (403, 400); a way to sign in again where something in
 * front of the handler turned the viewer away; else nothing, and the page offers to try again.
 */
function reasonOf(
	failure: Failure | undefined,
	setup: boolean,
	messages: Messages,
): string | undefined {
	if (failure === undefined || failure.status < 400 || failure.status >= 500) return undefined;
	if (!setup) return `${failure.message} (${failure.code})`;
	if (failure.status === 401 || failure.status === 403) return messages.dashboardSignedOut;
	return undefined;
}

/** The dashboard could not be read and there is nothing to show: say so, and why or offer to try again. */
export function LoadFailed({
	onRetry,
	failure,
}: {
	onRetry: () => void;
	failure: Failure | undefined;
}) {
	const { messages } = useDashboards();
	const reason = reasonOf(failure, useSetupAdvice(failure), messages);
	return (
		<div className="dd-tile-error" role="alert">
			{messages.dashboardFailed}{" "}
			{reason === undefined ? (
				<button type="button" className="dd-button dd-quiet" onClick={onRetry}>
					{messages.drillRetry}
				</button>
			) : (
				<span className="dd-tile-note">{reason}</span>
			)}
		</div>
	);
}

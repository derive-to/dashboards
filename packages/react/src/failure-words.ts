import { DashboardsError } from "./errors";
import type { Messages } from "./messages";

// What a failed request says on the page, to the person looking at it. The handler's own
// refusals are written for them. What the client says when no handler answered is written for
// whoever set the page up (where to mount the handler, which header to expose), so it goes to
// the console, and the page says what a viewer can do. One rule, for every place a failure is
// shown: loading a dashboard, making one, restoring a version.

/** A request that failed, as the client says it: the status, the code and its own words. */
export type Failure = { status: number; code: string; message: string };

/**
 * Failures the client words for whoever set the page up, not for the person looking at it: no
 * handler answered at the path. A viewer meets it when their session ends and the host's
 * sign-in layer answers in the handler's place.
 */
const FOR_SETUP: ReadonlySet<string> = new Set(["NO_HANDLER"]);

/** Whether a failure's own words are setup advice. */
export const forSetup = (failure: Failure) => FOR_SETUP.has(failure.code);

/** The setup advice already told, so each is told once, not on every draw. */
const told = new Set<string>();

/** Tells setup advice where its reader looks: the browser's console. */
export function tellSetup(advice: string): void {
	if (told.has(advice)) return;
	told.add(advice);
	// oxlint-disable-next-line no-console -- setup advice has no other surface: the page shows a viewer what a viewer can do.
	console.error(`derive-dashboards: ${advice}`);
}

/** Refusals that pass on a later try: asked too often, or too slow to arrive. */
const PASSING: ReadonlySet<number> = new Set([408, 425, 429]);

/** Whether asking again may work: the network, a server's failure, or a refusal that passes. */
export const mayPass = (failure: Failure | undefined) =>
	failure === undefined ||
	failure.status < 400 ||
	failure.status >= 500 ||
	PASSING.has(failure.status);

/** Statuses that say to wait and ask again: asked too often, too early, too slowly, or a server not ready. */
const BUSY: ReadonlySet<number> = new Set([...PASSING, 503]);

/**
 * What a failure that may pass says, where something answered: whether waiting helps. The
 * server is busy, or it failed. It was reached either way, so neither says it was not.
 */
export const passingWords = (failure: Failure, messages: Messages) =>
	BUSY.has(failure.status) ? messages.dashboardBusy : messages.dashboardServerFailed;

/** Whether something in front of the handler turned the viewer away: a 401 or a 403 no handler sent. */
export const turnedAway = (failure: unknown): failure is DashboardsError =>
	failure instanceof DashboardsError &&
	forSetup(failure) &&
	(failure.status === 401 || failure.status === 403);

/**
 * Whether the viewer is signed out: the handler's own 401, its host's `viewer` having found no
 * one, or something in front of the handler turning them away (`turnedAway`). Its own 403 is
 * not: that viewer is signed in, and may not see what they asked for.
 */
export const signedOut = (failure: unknown): failure is DashboardsError =>
	failure instanceof DashboardsError && (failure.status === 401 || turnedAway(failure));

/**
 * What a viewer is told in place of setup advice: to sign in again where something in front of
 * the handler turned them away (a 401, a 403), else that the page is not set up, which only
 * whoever set it up can change.
 */
export const setupWords = (failure: Failure, messages: Messages) =>
	failure.status === 401 || failure.status === 403
		? messages.dashboardSignedOut
		: messages.dashboardSetup;

/**
 * What a failed action says on the page: that the server cannot be reached, where the request
 * never arrived; the handler's own words for its refusal; or, where no handler answered, what
 * a viewer can do (sign in again, wait, nothing), the setup advice going to the console.
 */
export function failureWords(failure: unknown, messages: Messages): string {
	// fetch itself failed (offline, server down): the request never arrived.
	if (failure instanceof TypeError) return messages.serverUnreachable;
	if (!(failure instanceof DashboardsError))
		return failure instanceof Error ? failure.message : String(failure);
	if (!forSetup(failure)) return failure.message;
	tellSetup(failure.message);
	return mayPass(failure) ? passingWords(failure, messages) : setupWords(failure, messages);
}

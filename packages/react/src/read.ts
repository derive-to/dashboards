import { CONTRACT_VERSION, type CoreContract, type TileLine } from "@derive-to/dashboards-core";
import { DashboardsError } from "./errors";

/**
 * Schemas the client checks answers with: `{ answers: answerSchemas, tileLine: tileLineSchema }`
 * from `derive-dashboards/core/schema`. Anything with a `parse` that returns the answer or
 * throws fits, so the client itself never imports a schema library: a host that wants answers
 * checked pays for it, one that does not pays nothing.
 */
export type ClientSchemas = {
	answers: { [P in keyof CoreContract]: { parse(input: unknown): CoreContract[P]["answer"] } };
	tileLine: { parse(input: unknown): TileLine };
};

/** Statuses a server or a proxy answers with when it cannot answer just now, whatever is mounted. */
const AWAY: ReadonlySet<number> = new Set([408, 425, 429]);

/** The path of a URL, absolute or relative to the page. */
const pathOf = (url: string) => new URL(url || "/", "http://x/").pathname;

/**
 * What the client says of a failure no handler sent, to whoever set the page up. A 401 or a 403
 * is most often a sign-in layer in front of the handler, turning away a session that ended. A
 * server's own failure (a 500, a 502) or a refusal for now (a 429) is most often a proxy or a
 * server that could not answer, with the mount as it should be. Any other is most often nothing
 * mounted at the path.
 */
function noHandler(response: Response): string {
	const path = pathOf(response.url);
	const status = String(response.status);
	if (response.status === 401 || response.status === 403)
		return `Something in front of the dashboards handler answered ${path} (${status}): most often a sign-in layer turning away a session that ended. If the viewer is signed in, check that the handler is mounted at that path and that requests to it pass that layer.`;
	if (response.status >= 500 || AWAY.has(response.status))
		return `Something in front of the dashboards handler answered ${path} (${status}): most often a proxy or a server that could not answer just now. The page offers to try again. If it keeps happening, check the server behind that path before the mount.`;
	return `No dashboards handler answered ${path} (${status}). Mount the handler at that path, or set the client's baseURL to where it is mounted. A server on another origin must also expose the dd-contract header.`;
}

/** Whether an answer is a redirect: followed by the browser, or left for the caller (`redirect: "manual"`). */
const redirect = (response: Response) =>
	response.redirected ||
	response.type === "opaqueredirect" ||
	(response.status >= 300 && response.status < 400);

/**
 * Whether an answer is a redirect that fetch left for the caller (`redirect: "manual"`), not
 * the handler's: an opaque redirect in a browser, a 3xx elsewhere, with no fingerprint.
 */
export const unfollowed = (response: Response) =>
	response.headers.get("dd-contract") === null &&
	(response.type === "opaqueredirect" || (response.status >= 300 && response.status < 400));

/**
 * A redirect the browser would not let this page follow and read: most often a sign-in page on
 * another site (Okta, Auth0, a cloud's access proxy) turning away a session that ended. It is a
 * viewer turned away, as a sign-in layer's 401 is, so the page says the same.
 */
export function redirectedAway(url: string): DashboardsError {
	return new DashboardsError(401, {
		code: "NO_HANDLER",
		message: `The request to ${pathOf(url)} was redirected somewhere this page may not read: most often a sign-in page on another site turning away a session that ended. If the viewer is signed in, check that requests to that path reach the dashboards handler without a redirect.`,
	});
}

/** Whether an ok answer is a web page, which the handler never sends. */
const webPage = (response: Response) =>
	response.ok && (response.headers.get("content-type") ?? "").toLowerCase().startsWith("text/html");

/** Where a redirect sent the request, when the answer says: the page it ended at, or its Location. */
function sentTo(response: Response): string | undefined {
	if (response.redirected) return pathOf(response.url);
	const location = response.headers.get("location");
	return location === null ? undefined : pathOf(location);
}

/**
 * What the client says, to whoever set the page up, of a redirect or a web page answered where
 * the handler was asked: most often a sign-in layer sending a viewer whose session ended to its
 * sign-in page, the way most of them turn a viewer away.
 */
function signInPage(response: Response, asked: string): string {
	const check =
		"If the viewer is signed in, check that requests to that path reach the dashboards handler without one.";
	if (!redirect(response))
		return `The request to ${asked} was answered with a web page, not by the dashboards handler: most often a sign-in page shown in place of a session that ended, or a site's own page where nothing is mounted at that path. ${check}`;
	const to = sentTo(response);
	const where =
		to === undefined ? "redirected, and the browser does not say where" : `redirected to ${to}`;
	return `The request to ${asked} was ${where}: most often a sign-in page turning away a session that ended. ${check}`;
}

/**
 * Why an answer with no fingerprint is not the handler's, or nothing where it may be. A redirect
 * or a web page is a viewer turned away, as a sign-in layer's 401 is, so the page says the same.
 */
function notTheHandler(response: Response, asked: string): DashboardsError | undefined {
	if (redirect(response) || webPage(response))
		return new DashboardsError(401, { code: "NO_HANDLER", message: signInPage(response, asked) });
	if (!response.ok)
		return new DashboardsError(response.status, {
			code: "NO_HANDLER",
			message: noHandler(response),
		});
	return undefined;
}

/**
 * A server from another release: its answers are not read, whatever they hold. An answer with
 * no fingerprint is refused too when nothing else checks it (no schemas), so a proxy that strips
 * the header, or a cross-origin server that does not expose it, cannot turn the check off
 * silently. `url` is what was asked for, which a redirected answer no longer says.
 */
export function checkContract(
	response: Response,
	schemas: ClientSchemas | undefined,
	url: string,
): void {
	const sent = response.headers.get("dd-contract");
	// The handler sends its fingerprint on every answer, refusals too: a failure, a redirect or
	// a web page without one is from something else at that path, most often the host's own
	// "not found" or its sign-in layer.
	const other = sent === null ? notTheHandler(response, pathOf(url)) : undefined;
	if (other !== undefined) throw other;
	if (sent === null && schemas === undefined)
		throw new DashboardsError(502, {
			code: "CONTRACT_MISMATCH",
			message:
				"The server's answer has no dd-contract header, so this page cannot tell it is the same release. A proxy may be removing it; a server on another origin must expose it (Access-Control-Expose-Headers: dd-contract).",
		});
	if (sent !== null && sent !== CONTRACT_VERSION)
		throw new DashboardsError(409, {
			code: "CONTRACT_MISMATCH",
			message: `This page and the dashboards server are from different releases (${CONTRACT_VERSION}, ${sent}). Reload the page.`,
		});
}

/**
 * The one place an answer is taken as the contract says without a check: no schemas were
 * given, and the server's contract fingerprint matched this client's.
 */
function trusted<P extends keyof CoreContract | "/dashboards/tiles">(
	_path: P,
	json: unknown,
): P extends keyof CoreContract ? CoreContract[P]["answer"] : TileLine {
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- see above: fingerprint-checked
	return json as P extends keyof CoreContract ? CoreContract[P]["answer"] : TileLine;
}

/** A schema's refusal, as the client's error: which answer did not match, and where. */
function checked<T>(what: string, parse: () => T): T {
	try {
		return parse();
	} catch (error) {
		throw new DashboardsError(502, {
			code: "CONTRACT_MISMATCH",
			message: `The server's answer to ${what} is not the shape this page expects: ${error instanceof Error ? error.message : "it did not parse"}`,
		});
	}
}

/** How answers are read: checked by the schemas when the host gave them, else on trust. */
export function readerOf(schemas: ClientSchemas | undefined) {
	return {
		answer<P extends keyof CoreContract>(path: P, json: unknown): CoreContract[P]["answer"] {
			return schemas === undefined
				? trusted(path, json)
				: checked(path, () => schemas.answers[path].parse(json));
		},
		line(json: unknown): TileLine {
			return schemas === undefined
				? trusted("/dashboards/tiles", json)
				: checked("/dashboards/tiles", () => schemas.tileLine.parse(json));
		},
	};
}

export type Reader = ReturnType<typeof readerOf>;

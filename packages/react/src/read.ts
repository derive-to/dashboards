import {
	CONTRACT_VERSION,
	type CoreContract,
	type OpenLine,
	type TileLine,
} from "@derive-to/dashboards-core";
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
	if (response.status === 413)
		return `Something in front of the dashboards handler refused the request to ${path} as too large (413): most often a body parser's limit (express.json() takes 100 kB unless told otherwise). Mount the handler before that parser, or raise its limit for that path.`;
	if (response.status >= 500 || AWAY.has(response.status))
		return `Something in front of the dashboards handler answered ${path} (${status}): most often a proxy or a server that could not answer just now. The page offers to try again. If it keeps happening, check the server behind that path before the mount.`;
	return `No dashboards handler answered ${path} (${status}). Mount the handler at that path, or set the client's baseURL to where it is mounted. A server on another origin must also expose the dd-contract header.`;
}

/** Whether an answer is a redirect nobody followed: an opaque redirect in a browser, a 3xx elsewhere. */
const leftUnfollowed = (response: Response) =>
	response.type === "opaqueredirect" || (response.status >= 300 && response.status < 400);

/**
 * Whether an answer is a redirect that fetch left for the caller (`redirect: "manual"`), not
 * the handler's: one nobody followed, with no fingerprint.
 */
export const unfollowed = (response: Response) =>
	response.headers.get("dd-contract") === null && leftUnfollowed(response);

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

/** The types a web page is sent as: HTML, or XHTML. */
const PAGE_TYPES = ["text/html", "application/xhtml+xml"];

/** Redirects that keep a request's method and body, so the handler behind one reads it as sent. */
const KEEPS_METHOD: ReadonlySet<number> = new Set([307, 308]);

/** The handler's own words for a refusal, or the status's where its body has none. */
async function ownWords(response: Response): Promise<string> {
	const parsed: unknown = await response.json().catch(() => null);
	const error =
		typeof parsed === "object" && parsed !== null && "error" in parsed ? parsed.error : null;
	const message =
		typeof error === "object" && error !== null && "message" in error ? error.message : null;
	return typeof message === "string" ? message : response.statusText;
}

/**
 * A POST that a redirect turned into a GET: fetch follows a 301, 302 or 303 as a GET, and the
 * handler behind it answers its own 404, since its endpoints answer POST. That is a setup to
 * change, not the handler refusing what was asked, so it is said to whoever set the page up,
 * with the handler's words. Read only by the handler's fingerprint and status, never by its
 * words. A 307 or 308 keeps the POST, so a 404 behind one is the handler's own; in a browser
 * the redirect's status is hidden (an opaque redirect), so there any redirect counts.
 */
export async function methodLost(
	first: Response,
	followed: Response,
	asked: { url: string; method: string | undefined },
): Promise<DashboardsError | undefined> {
	if (asked.method !== "POST" || KEEPS_METHOD.has(first.status)) return undefined;
	if (followed.status !== 404 || followed.headers.get("dd-contract") === null) return undefined;
	const ended = followed.redirected ? ` and ended at ${pathOf(followed.url)}` : "";
	return new DashboardsError(404, {
		code: "NO_HANDLER",
		message: `The request to ${pathOf(asked.url)} was redirected${ended}, where the dashboards handler answered: “${await ownWords(followed)}” A 301, 302 or 303 redirect turns a POST into a GET. In the client's options, set baseURL to where the handler answers, or redirect with 307 or 308.`,
	});
}

/** Whether an ok answer is a web page, which the handler never sends. */
function webPage(response: Response): boolean {
	const type = (response.headers.get("content-type") ?? "").toLowerCase();
	return response.ok && PAGE_TYPES.some((page) => type.startsWith(page));
}

/** Where a redirect sent the request, when the answer says: the page it ended at, or its Location. */
function sentTo(response: Response): string | undefined {
	if (response.redirected) return pathOf(response.url);
	const location = response.headers.get("location");
	return location === null ? undefined : pathOf(location);
}

/**
 * What the client says, to whoever set the page up, of a redirect answered where the handler
 * was asked: most often a sign-in layer sending a viewer whose session ended to its sign-in
 * page, the way most of them turn a viewer away.
 */
function signInPage(response: Response, asked: string): string {
	const to = sentTo(response);
	const where =
		to === undefined ? "redirected, and the browser does not say where" : `redirected to ${to}`;
	return `The request to ${asked} was ${where}: most often a sign-in page turning away a session that ended. If the viewer is signed in, check that requests to that path reach the dashboards handler without one.`;
}

/**
 * Whether an answer with no fingerprint is a viewer turned away to a sign-in page: a redirect
 * left unfollowed, or an answer of success a redirect led to (the sign-in page itself). A
 * redirect that led to an error is that error: a host's own redirect to a proxy's 503 page is
 * an outage, which waiting may mend, not a session that ended.
 */
const turnedToSignIn = (response: Response) =>
	leftUnfollowed(response) || (response.ok && response.redirected);

/**
 * A web page answered with success that no redirect led to: most often the app's own page,
 * which a single-page app sends for every path nothing else answers, the handler's included
 * until it is mounted. That is a setup to change, so it is said to whoever set the page up and
 * never read as a session that ended: signing in again would bring the same page back.
 */
function ownPage(response: Response, asked: string): DashboardsError | undefined {
	if (!webPage(response)) return undefined;
	return new DashboardsError(404, {
		code: "NO_HANDLER",
		message: `The request to ${asked} was answered with a web page, not by the dashboards handler: most often the app's own page, sent for any path nothing is mounted at. Mount the handler at that path, or set the client's baseURL to where it is mounted. A sign-in layer that shows its page in place, without a redirect, answers the same.`,
	});
}

/**
 * Why an answer with no fingerprint is not the handler's, or nothing where it may be. A redirect
 * is a viewer turned away, as a sign-in layer's 401 is, so the page says the same.
 */
function notTheHandler(response: Response, asked: string): DashboardsError | undefined {
	if (turnedToSignIn(response))
		return new DashboardsError(401, { code: "NO_HANDLER", message: signInPage(response, asked) });
	if (!response.ok)
		return new DashboardsError(response.status, {
			code: "NO_HANDLER",
			message: noHandler(response),
		});
	return ownPage(response, asked);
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

/** Whether a path is one of the library's own endpoints, which the schemas have an answer for. */
const isLibraryPath = (schemas: ClientSchemas, path: string): path is keyof CoreContract =>
	Object.hasOwn(schemas.answers, path);

/** How answers are read: checked by the schemas when the host gave them, else on trust. */
export function readerOf(schemas: ClientSchemas | undefined) {
	const answer = <P extends keyof CoreContract>(
		path: P,
		json: unknown,
	): CoreContract[P]["answer"] =>
		schemas === undefined
			? trusted(path, json)
			: checked(path, () => schemas.answers[path].parse(json));
	const any = (path: string, json: unknown): unknown =>
		schemas !== undefined && isLibraryPath(schemas, path) ? answer(path, json) : json;
	const line = (json: unknown): TileLine =>
		schemas === undefined
			? trusted("/dashboards/tiles", json)
			: checked("/dashboards/tiles", () => schemas.tileLine.parse(json));
	return {
		answer,
		/**
		 * Any endpoint's answer, by path, as `call` reads it: a library endpoint's as `answer`
		 * reads it, so `call("/dashboards/get")` is checked as `getDashboard` is; a plugin's,
		 * typed by `TypedCall` from the server's own endpoint, as it came.
		 */
		any,
		line,
		/** An opening's line: each part read as its own endpoint's answer is. */
		opening(json: unknown): OpenLine {
			// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- fingerprint-checked, as `trusted` says; its parts are read below
			const part = json as OpenLine;
			if ("opened" in part) {
				const dashboard = answer("/dashboards/get", part.opened.dashboard);
				return { opened: { ...part.opened, dashboard } };
			}
			if ("beside" in part)
				return part.ok ? { ...part, result: any(part.beside, part.result) } : part;
			return line(json);
		},
	};
}

export type Reader = ReturnType<typeof readerOf>;

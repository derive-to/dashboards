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

/**
 * A server from another release: its answers are not read, whatever they hold. An answer with
 * no fingerprint is refused too when nothing else checks it (no schemas), so a proxy that strips
 * the header, or a cross-origin server that does not expose it, cannot turn the check off
 * silently.
 */
export function checkContract(response: Response, schemas: ClientSchemas | undefined): void {
	const sent = response.headers.get("dd-contract");
	// The handler sends its fingerprint on every answer, refusals too: a failure without one is
	// from something else at that path, most often the host's own "not found".
	if (sent === null && !response.ok)
		throw new DashboardsError(response.status, {
			code: "NO_HANDLER",
			message: `No dashboards handler answered ${new URL(response.url || "http://x/").pathname} (${String(response.status)}). Mount the handler at that path, or set the client's baseURL to where it is mounted. A server on another origin must also expose the dd-contract header.`,
		});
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
	return {
		answer,
		/**
		 * Any endpoint's answer, by path, as `call` reads it: a library endpoint's as `answer`
		 * reads it, so `call("/dashboards/get")` is checked as `getDashboard` is; a plugin's,
		 * typed by `TypedCall` from the server's own endpoint, as it came.
		 */
		any(path: string, json: unknown): unknown {
			return schemas !== undefined && isLibraryPath(schemas, path) ? answer(path, json) : json;
		},
		line(json: unknown): TileLine {
			return schemas === undefined
				? trusted("/dashboards/tiles", json)
				: checked("/dashboards/tiles", () => schemas.tileLine.parse(json));
		},
	};
}

export type Reader = ReturnType<typeof readerOf>;

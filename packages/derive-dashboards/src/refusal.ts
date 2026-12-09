import { BASE_ERROR_CODES, type DashOptions } from "@derive-to/dashboards-core";
import { EngineError } from "@derive-to/dashboards-core/engine";
import { HttpError, isAsyncIterable } from "./http";

// The one place a refusal becomes what a caller sees. Every endpoint runs behind
// `refusalBoundary` (`run` in `handler.ts`), over HTTP and as `api.<name>` alike: so an engine
// refusal is an `HttpError` with one status and code, whichever way it came. And the one place
// any thrown value is told (`told`): as a response, and as one job's line of a stream.

const SERVER_FAULTS = new Set(["PLAN_ASSERTION", "NUMERIC_STORAGE", "ANSWER_INVALID"]);

/** Engine refusals the caller can fix are 400s; a fault of the plan, the data or the host is a 500. */
function engineStatus(error: EngineError): number {
	if (SERVER_FAULTS.has(error.code)) return 500;
	return error.code === "TENANT_MISSING" ? 403 : 400;
}

/** A thrown value as the caller receives it: an engine refusal as its `HttpError`, the rest as it is. */
function refusal(error: unknown): unknown {
	if (!(error instanceof EngineError)) return error;
	return new HttpError(engineStatus(error), error.code, error.message);
}

/**
 * What a thrown value says to whoever asked, always as a refusal, and what it says to the host
 * alone. A refusal says its own code, and what it keeps for the host (its `cause`) goes to
 * `onError`. A request nobody waits for any more is `CANCELLED` and nothing is logged: its
 * statements were cancelled, and logging every one would bury real errors when a busy page is
 * closed. Anything else is the library's or the host's bug: it goes to `onError` (the console
 * by default, so it is seen somewhere) and says `INTERNAL`, never its own message (a database's
 * can name columns and echo stored values) and never a stack.
 */
export function told(
	options: Pick<DashOptions, "onError">,
	error: unknown,
	request: Request,
	stopped?: AbortSignal,
): HttpError {
	// oxlint-disable-next-line no-console -- the host's logger, or the console without one
	const tellHost = options.onError ?? console.error;
	// A stream whose reads were stopped (cancelled, or its request gone): every line is CANCELLED.
	if (stopped?.aborted === true)
		return new HttpError(499, "CANCELLED", BASE_ERROR_CODES.CANCELLED.message);
	const refused = refusal(error);
	if (refused instanceof HttpError) {
		if (refused.cause !== undefined) tellHost(refused.cause, request);
		return refused;
	}
	if (request.signal.aborted)
		return new HttpError(499, "CANCELLED", BASE_ERROR_CODES.CANCELLED.message);
	tellHost(error, request);
	return new HttpError(500, "INTERNAL", BASE_ERROR_CODES.INTERNAL.message);
}

/**
 * An answer as the caller receives it: a stream's lines with a refusal met while reading them
 * thrown as `refusal` gives it; one value as it is.
 */
function refusing(output: unknown): unknown {
	if (!isAsyncIterable(output)) return output;
	const wrapped = lines(output);
	const cancel: unknown = "cancel" in output ? output.cancel : undefined;
	// The stream's own `cancel` (a tile stream's read batch) reaches `ndjson` through the wrapper.
	return typeof cancel === "function" ? Object.assign(wrapped, { cancel }) : wrapped;
}

async function* lines(stream: AsyncIterable<unknown>): AsyncIterable<unknown> {
	try {
		yield* stream;
	} catch (error) {
		throw refusal(error);
	}
}

/**
 * A call behind the boundary: what it throws, and what its stream throws while being read,
 * reach the caller as `refusal` gives them.
 */
export function refusalBoundary<A extends unknown[]>(
	call: (...args: A) => Promise<unknown>,
): (...args: A) => Promise<unknown> {
	return async (...args) => {
		try {
			return refusing(await call(...args));
		} catch (error) {
			throw refusal(error);
		}
	};
}

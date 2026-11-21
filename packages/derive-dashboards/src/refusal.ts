import { EngineError } from "@derive-to/dashboards-core/engine";
import { HttpError, isAsyncIterable } from "./http";

// The one place a refusal becomes what a caller sees. Every endpoint runs behind
// `refusalBoundary` (`run` in `handler.ts`), over HTTP and as `api.<name>` alike: so an engine
// refusal is an `HttpError` with one status and code, whichever way it came.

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
 * An answer as the caller receives it: a stream's lines with a refusal met while reading them
 * thrown as `refusal` gives it; one value as it is.
 */
function refusing(output: unknown): unknown {
	return isAsyncIterable(output) ? lines(output) : output;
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

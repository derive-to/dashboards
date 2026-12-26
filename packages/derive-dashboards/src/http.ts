import type { Issue, RuntimeErrorCode } from "@derive-to/dashboards-core";
import type { EngineErrorCode } from "@derive-to/dashboards-core/engine";

/**
 * A refusal: the handler answers it as a JSON error with its status, and `api.<name>` throws it.
 * An engine refusal arrives as one too, with its own code (`refusal.ts`).
 */
export class HttpError extends Error {
	readonly status: number;
	readonly code: RuntimeErrorCode | EngineErrorCode;
	readonly issues: readonly Issue[] | undefined;
	/**
	 * `issues`: what was wrong, item by item. `cause`: what only the host should see (a
	 * database's own message, which can echo stored values); it goes to `onError`, never into
	 * the answer.
	 */
	constructor(
		status: number,
		code: HttpError["code"],
		message: string,
		more: { issues?: readonly Issue[]; cause?: unknown } = {},
	) {
		const { issues, cause } = more;
		super(message, cause === undefined ? undefined : { cause });
		this.name = "HttpError";
		this.status = status;
		this.code = code;
		this.issues = issues;
	}
}

export function json(status: number, body: unknown): Response {
	return new Response(JSON.stringify(body), {
		status,
		headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
	});
}

export function errorResponse(error: HttpError): Response {
	const issues = error.issues === undefined ? {} : { issues: error.issues };
	return json(error.status, { error: { code: error.code, message: error.message, ...issues } });
}

/** Whether an answer is a stream of lines (`ndjson`) rather than one value. */
export function isAsyncIterable(value: unknown): value is AsyncIterable<unknown> {
	return typeof value === "object" && value !== null && Symbol.asyncIterator in value;
}

/**
 * Streams each value of `lines` as one line of JSON, written as soon as it is ready. The stream
 * stops reading when the client goes away, and calls `lines.cancel` first when it has one.
 *
 * `lines` is read by one loop, which `start` begins while the handler is still answering: what a
 * host keeps for a request (Node's `AsyncLocalStorage`, say) is there for its last tile as for its
 * first. Read from `pull`, a tile would run in the context of whoever reads the body.
 */
export function ndjson(lines: unknown): Response {
	if (!isAsyncIterable(lines)) throw new Error("An ndjson endpoint must return an async iterable.");
	const iterator = lines[Symbol.asyncIterator]();
	const encoder = new TextEncoder();
	const gone = new AbortController();
	/** Lets the loop go on: the client has room for a line, or has gone. */
	let wake = () => {};
	const roomIn = (controller: ReadableStreamDefaultController<Uint8Array>) =>
		new Promise<void>((resolve) => {
			wake = resolve;
			if ((controller.desiredSize ?? 0) > 0) resolve();
		});
	const write = async (controller: ReadableStreamDefaultController<Uint8Array>) => {
		while (!gone.signal.aborted) {
			// oxlint-disable-next-line no-await-in-loop -- one line at a time, as the client reads
			const next = await iterator.next();
			if (gone.signal.aborted) return;
			if (next.done === true) {
				controller.close();
				return;
			}
			controller.enqueue(encoder.encode(`${JSON.stringify(next.value)}\n`));
			// oxlint-disable-next-line no-await-in-loop -- as above
			await roomIn(controller);
		}
	};
	const body = new ReadableStream<Uint8Array>({
		start(controller) {
			write(controller).catch((error: unknown) => {
				if (!gone.signal.aborted) controller.error(error);
			});
		},
		pull() {
			wake();
		},
		async cancel() {
			gone.abort();
			wake();
			// Stops the stream's reads at once: `return` waits until a pending line is given.
			const cancel: unknown = "cancel" in lines ? lines.cancel : undefined;
			if (typeof cancel === "function") cancel.call(lines);
			await iterator.return?.();
		},
	});
	return new Response(body, {
		status: 200,
		headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store" },
	});
}

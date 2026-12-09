import type { Model } from "@derive-to/dashboards-core";
import {
	type DispatchEntry,
	dispatch,
	type ProviderAnswer,
	type ProviderRead,
	type QueryProvider,
	type ReadContext,
} from "@derive-to/dashboards-core/engine";
import { boundedCall, pastDeadline } from "./bounded";

// One request's reads of a provider that batches (`combines` or `answerMany`), sent together:
// a queue per connection, sent `batchWaitMs` after its first read, through core's `dispatch`
// (groups, one call, each read's own answer, each failed group's reads asked once alone).
// Request-owned and passed down as `sharedReads` is; no tile tracking. See specs/ReadBatch.tla.

/** Whether a provider's reads go through the batch: it merges reads, or takes several at once. */
export const batches = (provider: QueryProvider) =>
	provider.combines === true || provider.answerMany !== undefined;

/** One read waiting in a queue, until it is sent or stops. */
type Waiting = {
	read: ProviderRead;
	model: Model;
	context: ReadContext;
	source: QueryProvider;
	settled: boolean;
	/** Settles the read at its own deadline while it still waits in the queue. */
	expiry?: ReturnType<typeof setTimeout>;
	resolve: (answer: ProviderAnswer) => void;
	reject: (error: unknown) => void;
};

type Queue = { waiting: Waiting[]; timer: ReturnType<typeof setTimeout> };

export type ReadBatch = {
	/** The request's reads stop on this: the request's own signal, or the stream cancelled. */
	readonly signal: AbortSignal;
	/** A provider whose `answer` queues the read in this batch, under the connection's name. */
	provider(name: string, source: QueryProvider, model: Model): QueryProvider;
	/**
	 * The stream ended: what is queued is sent now, what is in flight finishes (and may still be
	 * asked again alone), and later reads go straight to their provider.
	 */
	close(): void;
	/** The stream was cancelled: nothing more is sent. Does nothing once closed. */
	cancel(): void;
};

/** Why the reads stopped, as an Error. */
const reasonOf = (signal: AbortSignal): Error => {
	const reason: unknown = signal.reason;
	return reason instanceof Error
		? reason
		: new Error("The request was aborted.", { cause: reason });
};

/** A batch for one request; `waitMs` is `query.batchWaitMs`. */
export function readBatch(request: Request, waitMs: number): ReadBatch {
	const stop = new AbortController();
	const queues = new Map<string, Queue>();
	let closed = false;

	const settle = (w: Waiting, done: () => void) => {
		if (w.settled) return;
		w.settled = true;
		clearTimeout(w.expiry);
		done();
	};

	// A queued read past its deadline settles then, and leaves its queue; an empty queue is not sent.
	const expire = (name: string, w: Waiting) => {
		settle(w, () => {
			w.reject(pastDeadline());
		});
		const queue = queues.get(name);
		if (queue === undefined) return;
		queue.waiting = queue.waiting.filter((x) => x !== w);
		if (queue.waiting.length > 0) return;
		clearTimeout(queue.timer);
		queues.delete(name);
	};

	// Aborted: every queued read stops with the reason, and no queue is sent.
	stop.signal.addEventListener(
		"abort",
		() => {
			for (const queue of queues.values()) {
				clearTimeout(queue.timer);
				for (const w of queue.waiting)
					settle(w, () => {
						w.reject(reasonOf(stop.signal));
					});
			}
			queues.clear();
		},
		{ once: true },
	);
	const onRequest = () => {
		stop.abort(request.signal.reason);
	};
	if (request.signal.aborted) onRequest();
	else request.signal.addEventListener("abort", onRequest, { once: true });

	const send = (name: string) => {
		const queue = queues.get(name);
		if (queue === undefined) return;
		queues.delete(name);
		clearTimeout(queue.timer);
		const now = Date.now();
		const live: Waiting[] = [];
		for (const w of queue.waiting) {
			if (w.settled) continue;
			// Sent: its own deadline is its caller's bound from here.
			clearTimeout(w.expiry);
			if (now >= w.context.deadline)
				settle(w, () => {
					w.reject(pastDeadline());
				});
			else live.push(w);
		}
		const [first] = live;
		if (first === undefined) return;
		const { source } = first;
		// The call runs while any of its reads still waits; each read keeps its own bound.
		const at: ReadContext = {
			...first.context,
			signal: stop.signal,
			deadline: Math.max(...live.map((w) => w.context.deadline)),
		};
		const entries: DispatchEntry[] = live.map((w) => ({
			read: w.read,
			model: w.model,
			attempt: () =>
				w.settled
					? Promise.reject(new Error("The read was already answered."))
					: boundedCall(w.context, () => w.source.answer(w.read, w.context)),
		}));
		const { answerMany } = source;
		const results = dispatch(
			entries,
			{
				combines: source.combines === true,
				one: (read) => boundedCall(at, () => source.answer(read, at)),
				...(answerMany === undefined
					? {}
					: { many: (reads) => boundedCall(at, () => answerMany(reads, at)) }),
			},
			{ signal: stop.signal, fallback: true },
		);
		results.forEach((result, i) => {
			const w = live[i];
			if (w === undefined) return;
			result.then(
				(answer) => {
					settle(w, () => {
						w.resolve(answer);
					});
					return null;
				},
				(error: unknown) => {
					settle(w, () => {
						w.reject(error);
					});
					return null;
				},
			);
		});
	};

	return {
		signal: stop.signal,
		provider: (name, source, model) => ({
			kind: "provider",
			...(source.other === undefined ? {} : { other: source.other }),
			...(source.records === undefined ? {} : { records: source.records }),
			answer: (read, context) => {
				if (stop.signal.aborted) return Promise.reject(reasonOf(stop.signal));
				if (closed) return source.answer(read, context);
				return new Promise<ProviderAnswer>((resolve, reject) => {
					let queue = queues.get(name);
					if (queue === undefined) {
						queue = {
							waiting: [],
							timer: setTimeout(() => {
								send(name);
							}, waitMs),
						};
						queues.set(name, queue);
					}
					const w: Waiting = { read, model, context, source, settled: false, resolve, reject };
					// A read with no deadline to speak of waits for its send; a timer cannot hold that long.
					const left = context.deadline - Date.now();
					if (Number.isFinite(left))
						w.expiry = setTimeout(
							() => {
								expire(name, w);
							},
							Math.max(0, left),
						);
					queue.waiting.push(w);
				});
			},
		}),
		close: () => {
			if (closed) return;
			closed = true;
			for (const name of queues.keys()) send(name);
		},
		cancel: () => {
			if (!closed) stop.abort(new Error("The stream was cancelled."));
		},
	};
}

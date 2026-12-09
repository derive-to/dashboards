import type { Model } from "@derive-to/dashboards-core";
import {
	type DispatchEntry,
	dispatch,
	type ProviderAnswer,
	type ProviderRead,
	type QueryProvider,
	type ReadContext,
} from "@derive-to/dashboards-core/engine";
import { abortReason, atDeadline, boundedCall, pastDeadline } from "./bounded";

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
	/** Stops the timer that settles the read at its own deadline while it waits in the queue. */
	stopExpiry: () => void;
	resolve: (answer: ProviderAnswer) => void;
	reject: (error: unknown) => void;
};

type Queue = { waiting: Waiting[]; timer: ReturnType<typeof setTimeout> };

export type ReadBatch = {
	/** The request's reads stop on this: the request's own signal, or the stream cancelled. */
	readonly signal: AbortSignal;
	/**
	 * A provider whose `answer` queues the read in this batch, under the connection's name. Its
	 * reads stop on `signal`, whatever signal a caller gives.
	 */
	provider(name: string, source: QueryProvider, model: Model): QueryProvider;
	/**
	 * The stream ended: what is queued is sent now, what is in flight finishes (and may still be
	 * asked again alone), and later reads go straight to their provider.
	 */
	close(): void;
	/** The stream was cancelled: nothing more is sent. Does nothing once closed. */
	cancel(): void;
};

/** A queued read's entry for `dispatch`: asked alone through its own provider, under its own bound. */
type Entry = DispatchEntry & { waiting: Waiting };

/** A batch for one request; `waitMs` is `query.batchWaitMs`. */
export function readBatch(request: Request, waitMs: number): ReadBatch {
	const stop = new AbortController();
	const queues = new Map<string, Queue>();
	let closed = false;

	// Aborted: every queued read stops with the reason and its timers cleared. A queue left
	// behind is never asked: every send and attempt is refused once the batch's signal aborts.
	stop.signal.addEventListener("abort", () => {
		for (const queue of queues.values()) {
			clearTimeout(queue.timer);
			for (const w of queue.waiting) {
				w.stopExpiry();
				w.reject(abortReason(stop.signal));
			}
		}
	});
	const onRequest = () => {
		stop.abort(request.signal.reason);
	};
	if (request.signal.aborted) onRequest();
	else request.signal.addEventListener("abort", onRequest);

	const send = (name: string, queue: Queue) => {
		queues.delete(name);
		clearTimeout(queue.timer);
		const now = Date.now();
		const live: Waiting[] = [];
		for (const w of queue.waiting) {
			// Sent: its own deadline is its caller's bound from here.
			w.stopExpiry();
			if (now >= w.context.deadline) w.reject(pastDeadline());
			else live.push(w);
		}
		const [first] = live;
		if (first === undefined) return;
		const { source } = first;
		// The call runs while any of its reads still waits; each read keeps its own bound.
		const at: ReadContext = {
			...first.context,
			deadline: Math.max(...live.map((w) => w.context.deadline)),
		};
		const entries: Entry[] = live.map((w) => ({
			read: w.read,
			model: w.model,
			attempt: () => boundedCall(w.context, () => w.source.answer(w.read, w.context)),
			waiting: w,
		}));
		const { answerMany } = source;
		const sent = dispatch(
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
		for (const { entry, result } of sent) result.then(entry.waiting.resolve, entry.waiting.reject);
	};

	// A queued read past its deadline settles then, and leaves its queue; an empty queue is not sent.
	const expire = (name: string, queue: Queue, w: Waiting) => {
		w.reject(pastDeadline());
		queue.waiting = queue.waiting.filter((x) => x !== w);
		if (queue.waiting.length > 0) return;
		clearTimeout(queue.timer);
		queues.delete(name);
	};

	// A connection's first queued read opens its window.
	const opened = (name: string): Queue => {
		const queue: Queue = {
			waiting: [],
			timer: setTimeout(() => {
				send(name, queue);
			}, waitMs),
		};
		queues.set(name, queue);
		return queue;
	};

	const enqueue = (name: string, asked: Omit<Waiting, "stopExpiry">) => {
		const queue = queues.get(name) ?? opened(name);
		// A read with no deadline to speak of has no timer and waits for its send.
		const w: Waiting = {
			...asked,
			stopExpiry: atDeadline(asked.context.deadline, () => {
				expire(name, queue, w);
			}),
		};
		queue.waiting.push(w);
	};

	return {
		signal: stop.signal,
		provider: (name, source, model) => ({
			kind: "provider",
			...(source.other === undefined ? {} : { other: source.other }),
			...(source.records === undefined ? {} : { records: source.records }),
			answer: (read, asked) => {
				if (stop.signal.aborted) return Promise.reject(abortReason(stop.signal));
				// A read of the batch stops on the batch's signal, whatever signal its caller gave.
				const context: ReadContext = { ...asked, signal: stop.signal };
				if (closed) return source.answer(read, context);
				return new Promise<ProviderAnswer>((resolve, reject) => {
					enqueue(name, { read, model, context, source, resolve, reject });
				});
			},
		}),
		close: () => {
			closed = true;
			for (const [name, queue] of queues) send(name, queue);
		},
		cancel: () => {
			if (!closed) stop.abort(new Error("The stream was cancelled."));
		},
	};
}

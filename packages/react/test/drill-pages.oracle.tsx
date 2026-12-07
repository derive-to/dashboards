/**
 * This oracle checks pagination through useDrill after calls, rejections and replies.
 * It observes the current record list, load state and requests to the host's client.
 *
 * more(); more()                  // → one request for the current cursor
 * more(); retry()                 // → a canceled page has no page error
 * more(); page fails; more()      // → the same cursor can fetch again
 *
 * "Show more fetches the next batch" (docs/react.md). An overlapping call should
 * still advance by one page. A retained callback for a spent cursor cannot
 * advance the list again. The standard client's rule says a stopped request
 * is never a failure to show (client.ts). After refresh, late replies belong to
 * the older list (drill-refresh-pages.test.tsx). A page error leaves "Try again"
 * available for the same cursor (ItemsFoot.tsx).
 *
 * The model knows the supplied pages, their order and the requested actions.
 * It does not simulate the hook's cache or abort controllers. Separate requests
 * let the driver finish previous responses before or after newer ones.
 *
 * This oracle covers one Items drill and a refresh to a first page with a newly
 * sealed cursor. It keeps browser markup and server-side cursor validation open.
 */
import type { DrillAnswer, DrillBody, DrillState } from "@derive-to/dashboards-core";
import { differs, type Observation, oracleProperty, pass } from "@tanstack/oracles";
import { act, cleanup, render } from "@testing-library/react";
import * as fc from "fast-check";
import type { DashboardsClient, DrillController } from "../src/index";
import { DashboardsProvider, useDrill } from "../src/index";
import { fakeClient } from "./fake";

const state: DrillState = {
	origin: { kind: "dashboard", dashboardId: "default:acme", widgetId: "byStatus", picks: {} },
	execution: "exec",
	path: ["status#0"],
	view: { by: "items" },
};

type Request = {
	body: DrillBody;
	signal: AbortSignal | undefined;
	reply: (answer: DrillAnswer) => void;
	fail: (reason: unknown) => void;
};
type Observe = (checkpoint: string, value: unknown) => void;
type Expected = Readonly<Record<string, unknown>>;

function mount(honorsAbort: boolean) {
	const requests: Request[] = [];
	const client: DashboardsClient = {
		...fakeClient([]),
		drill(body, signal) {
			return new Promise((resolve, reject) => {
				requests.push({ body, signal, reply: resolve, fail: reject });
				if (honorsAbort) {
					signal?.addEventListener(
						"abort",
						() => {
							reject(signal.reason as Error);
						},
						{ once: true },
					);
				}
			});
		},
	};
	let current: DrillController | undefined;
	function Probe() {
		current = useDrill({ state, onStateChange: () => {} });
		return null;
	}
	render(
		<DashboardsProvider client={client} locale="en-US">
			<Probe />
		</DashboardsProvider>,
	);
	const read = () => {
		if (current === undefined) throw new Error("The drill did not mount");
		return current;
	};
	return { requests, read };
}

function batch(name: string, count: number) {
	return Array.from({ length: count }, (_, i) => `${name}-${String(i + 1)}`);
}

function page(request: Request, ids: readonly string[], next?: string): DrillAnswer {
	return {
		state: request.body.state,
		path: [],
		view: {
			by: "items",
			source: "task",
			sort: "records",
			columns: [],
			items: ids.map((id) => ({ source: "task", id, values: {} })),
			...(next === undefined ? {} : { next }),
		},
	};
}

type Harness = ReturnType<typeof mount>;

async function reply(request: Request | undefined, ids: string[], next?: string) {
	if (request === undefined) throw new Error("The drill did not request a page");
	await invoke(() => {
		request.reply(page(request, ids, next));
	});
}

async function invoke(action: () => void) {
	await act(() => {
		action();
		return Promise.resolve();
	});
}

// A later reply must run after React has observed the previous reply.
function inOrder<T>(values: readonly T[], action: (value: T) => Promise<void>) {
	return values.reduce(async (previous, value) => {
		await previous;
		await action(value);
	}, Promise.resolve());
}

async function usingDrill(
	honorsAbort: boolean,
	observe: Observe,
	exercise: (drill: Harness) => Promise<void>,
) {
	try {
		const drill = mount(honorsAbort);
		await invoke(() => {});
		await exercise(drill);
	} catch (error) {
		observe("driver error", error instanceof Error ? error.message : String(error));
	} finally {
		cleanup();
	}
}

const rowsOf = (h: Harness) => h.read().items.items.map((item) => item.id);
const cursorOf = (request: Request) => request.body.page?.after ?? null;

function compare(law: string, trace: readonly Observation[], expected: Expected) {
	const actual = new Map(trace.map(({ checkpoint, value }) => [checkpoint, value]));
	for (const [checkpoint, value] of Object.entries(expected)) {
		const difference = differs(checkpoint, law, actual.get(checkpoint), value);
		if (difference !== undefined) return difference;
	}
	return differs("driver error", law, actual.get("driver error") ?? null, null) ?? pass;
}

function corrupt(checkpoint: string, value: unknown) {
	return (trace: readonly Observation[]) =>
		trace.map((entry) => (entry.checkpoint === checkpoint ? { ...entry, value } : entry));
}

const seed = 20261203;
const counts = fc.integer({ min: 1, max: 4 });
const onePage = "one request per cursor";
const overlap = fc.record({
	calls: fc.integer({ min: 1, max: 4 }),
	first: counts,
	more: counts,
	honorsAbort: fc.boolean(),
	replyInReverse: fc.boolean(),
	continueAfterReply: fc.boolean(),
});

oracleProperty({
	id: "drill-overlapping-pages",
	owns: ["src/drill/pages.ts#useMorePages"],
	law: {
		statement:
			"For every reachable cursor, overlapping calls and retained callbacks request and append its page at most once.",
		authority: "docs/react.md, Drill Records: Show more fetches the next batch",
		limits:
			"One Items view, up to four calls in the same turn, and a retained callback after success.",
	},
	histories: {
		arbitrary: overlap,
		fixedSeeds: [seed],
		runs: 28,
		bases: 1,
		states: [
			"overlapping calls",
			"client ignores cancellation",
			"client honors cancellation",
			"spent cursor",
		],
		constructed: [
			{
				name: "a retained callback after a page advances",
				enters: ["spent cursor"],
				build: (history) => ({ ...history, calls: 1, continueAfterReply: true }),
			},
			{
				name: "overlap with late replies",
				enters: ["overlapping calls", "client ignores cancellation"],
				build: (history) => ({ ...history, calls: 2, honorsAbort: false }),
			},
			{
				name: "overlap with an abortable client",
				enters: ["overlapping calls", "client honors cancellation"],
				build: (history) => ({ ...history, calls: 2, honorsAbort: true }),
			},
		],
		fixed: [
			{
				name: "one call",
				history: {
					calls: 1,
					first: 1,
					more: 1,
					honorsAbort: false,
					replyInReverse: false,
					continueAfterReply: false,
				},
			},
		],
	},
	model: (history): Expected => ({
		"requested cursors": ["first"],
		"loading before reply": true,
		"error before reply": false,
		"rows after replies": [...batch("first", history.first), ...batch("next", history.more)],
		"finished loading": false,
		"has more after reply": history.continueAfterReply,
		"spent cursor requests": 0,
		"fulfilled calls": history.calls,
	}),
	async driver(history, observe) {
		await usingDrill(history.honorsAbort, observe, async (h) => {
			await reply(h.requests[0], batch("first", history.first), "first");
			const calls: Promise<boolean>[] = [];
			const more = h.read().items.more;
			await invoke(() => {
				for (let i = 0; i < history.calls; i++)
					calls.push(
						more().then(
							() => true,
							() => false,
						),
					);
			});
			const requests = h.requests.slice(1);
			if (calls.length > 1) observe("reach", "overlapping calls");
			if (requests.length > 0)
				observe(
					"reach",
					history.honorsAbort ? "client honors cancellation" : "client ignores cancellation",
				);
			observe(
				"requested cursors",
				requests.map((request) => cursorOf(request)),
			);
			observe("loading before reply", h.read().items.loadingMore);
			observe("error before reply", h.read().items.moreError !== undefined);
			const order = history.replyInReverse ? requests.toReversed() : requests;
			const replyRows = batch("next", history.more);
			const count = h.requests.length;
			const last = order.at(-1);
			if (history.continueAfterReply && last !== undefined) {
				await inOrder(order.slice(0, -1), (request) => reply(request, replyRows, "next"));
				await act(async () => {
					last.reply(page(last, replyRows, "next"));
					await Promise.all(calls);
					void more();
				});
				await invoke(() => void more());
				observe("reach", "spent cursor");
			} else {
				await inOrder(order, (request) => reply(request, replyRows));
			}
			const spent = h.requests.slice(count);
			observe("spent cursor requests", spent.length);
			await inOrder(spent, (request) => reply(request, replyRows, "next"));
			observe("rows after replies", rowsOf(h));
			observe("finished loading", h.read().items.loadingMore);
			observe("has more after reply", h.read().items.hasMore);
			observe("fulfilled calls", (await Promise.all(calls)).filter(Boolean).length);
		});
	},
	check: (_history, trace, expected) => compare(onePage, trace, expected),
	calibrations: [
		{
			name: "append the same page twice",
			law: onePage,
			history: { fixed: "one call" },
			corrupt: corrupt("rows after replies", ["first-1", "next-1", "next-1"]),
		},
	],
});

const refreshLaw = "refresh isolates canceled pages";
const refreshing = fc.record({
	first: counts,
	old: counts,
	fresh: counts,
	more: counts,
	oldReply: fc.constantFrom(
		"abort" as const,
		"before refresh reply" as const,
		"after latest page" as const,
		"while current page waits" as const,
		"late error" as const,
		"stale callback" as const,
	),
});

type RefreshHistory = ReturnType<typeof refreshing.generate>["value"];

async function startRefresh(h: Harness, history: RefreshHistory, observe: Observe) {
	await reply(h.requests[0], batch("first", history.first), "first");
	const staleCallback = history.oldReply === "stale callback";
	if (staleCallback) {
		await invoke(() => void h.read().items.more());
		await reply(h.requests[1], batch("preloaded", 1), "shared");
	}
	const oldIndex = h.requests.length;
	const oldMore = h.read().items.more;
	await invoke(() => void oldMore());
	const old = h.requests[oldIndex];
	const refreshIndex = h.requests.length;
	await invoke(() => {
		h.read().retry();
	});
	observe("aborted old request", old?.signal?.aborted);
	if (old?.signal?.aborted === true && history.oldReply === "abort")
		observe("reach", "old request signaled");
	if (history.oldReply === "before refresh reply") {
		await reply(old, batch("old", history.old));
		observe("reach", "old reply before refresh");
	}
	observe("error while refresh waits", h.read().items.moreError !== undefined);
	observe("rows while refresh waits", rowsOf(h));
	await reply(
		h.requests[refreshIndex],
		batch("fresh", history.fresh),
		staleCallback ? "shared" : "fresh",
	);
	return { old, oldMore };
}

async function readRefreshedPages(h: Harness, history: RefreshHistory, observe: Observe) {
	const { old, oldMore } = await startRefresh(h, history, observe);
	const freshIndex = h.requests.length;
	await invoke(() => void h.read().items.more());
	const fresh = h.requests[freshIndex];
	observe("fresh request cursor", fresh?.body.page?.after);
	if (history.oldReply === "while current page waits") {
		await reply(old, batch("old", history.old));
		observe("reach", "late reply while current page waits");
	}
	const count = h.requests.length;
	if (history.oldReply === "stale callback") {
		await invoke(() => void oldMore());
		observe("reach", "stale callback during new page");
	}
	const stale = h.requests.slice(count);
	observe("stale callback requests", stale.length);
	observe("current page still loading", h.read().items.loadingMore);
	await reply(fresh, batch("next", history.more));
	await inOrder(stale, (request) => reply(request, batch("old", history.old)));
	if (history.oldReply === "after latest page") {
		await reply(old, batch("old", history.old));
		observe("reach", "old reply after fresh page");
	}
	if (history.oldReply === "late error" && old !== undefined) {
		await invoke(() => {
			old.fail(new Error("late error"));
		});
		observe("reach", "old error after fresh page");
	}
	observe("rows after replies", rowsOf(h));
	observe("error after replies", h.read().items.moreError !== undefined);
}

oracleProperty({
	id: "drill-refresh-cancellation",
	owns: ["src/drill/pages.ts#useMorePages", "src/drill/useDrill.ts#useAsk"],
	law: {
		statement:
			"For every refresh that cancels a page, its cancellation or late reply cannot show an error or change the refreshed rows.",
		authority:
			"packages/react/src/client.ts, stopped; packages/react/test/drill-refresh-pages.test.tsx, late replies",
		limits:
			"One pending page on one drill followed by one refresh and a page using the new cursor.",
	},
	histories: {
		arbitrary: refreshing,
		fixedSeeds: [seed],
		runs: 28,
		bases: 1,
		states: [
			"old request signaled",
			"old reply before refresh",
			"old reply after fresh page",
			"old error after fresh page",
			"late reply while current page waits",
			"stale callback during new page",
		],
		constructed: [
			{
				name: "transport cancels",
				enters: ["old request signaled"],
				build: (h) => ({ ...h, oldReply: "abort" }),
			},
			{
				name: "old reply while refresh waits",
				enters: ["old reply before refresh"],
				build: (h) => ({ ...h, oldReply: "before refresh reply" }),
			},
			{
				name: "old reply after new page",
				enters: ["old reply after fresh page"],
				build: (h) => ({ ...h, oldReply: "after latest page" }),
			},
			{
				name: "old reply while the current page waits",
				enters: ["late reply while current page waits"],
				build: (h) => ({ ...h, oldReply: "while current page waits" }),
			},
			{
				name: "stale callback during new page",
				enters: ["stale callback during new page"],
				build: (h) => ({ ...h, oldReply: "stale callback" }),
			},
			{
				name: "old error after new page",
				enters: ["old error after fresh page"],
				build: (h) => ({ ...h, oldReply: "late error" }),
			},
		],
	},
	model: (history): Expected => ({
		"aborted old request": true,
		"error while refresh waits": false,
		"rows while refresh waits": [
			...batch("first", history.first),
			...batch("preloaded", history.oldReply === "stale callback" ? 1 : 0),
		],
		"fresh request cursor": history.oldReply === "stale callback" ? "shared" : "fresh",
		"current page still loading": true,
		"stale callback requests": 0,
		"rows after replies": [...batch("fresh", history.fresh), ...batch("next", history.more)],
		"error after replies": false,
	}),
	async driver(history, observe) {
		const honorsAbort = history.oldReply === "abort" || history.oldReply === "stale callback";
		await usingDrill(honorsAbort, observe, (h) => readRefreshedPages(h, history, observe));
	},
	check: (_history, trace, expected) => compare(refreshLaw, trace, expected),
	calibrations: [
		{
			name: "show a page failure while refresh waits",
			law: refreshLaw,
			history: { constructed: "old reply after new page" },
			corrupt: corrupt("error while refresh waits", true),
		},
	],
});

const retryLaw = "failed page can be retried";
const retrying = fc.record({
	first: counts,
	more: fc.integer({ min: 0, max: 4 }),
	attempts: fc.integer({ min: 1, max: 3 }),
	hasNext: fc.boolean(),
	preload: fc.boolean(),
	textFailure: fc.boolean(),
});

oracleProperty({
	id: "drill-page-retry",
	owns: ["src/drill/pages.ts#useMorePages"],
	law: {
		statement:
			"For every genuine page error, more() settles, retains the loaded rows, and lets the caller retry the same cursor.",
		authority: "packages/react/src/drill/ItemsFoot.tsx, Show more and Try again",
		limits: "Transport failure followed by one success, with a terminal or continuing response.",
	},
	histories: {
		arbitrary: retrying,
		fixedSeeds: [seed],
		runs: 28,
		bases: 1,
		states: ["real page failure", "retry succeeded"],
		constructed: [
			{
				name: "page fails twice then succeeds",
				enters: ["real page failure", "retry succeeded"],
				build: (h) => ({ ...h, attempts: 2 }),
			},
		],
	},
	model: (history): Expected => {
		const prefix = [...batch("first", history.first), ...batch("loaded", history.preload ? 1 : 0)];
		const cursor = history.preload ? "loaded" : "first";
		return {
			"failed requests": Array.from({ length: history.attempts }, () => ({
				cursor,
				rows: prefix,
				busy: false,
				error: "service unavailable",
			})),
			"retried cursor": cursor,
			"rows after retry": [...prefix, ...batch("next", history.more)],
			"error after retry": false,
			"has more after retry": history.hasNext,
			"requests after terminal page": 0,
		};
	},
	async driver(history, observe) {
		await usingDrill(true, observe, async (h) => {
			await reply(h.requests[0], batch("first", history.first), "first");
			if (history.preload) {
				await invoke(() => void h.read().items.more());
				await reply(h.requests[1], batch("loaded", 1), "loaded");
			}
			const failed: {
				cursor: string | null;
				rows: string[];
				busy: boolean;
				error: string | undefined;
			}[] = [];
			await inOrder(
				Array.from({ length: history.attempts }, (_, index) => index),
				async () => {
					const index = h.requests.length;
					await invoke(() => void h.read().items.more());
					const req = h.requests[index];
					if (req === undefined) throw new Error("No retry request");
					const failure = history.textFailure
						? "service unavailable"
						: new Error("service unavailable");
					await invoke(() => {
						req.fail(failure);
					});
					const { loadingMore, moreError } = h.read().items;
					failed.push({
						cursor: cursorOf(req),
						rows: rowsOf(h),
						busy: loadingMore,
						error: moreError?.message,
					});
				},
			);
			observe("reach", "real page failure");
			observe("failed requests", failed);
			const index = h.requests.length;
			await invoke(() => void h.read().items.more());
			const req = h.requests[index];
			observe("retried cursor", req?.body.page?.after);
			await reply(req, batch("next", history.more), history.hasNext ? "next" : undefined);
			observe("reach", "retry succeeded");
			observe("rows after retry", rowsOf(h));
			observe("error after retry", h.read().items.moreError !== undefined);
			observe("has more after retry", h.read().items.hasMore);
			const size = h.requests.length;
			if (!history.hasNext) await invoke(() => void h.read().items.more());
			observe("requests after terminal page", h.requests.length - size);
		});
	},
	check: (_history, trace, expected) => compare(retryLaw, trace, expected),
	calibrations: [
		{
			name: "retry starts from another cursor",
			law: retryLaw,
			history: { constructed: "page fails twice then succeeds" },
			corrupt: corrupt("retried cursor", "other"),
		},
	],
});

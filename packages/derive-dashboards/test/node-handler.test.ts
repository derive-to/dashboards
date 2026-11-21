/**
 * The Node adapter on a real `node:http` server and real `fetch`: what a host on Express or plain
 * Node mounts. Each case stands up its own server on a free port and closes it after.
 */
import { createServer, type IncomingMessage, request, type ServerResponse } from "node:http";
import { type AddressInfo, connect } from "node:net";
import { finished } from "node:stream/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { CONTRACT_VERSION, type Doc } from "@derive-to/dashboards-core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { deriveDashboards, postgresConnection } from "../src/index";
import {
	type FetchHandler,
	type NodeHandler,
	type NodeHandlerOptions,
	type NodeRequest,
	nodeHandler,
	nodeRequest,
} from "../src/node/index";
import { dash, db, doc, fixtureOptions } from "./fixture";

/** What the server does with each request: the adapter, or the adapter behind host code. */
type Serve = (req: IncomingMessage, res: ServerResponse) => Promise<void>;

const servers: ReturnType<typeof createServer>[] = [];
afterEach(async () => {
	const closing = servers.splice(0).map(
		(s) =>
			new Promise((done) => {
				s.closeAllConnections();
				s.close(done);
			}),
	);
	await Promise.all(closing);
});

/** A server on a free port that answers with `serve`; resolves to its base URL. */
async function listen(serve: Serve, requireHostHeader = true): Promise<string> {
	const server = createServer({ requireHostHeader }, (req, res) => void serve(req, res));
	servers.push(server);
	await new Promise<void>((done) => {
		server.listen(0, "127.0.0.1", done);
	});
	const { port } = server.address() as AddressInfo;
	return `http://127.0.0.1:${String(port)}`;
}

/** Sends bytes to a port as they are and gives back everything it answers, for a request fetch would not write. */
function raw(port: number, bytes: string): Promise<string> {
	return new Promise((done, failed) => {
		const socket = connect(port, "127.0.0.1", () => {
			socket.write(bytes);
		});
		const parts: Buffer[] = [];
		socket.on("data", (part: Buffer) => {
			parts.push(part);
		});
		socket.on("end", () => {
			done(Buffer.concat(parts).toString("utf8"));
		});
		socket.on("error", failed);
	});
}

const mount = (dashboards: FetchHandler, options?: NodeHandlerOptions) =>
	listen(nodeHandler(dashboards, options));

/** A stub server whose handler answers with `make`. */
const answering = (make: (request: Request) => Response): FetchHandler => ({
	handler: (incoming) => Promise.resolve(make(incoming)),
});

/** Resolves when `open` is called: a tile or a stream that waits for the test. */
function gate() {
	let open = () => {};
	const opened = new Promise<void>((done) => {
		open = done;
	});
	return { open, opened };
}

const encode = (text: string) => new TextEncoder().encode(text);

/** A response body's reader; fails the test if there is no body. */
function readerOf(response: Response): ReadableStreamDefaultReader<Uint8Array> {
	if (response.body === null) throw new Error("The response has no body.");
	return response.body.getReader();
}

/** The next chunk of a response body, as text; fails the test if the stream has ended. */
async function chunk(reader: ReadableStreamDefaultReader<Uint8Array>): Promise<string> {
	const next = await reader.read();
	if (next.done) throw new Error("The stream ended early.");
	return new TextDecoder().decode(next.value);
}

/** The rest of a stream, as text. */
async function restOf(reader: ReadableStreamDefaultReader<Uint8Array>, seen = ""): Promise<string> {
	const next = await reader.read();
	return next.done ? seen : restOf(reader, seen + new TextDecoder().decode(next.value));
}

/** The tasks dashboard with a second tile, `total`, that runs a query with no grouping. */
const twoTiles: Doc = {
	...doc,
	tabs: [
		{
			id: "main",
			title: "Overview",
			layout: [
				{ widget: "byStatus", x: 0, y: 0, w: 6, h: 4 },
				{ widget: "total", x: 6, y: 0, w: 6, h: 4 },
			],
		},
	],
	widgets: {
		...doc.widgets,
		total: {
			kind: "number",
			title: "Tasks",
			queries: {
				main: { kind: "aggregate", source: "task", measures: [{ id: "n", measure: "task.count" }] },
			},
		},
	},
};

/** The fixture's database, where a grouped query (byStatus's) waits until `slow` opens. */
const slowGrouped = (slow: Promise<void>) =>
	postgresConnection({
		run: async (text, params) => {
			if (/group by/iu.test(text)) await slow;
			return (await db.query<unknown[]>(text, [...params], { rowMode: "array" })).rows;
		},
	});

/**
 * What express.json() under app.use("/api/dashboards", ...) leaves before the handler runs: the
 * stream read to its end, the parsed value on req.body, and req.url without the mount path.
 */
const parsedFirst =
	(handler: NodeHandler): Serve =>
	async (req, res) => {
		const parts: Buffer[] = [];
		for await (const part of req) parts.push(Buffer.from(part as Uint8Array));
		const body: unknown = JSON.parse(Buffer.concat(parts).toString("utf8"));
		const express = Object.assign(req, { body, originalUrl: req.url ?? "/" });
		express.url = express.originalUrl.replace("/api/dashboards", "");
		await handler(express, res);
	};

/** Who the app's middleware said signed in, read off the Node request behind a fetch `Request`. */
function userOf(incoming: Request): string | undefined {
	const node: (NodeRequest & { user?: string }) | undefined = nodeRequest(incoming);
	return node?.user;
}

/** The handler behind an Express-style `next` that records the error and answers 502. */
const withNext =
	(handler: NodeHandler, seen: unknown[]): Serve =>
	(req, res) =>
		handler(req, res, (error) => {
			seen.push(error);
			res.statusCode = 502;
			res.end("from next");
		});

/** A body of 1 MiB pieces, 256 of them, counting how many have been pulled. */
function counted() {
	const piece = new Uint8Array(1024 * 1024);
	let pulled = 0;
	const stream = new ReadableStream<Uint8Array>({
		pull(controller) {
			pulled += 1;
			if (pulled > 256) controller.close();
			else controller.enqueue(piece);
		},
	});
	return { stream, pulled: () => pulled };
}

/** A body that sends one line and then waits forever, opening `cancelled` when cancelled. */
function oneLineThenWait(cancelled: () => void): ReadableStream<Uint8Array> {
	return new ReadableStream<Uint8Array>({
		start(controller) {
			controller.enqueue(encode('{"i":0}\n'));
		},
		pull: () => new Promise<void>(() => {}),
		cancel: cancelled,
	});
}

/** A body that fails before it sends anything. */
function failsAtOnce(): ReadableStream<Uint8Array> {
	return new ReadableStream<Uint8Array>({
		pull() {
			throw new Error("no tile could be read");
		},
	});
}

/** A body that sends one line and then fails. */
function oneLineThenFail(): ReadableStream<Uint8Array> {
	return new ReadableStream<Uint8Array>({
		start(controller) {
			controller.enqueue(encode('{"i":0}\n'));
		},
		pull() {
			throw new Error("the second tile broke");
		},
	});
}

/** An answer that sets two cookies and two `vary` values, and echoes the request's `x-tag`. */
function repeated(incoming: Request): Response {
	const headers = new Headers({ "x-tag": String(incoming.headers.get("x-tag")) });
	headers.append("set-cookie", "a=1; Path=/");
	headers.append("set-cookie", "b=2; Path=/");
	headers.append("vary", "origin");
	headers.append("vary", "x-viewer");
	return new Response("ok", { headers });
}

/** Sends raw header pairs as written (Node adds no Host of its own); resolves to the answer's body. */
async function send(url: string, headers: string[]): Promise<IncomingMessage & { text: string }> {
	const answer = await new Promise<IncomingMessage>((done, fail) => {
		const sent = request(url, { headers, setHost: false }, done);
		sent.on("error", fail);
		sent.end();
	});
	const parts: string[] = [];
	for await (const part of answer) parts.push(String(part));
	return Object.assign(answer, { text: parts.join("") });
}

describe("nodeHandler on node:http", () => {
	it("answers a JSON endpoint with its dd-contract header", async () => {
		const base = await mount(dash);
		const response = await fetch(`${base}/api/dashboards/dashboards/list`, {
			headers: { "x-viewer": "admin" },
		});
		expect(response.status).toBe(200);
		expect(response.headers.get("dd-contract")).toBe(CONTRACT_VERSION);
		expect(response.headers.get("access-control-expose-headers")).toBe("dd-contract");
		expect(await response.json()).toMatchObject({
			dashboards: [{ id: "default:tasks", title: "Tasks" }],
		});
	});

	it("passes a POST body that arrives as a stream", async () => {
		const base = await mount(dash);
		const response = await fetch(`${base}/api/dashboards/dashboards/tile`, {
			method: "POST",
			headers: { "x-viewer": "admin", "content-type": "application/json" },
			body: JSON.stringify({ dashboardId: "default:tasks", widgetId: "byStatus" }),
		});
		expect(response.status).toBe(200);
		expect(await response.json()).toMatchObject({
			rows: [
				["done", { t: "int", v: "2" }],
				["open", { t: "int", v: "1" }],
			],
		});
	});

	it("uses a body a parser already read onto req.body, and Express's originalUrl", async () => {
		const base = await listen(parsedFirst(nodeHandler(dash)));
		const response = await fetch(`${base}/api/dashboards/dashboards/tile`, {
			method: "POST",
			headers: { "x-viewer": "member", "content-type": "application/json" },
			body: JSON.stringify({ dashboardId: "default:tasks", widgetId: "byStatus" }),
		});
		expect(response.status).toBe(200);
		expect(await response.json()).toMatchObject({
			rows: [
				["done", { t: "int", v: "1" }],
				["open", { t: "int", v: "1" }],
			],
		});
	});

	it("takes the handler itself as well as the server, and refuses anything else as it is made", async () => {
		// Every other mount is handed `dashboards.handler`, so it is the easy slip here. It was
		// taken, and every request then failed with a bare 500.
		const base = await listen(nodeHandler(dash.handler));
		const response = await fetch(`${base}/api/dashboards/meta`, {
			headers: { "x-viewer": "admin" },
		});
		expect(response.status).toBe(200);
		// SAFETY: what a JavaScript host, or an `as never`, can pass.
		const wrong = (value: unknown) => () => nodeHandler(value as FetchHandler);
		for (const value of [undefined, null, {}, { fetch: dash.handler }, "dashboards"])
			expect(wrong(value)).toThrow(
				"nodeHandler takes what deriveDashboards returned, or its handler: nodeHandler(dashboards).",
			);
	});

	it("reads a request target sent in absolute form by its path, the origin still the Host's", async () => {
		// `GET http://host/path HTTP/1.1` is a target a server must accept (RFC 9112 3.2.2). Put
		// after the origin as it was, it made a URL no route matched.
		const base = await mount(dash);
		const { port } = new URL(base);
		const target = `http://elsewhere.example/api/dashboards/meta`;
		const answer = await raw(
			Number(port),
			`GET ${target} HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nx-viewer: admin\r\nConnection: close\r\n\r\n`,
		);
		expect(answer.split("\r\n")[0]).toBe("HTTP/1.1 200 OK");
		expect(answer).toContain(`dd-contract: ${CONTRACT_VERSION}`);
	});

	it("refuses a form a parser read as it refuses the form itself: only a body sent as JSON is written out as JSON", async () => {
		// Behind `express.urlencoded()` a form post leaves an object on req.body. Written out as
		// JSON it became a request the handler accepted, which the same post on node:http is not.
		const form = "dashboardId=default%3Atasks&widgetId=byStatus";
		const formFirst: Serve = async (req, res) => {
			await finished(req.resume());
			const body = Object.fromEntries(new URLSearchParams(form));
			await nodeHandler(dash)(Object.assign(req, { body }), res);
		};
		const post = (base: string) =>
			fetch(`${base}/api/dashboards/dashboards/tile`, {
				method: "POST",
				headers: { "x-viewer": "member", "content-type": "application/x-www-form-urlencoded" },
				body: form,
			});
		const parsed = await post(await listen(formFirst));
		const plain = await post(await mount(dash));
		expect([parsed.status, plain.status]).toEqual([400, 400]);
		expect(await parsed.json()).toMatchObject({ error: { code: "BODY_INVALID" } });
	});

	it("streams the tiles endpoint a line at a time: the fast tile arrives before the slow one is computed", async () => {
		const slow = gate();
		const { options } = fixtureOptions();
		const base = await mount(
			deriveDashboards({
				...options,
				dashboards: [{ key: "tasks", document: twoTiles }],
				connections: { main: slowGrouped(slow.opened) },
			}),
		);
		const response = await fetch(`${base}/api/dashboards/dashboards/tiles`, {
			method: "POST",
			headers: { "x-viewer": "admin" },
			body: JSON.stringify({
				dashboardId: "default:tasks",
				tiles: [{ widgetId: "byStatus" }, { widgetId: "total" }],
			}),
		});
		expect(response.headers.get("content-type")).toBe("application/x-ndjson; charset=utf-8");
		expect(response.headers.get("dd-contract")).toBe(CONTRACT_VERSION);
		const reader = readerOf(response);
		expect(JSON.parse(await chunk(reader))).toMatchObject({ i: 1, ok: true });
		slow.open();
		const rest = (await restOf(reader)).trim().split("\n");
		expect(rest.map((line): unknown => JSON.parse(line))).toEqual([
			expect.objectContaining({ i: 0, ok: true }),
			{ done: true },
		]);
	});

	it("waits for the socket to drain instead of reading the whole answer into memory", async () => {
		const big = counted();
		const base = await mount(answering(() => new Response(big.stream)));
		const reader = readerOf(await fetch(`${base}/x`));
		await reader.read();
		// The client reads nothing more: a server that ignored write() returning false would pull
		// all 256 MiB into memory in this time.
		await sleep(300);
		expect(big.pulled()).toBeLessThan(128);
		await reader.cancel();
	});

	it("aborts the request's signal and cancels the stream when the client goes away", async () => {
		const aborted = gate();
		const cancelled = gate();
		const signals: AbortSignal[] = [];
		const base = await mount(
			answering((incoming) => {
				signals.push(incoming.signal);
				incoming.signal.addEventListener("abort", aborted.open);
				return new Response(oneLineThenWait(cancelled.open));
			}),
		);
		const client = new AbortController();
		const reader = readerOf(await fetch(`${base}/x`, { signal: client.signal }));
		expect(await chunk(reader)).toBe('{"i":0}\n');
		expect(signals.map((s) => s.aborted)).toEqual([false]);
		client.abort();
		await aborted.opened;
		await cancelled.opened;
		expect(signals.map((s) => s.aborted)).toEqual([true]);
	});

	it("hands an error thrown before any byte to next, and to onError without next", async () => {
		const broken: FetchHandler = { handler: () => Promise.reject(new Error("the handler broke")) };
		const seen: unknown[] = [];
		const base = await listen(withNext(nodeHandler(broken), seen));
		const response = await fetch(`${base}/x`);
		expect(response.status).toBe(502);
		expect(await response.text()).toBe("from next");
		expect(seen).toEqual([new Error("the handler broke")]);

		const onError = vi.fn<(error: unknown) => void>();
		const plain = await fetch(`${await mount(broken, { onError })}/x`);
		expect(plain.status).toBe(500);
		expect(onError).toHaveBeenCalledWith(new Error("the handler broke"));
	});

	it("keeps repeated headers, in and out", async () => {
		const base = await mount(answering(repeated));
		const host = new URL(base).host;
		const answer = await send(`${base}/x`, ["host", host, "x-tag", "one", "x-tag", "two"]);
		expect(answer.headers["x-tag"]).toBe("one, two");
		expect(answer.headers["set-cookie"]).toEqual(["a=1; Path=/", "b=2; Path=/"]);
		expect(answer.headers.vary).toBe("origin, x-viewer");
	});

	it("ignores x-forwarded-proto and x-forwarded-host unless told to trust them", async () => {
		const url = answering((incoming) => new Response(incoming.url));
		const forwarded = { "x-forwarded-proto": "https", "x-forwarded-host": "app.example, proxy" };
		const plain = await mount(url);
		const ignored = await fetch(`${plain}/api/dashboards/meta?a=1`, { headers: forwarded });
		expect(await ignored.text()).toBe(`${plain}/api/dashboards/meta?a=1`);

		const trusting = await mount(url, { trustProxy: true });
		const used = await fetch(`${trusting}/api/dashboards/meta?a=1`, { headers: forwarded });
		expect(await used.text()).toBe("https://app.example/api/dashboards/meta?a=1");
	});

	it("keeps the host when the path starts with two slashes", async () => {
		const base = await mount(answering((incoming) => new Response(new URL(incoming.url).host)));
		const host = new URL(base).host;
		// A page on other.example can send this path; resolved as a URL it would make other.example
		// the request's origin and pass the handler's same-origin check.
		const answer = await send(`${base}//other.example/api/dashboards/meta`, ["host", host]);
		expect(answer.text).toBe(host);
	});

	it("refuses a request with no host rather than guess one", async () => {
		const onError = vi.fn<(error: unknown) => void>();
		const handler = nodeHandler(
			answering(() => new Response("never")),
			{ onError },
		);
		// Node's server itself refuses HTTP/1.1 without Host; one that allows it reaches the adapter.
		const answer = await send(`${await listen(handler, false)}/x`, []);
		expect(answer.statusCode).toBe(500);
		expect(onError).toHaveBeenCalledWith(
			new Error("The request has no Host header, so its URL cannot be known."),
		);
	});

	it("answers an error with none of the handler's headers when the answer fails before its first byte", async () => {
		// The head was set and no byte sent: the 500 that goes out is not the handler's answer, and
		// must not carry its `dd-contract`, which a client reads as "the handler said this".
		const headers = { "dd-contract": "abc", "cache-control": "private, max-age=60" };
		const failing = answering(() => new Response(failsAtOnce(), { headers }));
		const plain = await fetch(`${await mount(failing, { onError: () => {} })}/x`);
		expect(plain.status).toBe(500);
		expect(plain.headers.get("dd-contract")).toBeNull();
		expect(plain.headers.get("cache-control")).toBeNull();
		// The same through Express's `next`: its error page is the app's, not the handler's.
		const seen: unknown[] = [];
		const base = await listen(withNext(nodeHandler(failing), seen));
		const handed = await fetch(`${base}/x`);
		expect(handed.status).toBe(502);
		expect(handed.headers.get("dd-contract")).toBeNull();
		expect(seen).toEqual([new Error("no tile could be read")]);
	});

	it("lets the handler read what the app's middleware put on the Node request: who signed in", async () => {
		// An Express app signs its users in with middleware that sets `req.user`. The handler is
		// given a fetch `Request`, which has no such field: `nodeRequest` finds the Node request
		// it was built from, so `viewer` need not check the session a second time.
		const whoAsked: FetchHandler = {
			handler: (incoming) => Promise.resolve(new Response(String(userOf(incoming)))),
		};
		const signedIn: Serve = (req, res) =>
			nodeHandler(whoAsked)(Object.assign(req, { user: "ada" }), res);
		const response = await fetch(`${await listen(signedIn)}/x`);
		expect(await response.text()).toBe("ada");
		// A request the Node handler did not build has none.
		expect(nodeRequest(new Request("http://app.test/x"))).toBeUndefined();
	});

	it("leaves the app's own headers on an error it hands on, and takes back only what the handler's answer set", async () => {
		// The app's middleware set its request id and its CORS header before the mount; an error
		// page without them is a CORS failure in the browser, which reads as "Can't reach the server".
		const headers = { "dd-contract": "abc", "cache-control": "private, max-age=60" };
		const failing = answering(() => new Response(failsAtOnce(), { headers }));
		const behindApp: Serve = (req, res) => {
			res.setHeader("x-request-id", "r-1");
			res.setHeader("access-control-allow-origin", "https://app.example");
			res.setHeader("cache-control", "no-store");
			return nodeHandler(failing, { onError: () => {} })(req, res);
		};
		const answer = await fetch(`${await listen(behindApp)}/x`);
		expect(answer.status).toBe(500);
		expect(answer.headers.get("x-request-id")).toBe("r-1");
		expect(answer.headers.get("access-control-allow-origin")).toBe("https://app.example");
		// What the handler's answer wrote over is the app's again.
		expect(answer.headers.get("cache-control")).toBe("no-store");
		expect(answer.headers.get("dd-contract")).toBeNull();
	});

	it("cuts the connection and reports when the answer fails partway", async () => {
		const onError = vi.fn<(error: unknown) => void>();
		const base = await mount(
			answering(() => new Response(oneLineThenFail())),
			{ onError },
		);
		// The socket closes as soon as the stream fails: the client sees an error, never an answer
		// that looks whole.
		await expect(fetch(`${base}/x`).then((r) => r.text())).rejects.toThrow(
			/fetch failed|terminated/u,
		);
		expect(onError).toHaveBeenCalledWith(new Error("the second tile broke"));
	});
});

// The handler for Express and plain `node:http`, whose requests are `IncomingMessage` and
// `ServerResponse` rather than fetch's `Request` and `Response`. It is a subpath of its own so
// the main entry stays free of Node's types for edge runtimes.
//
// Why this bridge is written here and not taken from `@hono/node-server` or
// `@whatwg-node/server`, which do the same job: both read the request's body from the socket,
// and an Express app has usually read it already (`express.json()` runs before the mount), so
// the handler would be handed an empty body. Reusing `req.body` is the one thing this
// bridge must do that they do not, and it is most of `request.ts`; the rest (the URL from
// `originalUrl`, forwarded headers only when told to trust them, each `set-cookie` kept apart,
// waiting on a full socket, aborting when the client goes) is small, has a test each over real
// `node:http`, and adds no dependency to a package every host installs.
import type { IncomingMessage, ServerResponse } from "node:http";
import { type NodeRequest, toRequest } from "./request";
import { writeResponse } from "./response";

export { type NodeRequest, nodeRequest } from "./request";

/** Anything with a fetch handler: what `deriveDashboards` returns. */
export type FetchHandler = { handler: (request: Request) => Promise<Response> };

export type NodeHandlerOptions = {
	/**
	 * Build the request's URL from `x-forwarded-proto` and `x-forwarded-host`. Set it only behind a
	 * proxy you run that sets both: any client can send them, and the handler compares the URL's
	 * origin with the browser's to refuse requests from other sites. Default `false`.
	 */
	trustProxy?: boolean;
	/**
	 * Where an error goes when there is no `next` to hand it to, or when part of the answer has
	 * already been sent. Default `console.error`.
	 */
	onError?: (error: unknown) => void;
};

/** Express's `next`: hands an error to the app's error handlers. */
export type NodeNext = (error?: unknown) => void;

/** The Node handler: Express middleware, or a `node:http` request listener. */
export type NodeHandler = (
	req: IncomingMessage,
	res: ServerResponse,
	next?: NodeNext,
) => Promise<void>;

/** The headers a response holds, by name, as they were before the handler's answer was written. */
type Held = ReturnType<ServerResponse["getHeaders"]>;

/**
 * Takes back what the handler's answer wrote on a response nothing of which has been sent: a
 * header it added goes, and one it wrote over is the app's own again. The app's own headers
 * (its request id, its CORS header) stay, so its error page still reaches the page that asked.
 */
function takeBack(res: ServerResponse, before: Held): void {
	for (const name of res.getHeaderNames()) {
		const was = before[name];
		if (was === undefined) res.removeHeader(name);
		else res.setHeader(name, was);
	}
	res.statusMessage = "";
}

/**
 * An error the answer could not get past. Before any byte is sent it goes to `next`, or without
 * one is answered 500; once the answer has started, the connection is closed so the client sees
 * it cut short, never a whole-looking answer. What goes out before any byte is not the handler's
 * answer, so it carries none of the headers that answer had set (its `dd-contract`, its
 * caching): a client reads those as the handler speaking.
 */
function failed(
	error: unknown,
	res: ServerResponse,
	at: { next: NodeNext | undefined; report: NodeNext; before: Held },
) {
	if (res.headersSent) {
		at.report(error);
		res.destroy();
		return;
	}
	takeBack(res, at.before);
	if (at.next !== undefined) {
		at.next(error);
		return;
	}
	at.report(error);
	res.statusCode = 500;
	res.setHeader("content-type", "text/plain; charset=utf-8");
	res.end("Internal Server Error");
}

/**
 * The fetch handler to mount: what `deriveDashboards` returned, or its `handler` (what every
 * other mount is handed, so the easy slip). Anything else is refused here, as the mount is
 * made: taken, it failed every request with a bare 500 and a TypeError in the log.
 */
function handlerOf(dashboards: unknown): FetchHandler["handler"] {
	if (isHandler(dashboards)) return dashboards;
	const own: unknown =
		typeof dashboards === "object" && dashboards !== null && "handler" in dashboards
			? dashboards.handler
			: undefined;
	// Called as the server's own method, as it was written to be.
	if (isHandler(own)) return (request) => own.call(dashboards, request);
	throw new TypeError(
		"nodeHandler takes what deriveDashboards returned, or its handler: nodeHandler(dashboards).",
	);
}

/** Whether a value can be called as a fetch handler: any function, since no more of one can be told. */
const isHandler = (value: unknown): value is FetchHandler["handler"] => typeof value === "function";

/**
 * Mounts the dashboards' fetch handler on Express or `node:http`: it builds a `Request` from the
 * Node request (its full URL, every header, the body whether still a stream or already parsed
 * onto `req.body`) and streams the `Response` back, a chunk at a time and waiting when the socket
 * is full. When the client goes away the request's signal aborts, which stops the queries it
 * started.
 *
 * ```ts
 * app.use("/api/dashboards", nodeHandler(dashboards));
 * ```
 */
export function nodeHandler(
	dashboards: FetchHandler | FetchHandler["handler"],
	options: NodeHandlerOptions = {},
): NodeHandler {
	const handler = handlerOf(dashboards);
	const trustProxy = options.trustProxy === true;
	// The default when the host gives no logger: an error must be seen somewhere.
	// oxlint-disable-next-line no-console
	const report = options.onError ?? console.error;
	return async (req: NodeRequest, res, next) => {
		const controller = new AbortController();
		res.once("close", () => {
			if (!res.writableFinished) controller.abort();
		});
		// What the app's middleware had set before the mount, to give back if the answer fails.
		const before = { ...res.getHeaders() };
		try {
			const request = toRequest(req, { trustProxy, signal: controller.signal });
			await writeResponse(await handler(request), res, report);
		} catch (error) {
			failed(error, res, { next, report, before });
		}
	};
}

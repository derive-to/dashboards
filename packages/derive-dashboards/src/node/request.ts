import type { IncomingMessage } from "node:http";

/** A Node request, with what Express adds to one when it is Express's. */
export type NodeRequest = IncomingMessage & { originalUrl?: string; body?: unknown };

/** The Node request each fetch `Request` was built from, for as long as the `Request` lives. */
const BUILT_FROM = new WeakMap<Request, NodeRequest>();

/**
 * The Node request a fetch `Request` was built from; none for a `Request` this handler did not
 * build. An app that signs its users in with middleware (`req.user`, `req.session`) reads them
 * here in its `viewer(request)`, instead of checking the session a second time from the cookie.
 */
export const nodeRequest = (request: Request): NodeRequest | undefined => BUILT_FROM.get(request);

/** Methods whose requests carry no body. */
const BODILESS = new Set(["GET", "HEAD"]);

/**
 * The first value of a forwarded header: a proxy chain lists one value per hop, nearest the
 * client first.
 */
function firstForwarded(value: string | string[] | undefined): string | undefined {
	const first = (Array.isArray(value) ? value[0] : value)?.split(",")[0]?.trim();
	return first === "" ? undefined : first;
}

/**
 * The scheme and host the client asked for. The socket says whether the connection is
 * encrypted and the Host header names the host; `x-forwarded-proto` and `x-forwarded-host` are
 * read only when the host says a proxy it runs sets them, since any client can send them and the
 * handler compares the URL's origin with the browser's to refuse other sites.
 */
function originOf(req: IncomingMessage, trustProxy: boolean): string {
	const encrypted = "encrypted" in req.socket && req.socket.encrypted === true;
	const proto = trustProxy ? firstForwarded(req.headers["x-forwarded-proto"]) : undefined;
	const scheme = proto === "http" || proto === "https" ? proto : encrypted ? "https" : "http";
	const forwardedHost = trustProxy ? firstForwarded(req.headers["x-forwarded-host"]) : undefined;
	const host = forwardedHost ?? req.headers.host ?? firstForwarded(req.headers[":authority"]);
	if (host === undefined)
		throw new Error("The request has no Host header, so its URL cannot be known.");
	return `${scheme}://${host}`;
}

/**
 * Every header as the client sent it, a repeated one appended once per time it was sent. HTTP/2's
 * pseudo-headers (`:path`, `:authority`) are not headers a `Request` can hold.
 */
function headersOf(raw: readonly string[]): Headers {
	const headers = new Headers();
	for (let at = 0; at + 1 < raw.length; at += 2) {
		const name = raw[at];
		const value = raw[at + 1];
		if (name !== undefined && value !== undefined && !name.startsWith(":"))
			headers.append(name, value);
	}
	return headers;
}

/** One chunk of a Node stream as bytes: a Buffer is already bytes, a string is UTF-8 text. */
function bytesOf(chunk: unknown): Uint8Array {
	if (chunk instanceof Uint8Array) return chunk;
	if (typeof chunk === "string") return new TextEncoder().encode(chunk);
	throw new TypeError("The request stream gave a chunk that is neither bytes nor text.");
}

/** The request body as a web stream, read from the socket only as the handler reads it. */
function streamOf(req: IncomingMessage): ReadableStream<Uint8Array> {
	const chunks: AsyncIterator<unknown> = req[Symbol.asyncIterator]();
	return new ReadableStream<Uint8Array>({
		async pull(controller) {
			const next = await chunks.next();
			if (next.done === true) controller.close();
			else controller.enqueue(bytesOf(next.value));
		},
		async cancel() {
			await chunks.return?.();
		},
	});
}

/** Whether a request said its body is JSON (`application/json`, or a `+json` type). */
const saidJson = (headers: Headers) =>
	/^application\/(?:[\w.-]+\+)?json\b/iu.test(headers.get("content-type") ?? "");

/**
 * The body to hand on. Unread, it is the stream itself. Read by a body parser (Express's
 * `express.json()` reads the stream to its end and leaves the value on `req.body`), it is that
 * value: bytes and text as they are, and a parsed value written out as JSON again when the
 * request said it sent JSON. A form a parser read (`express.urlencoded()`) is no JSON body:
 * the handler is handed an empty one, and refuses it as it refuses the form itself where
 * nothing parsed it. The parsed body is a new body, so the old length no longer describes it.
 */
function bodyOf(req: NodeRequest, headers: Headers): RequestInit["body"] {
	if (BODILESS.has(req.method ?? "GET")) return undefined;
	if (!req.readableEnded) return streamOf(req);
	if (req.body === undefined) return undefined;
	headers.delete("content-length");
	if (typeof req.body === "string" || req.body instanceof Uint8Array) return req.body;
	return saidJson(headers) ? JSON.stringify(req.body) : "";
}

/**
 * A request's target as a path and query. It is sent so (`/path?query`) by every browser; a
 * client or a forward proxy may send it in absolute form (`GET http://host/path`), which a
 * server must accept (RFC 9112 3.2.2), and of which only the path and query are kept: the
 * origin is the Host header's, never one the request line names.
 */
function targetOf(req: NodeRequest): string {
	const target = req.originalUrl ?? req.url ?? "/";
	if (target.startsWith("/") || !URL.canParse(target)) return target;
	const { pathname, search } = new URL(target);
	return `${pathname}${search}`;
}

/**
 * The fetch `Request` for a Node request: its method, its full URL, every header, its body and
 * a signal that aborts when the client goes away. The URL is the origin followed by the path as
 * sent, never the path resolved against the origin, so a path starting `//other.host` cannot
 * name another host.
 */
export function toRequest(
	req: NodeRequest,
	how: { trustProxy: boolean; signal: AbortSignal },
): Request {
	const headers = headersOf(req.rawHeaders);
	const body = bodyOf(req, headers);
	const url = `${originOf(req, how.trustProxy)}${targetOf(req)}`;
	const request = new Request(url, {
		method: req.method ?? "GET",
		headers,
		signal: how.signal,
		// A streamed body needs `duplex`; it is sent once, as the handler reads it.
		...(body === undefined ? {} : { body, duplex: "half" as const }),
	});
	BUILT_FROM.set(request, req);
	return request;
}

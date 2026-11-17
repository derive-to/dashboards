/**
 * The parts of Node's `IncomingMessage` the handler reads, typed by shape so the package needs
 * no Node types and still bundles for Workers and Deno.
 */
export type NodeRequest = AsyncIterable<Uint8Array | string> & {
	method?: string | undefined;
	url?: string | undefined;
	headers: Record<string, string | string[] | undefined>;
	/** Express and Fastify parse JSON bodies first; the handler then reads this instead of the stream. */
	body?: unknown;
	/** A TLS socket has `encrypted: true`. */
	socket?: unknown;
	on?(event: "close", listener: () => void): unknown;
};

/** The parts of Node's `ServerResponse` the handler writes. */
export type NodeResponse = {
	statusCode: number;
	setHeader(name: string, value: string | readonly string[]): unknown;
	write(chunk: Uint8Array): unknown;
	end(): unknown;
	on?(event: "close", listener: () => void): unknown;
	writableEnded?: boolean;
};

const encoder = new TextEncoder();

const encrypted = (socket: unknown) =>
	typeof socket === "object" &&
	socket !== null &&
	"encrypted" in socket &&
	socket.encrypted === true;

/** The request's body: a body a framework already parsed, else the raw stream; none for GET and HEAD. */
async function bodyOf(req: NodeRequest): Promise<Uint8Array<ArrayBuffer> | undefined> {
	const method = (req.method ?? "GET").toUpperCase();
	if (method === "GET" || method === "HEAD") return undefined;
	if (req.body !== undefined && req.body !== null)
		return encoder.encode(typeof req.body === "string" ? req.body : JSON.stringify(req.body));
	const parts: Uint8Array[] = [];
	for await (const chunk of req)
		parts.push(typeof chunk === "string" ? encoder.encode(chunk) : chunk);
	const out = new Uint8Array(new ArrayBuffer(parts.reduce((n, p) => n + p.length, 0)));
	let at = 0;
	for (const p of parts) {
		out.set(p, at);
		at += p.length;
	}
	return out;
}

/** Node's headers, each repeated value kept. */
function headersOf(req: NodeRequest): Headers {
	const headers = new Headers();
	for (const [name, value] of Object.entries(req.headers))
		for (const v of value === undefined ? [] : [value].flat()) headers.append(name, v);
	return headers;
}

/** A fetch `Request` for a Node request: its URL from the Host header, aborted when the client goes. */
async function toRequest(req: NodeRequest, signal: AbortSignal): Promise<Request> {
	const headers = headersOf(req);
	const proto = headers.get("x-forwarded-proto") ?? (encrypted(req.socket) ? "https" : "http");
	const url = new URL(req.url ?? "/", `${proto}://${headers.get("host") ?? "localhost"}`);
	const body = await bodyOf(req);
	return new Request(url, {
		method: req.method ?? "GET",
		headers,
		signal,
		...(body === undefined ? {} : { body }),
	});
}

/**
 * The dashboards handler for Node's own servers (Express, Fastify's raw request, `node:http`),
 * as better-auth's `toNodeHandler` is: the request becomes a fetch `Request`, and the answer,
 * streamed tile by tile, is written back as it comes. A client that goes away aborts the request,
 * which cancels its statements.
 *
 * @example
 * app.all("/api/dashboards/*splat", toNodeHandler(dashboards.handler)); // Express 5
 */
export function toNodeHandler(handler: (request: Request) => Promise<Response>) {
	return async (req: NodeRequest, res: NodeResponse): Promise<void> => {
		const controller = new AbortController();
		res.on?.("close", () => {
			if (res.writableEnded !== true) controller.abort();
		});
		const response = await handler(await toRequest(req, controller.signal));
		res.statusCode = response.status;
		const cookies = response.headers.getSetCookie();
		for (const [name, value] of response.headers)
			if (name.toLowerCase() !== "set-cookie") res.setHeader(name, value);
		if (cookies.length > 0) res.setHeader("set-cookie", cookies);
		if (response.body !== null) {
			const reader: ReadableStreamDefaultReader<Uint8Array> = response.body.getReader();
			// Each part is written as it arrives: a streamed answer is read in order, one at a time.
			// oxlint-disable-next-line no-await-in-loop -- read in order
			for (let next = await reader.read(); !next.done; next = await reader.read())
				res.write(next.value);
		}
		res.end();
	};
}

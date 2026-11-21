import type { ServerResponse } from "node:http";

/** Resolves when the socket can take more, or has closed and never will. */
function drained(res: ServerResponse): Promise<void> {
	return new Promise((done) => {
		const finish = () => {
			res.off("drain", finish);
			res.off("close", finish);
			done();
		};
		res.on("drain", finish);
		res.on("close", finish);
	});
}

/** The status and every header; each `set-cookie` stays a header of its own. */
function writeHead(response: Response, res: ServerResponse): void {
	res.statusCode = response.status;
	if (response.statusText !== "") res.statusMessage = response.statusText;
	for (const [name, value] of response.headers)
		if (name !== "set-cookie") res.setHeader(name, value);
	const cookies = response.headers.getSetCookie();
	if (cookies.length > 0) res.setHeader("set-cookie", cookies);
}

/** Writes each chunk as it comes, waiting whenever the socket is full, until the stream ends. */
async function writeAll(reader: ReadableStreamDefaultReader<Uint8Array>, res: ServerResponse) {
	for (;;) {
		// The awaits are the backpressure: one chunk at a time, in order.
		// oxlint-disable-next-line eslint/no-await-in-loop
		const next = await reader.read();
		if (next.done) return;
		// oxlint-disable-next-line eslint/no-await-in-loop
		if (!res.write(next.value) && !res.destroyed) await drained(res);
	}
}

/**
 * Writes the body chunk by chunk as the handler makes it (the tiles endpoint sends a line as
 * each tile is ready), never holding more than the socket will take. When the client goes away
 * the stream is cancelled, so the handler stops the work nobody will read.
 */
async function pipe(
	body: ReadableStream<Uint8Array>,
	res: ServerResponse,
	report: (error: unknown) => void,
): Promise<void> {
	const reader = body.getReader();
	const stop = () => {
		reader.cancel().catch(report);
	};
	res.once("close", stop);
	try {
		await writeAll(reader, res);
		if (!res.destroyed) res.end();
	} finally {
		res.off("close", stop);
	}
}

/** Writes a fetch `Response` to a Node response, streaming its body. */
export async function writeResponse(
	response: Response,
	res: ServerResponse,
	report: (error: unknown) => void,
): Promise<void> {
	if (res.destroyed) {
		await response.body?.cancel();
		return;
	}
	writeHead(response, res);
	if (response.body === null) res.end();
	else await pipe(response.body, res, report);
}

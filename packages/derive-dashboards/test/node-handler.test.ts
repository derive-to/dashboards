import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { toNodeHandler } from "../src/index";

/** A handler that echoes what it was given, and streams its answer in two parts. */
async function echo(request: Request): Promise<Response> {
	const body = request.method === "GET" ? "" : await request.text();
	const stream = new ReadableStream<Uint8Array>({
		start(controller) {
			const enc = new TextEncoder();
			controller.enqueue(
				enc.encode(
					`${JSON.stringify({ method: request.method, url: request.url, cookie: request.headers.get("cookie"), body })}\n`,
				),
			);
			controller.enqueue(enc.encode("second\n"));
			controller.close();
		},
	});
	const headers = new Headers({ "content-type": "application/x-ndjson" });
	headers.append("set-cookie", "a=1");
	headers.append("set-cookie", "b=2");
	return new Response(stream, { status: 201, headers });
}

const server = createServer((req, res) => void toNodeHandler(echo)(req, res));
let base = "";
beforeAll(async () => {
	await new Promise<void>((done) => {
		server.listen(0, "127.0.0.1", done);
	});
	base = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
});
afterAll(
	() =>
		new Promise<void>((done) => {
			server.close(() => {
				done();
			});
		}),
);

/** The lines of a streamed answer, each JSON line parsed. */
const lines = (text: string): unknown[] =>
	text
		.trim()
		.split("\n")
		.map((l) => (l.startsWith("{") ? (JSON.parse(l) as unknown) : l));

describe("toNodeHandler", () => {
	it("passes method, URL, headers and body through, and streams the answer with every cookie", async () => {
		const response = await fetch(`${base}/api/dashboards/query/run?x=1`, {
			method: "POST",
			headers: { cookie: "s=abc", "content-type": "application/json" },
			body: JSON.stringify({ query: 1 }),
		});
		expect(response.status).toBe(201);
		expect(response.headers.getSetCookie()).toEqual(["a=1", "b=2"]);
		expect(lines(await response.text())).toEqual([
			{
				method: "POST",
				url: `${base}/api/dashboards/query/run?x=1`,
				cookie: "s=abc",
				body: '{"query":1}',
			},
			"second",
		]);
	});

	it("reads a body Express has already parsed", async () => {
		let answered = "";
		const res = {
			statusCode: 0,
			setHeader: () => {},
			write: (c: Uint8Array) => {
				answered += new TextDecoder().decode(c);
			},
			end: () => {},
		};
		const req = Object.assign((async function* () {})(), {
			method: "POST",
			url: "/api/dashboards/query/run",
			headers: { host: "app.test" },
			body: { parsed: true },
		});
		await toNodeHandler(echo)(req, res);
		expect(lines(answered)[0]).toMatchObject({
			url: "http://app.test/api/dashboards/query/run",
			body: '{"parsed":true}',
		});
	});
});

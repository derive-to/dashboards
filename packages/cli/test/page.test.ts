import { mkdtemp, writeFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { run } from "../src/index";

// `page check` over HTTP against endpoints that misbehave: one that sends the caller elsewhere,
// one that never answers, and one with a sign-in page in front of it. What a page's headers
// hold (a key, a session) goes to the endpoint named and to no other address.

const PAGE = `<!doctype html><html><head></head><body>
<dd-chart id="a"><script type="application/json" data-dd="widget">${JSON.stringify({
	kind: "bar",
	title: "Tasks",
	queries: {
		main: {
			kind: "aggregate",
			source: "task",
			measures: [{ id: "n", measure: "task.count" }],
			dimensions: [{ id: "s", member: "task.status" }],
		},
	},
})}</script></dd-chart>
</body></html>`;

const listening = (server: Server) =>
	new Promise<string>((done) => {
		server.listen(0, "127.0.0.1", () => {
			done(`http://127.0.0.1:${String((server.address() as AddressInfo).port)}`);
		});
	});

const seen: IncomingMessage["headers"][] = [];
const elsewhere = createServer((request, response) => {
	seen.push(request.headers);
	response.writeHead(200, { "content-type": "application/json" }).end('{"issues":[]}');
});
let other = "";
const redirecting = createServer((request, response) => {
	response.writeHead(307, { location: `${other}${request.url ?? ""}` }).end();
});
const silent = createServer(() => {
	// Never answers: the caller's deadline is what ends the call.
});
const signIn = createServer((_request, response) => {
	response
		.writeHead(200, { "content-type": "text/html; charset=utf-8" })
		.end("<!doctype html><title>Sign in</title>");
});
let folder = "";
const urls = { redirecting: "", silent: "", signIn: "" };

beforeAll(async () => {
	other = await listening(elsewhere);
	urls.redirecting = await listening(redirecting);
	urls.silent = await listening(silent);
	urls.signIn = await listening(signIn);
	folder = await mkdtemp(join(tmpdir(), "dd-page-"));
	await writeFile(join(folder, "page.html"), PAGE);
});
afterAll(() => {
	for (const server of [elsewhere, redirecting, silent, signIn]) {
		server.closeAllConnections();
		server.close();
	}
});

async function checked(flags: readonly string[]) {
	const lines: string[] = [];
	const io = { cwd: folder, out: (l: string) => lines.push(l), err: (l: string) => lines.push(l) };
	const code = await run(["page", "check", "page.html", ...flags], io, {});
	return { code, lines };
}

const check = (endpoint: string, more: readonly string[] = []) =>
	checked(["--endpoint", endpoint, "--header", "x-api-key: secret-key", ...more]);

describe("page check over HTTP", () => {
	it("refuses an endpoint that sends it elsewhere, and sends its headers nowhere else", async () => {
		const { code, lines } = await check(`${urls.redirecting}/api/dashboards`);
		expect(seen).toEqual([]);
		expect(code).toBe(1);
		expect(lines).toEqual([
			`a queries.main: ENDPOINT_REDIRECTED The endpoint sent this call on to ${other}/api/dashboards/query/validate. Give the address it answers at as --endpoint: a page's headers go to no other.`,
		]);
	});

	it("ends a call the endpoint never answers, at the deadline given", async () => {
		const { code, lines } = await check(`${urls.silent}/api/dashboards`, ["--timeout", "0.2"]);
		expect(code).toBe(1);
		expect(lines).toEqual([
			"a queries.main: ENDPOINT_TIMEOUT The endpoint did not answer within 0.2 seconds (--timeout).",
		]);
	});

	it("names an answer that is not JSON, as a sign-in page in front of the endpoint gives", async () => {
		const { code, lines } = await check(`${urls.signIn}/api/dashboards`);
		expect(code).toBe(1);
		expect(lines).toEqual([
			"a queries.main: ENDPOINT_NOT_JSON The endpoint answered with text/html, not JSON. Something in front of it answered, often a sign-in page: check --endpoint and the headers.",
		]);
	});

	it("says what DERIVE_DASHBOARDS_HEADERS takes when it is not JSON", async () => {
		vi.stubEnv("DERIVE_DASHBOARDS_HEADERS", "x-api-key: secret-key");
		const { code, lines } = await checked(["--endpoint", `${urls.signIn}/api/dashboards`]);
		vi.unstubAllEnvs();
		expect([code, lines]).toEqual([
			2,
			["DERIVE_DASHBOARDS_HEADERS is a JSON object of header names and values."],
		]);
	});

	it("sends every value of a header given more than once", async () => {
		const flags = ["--header", "cookie: a=1", "--header", "cookie: b=2", "--header", "x-team: ops"];
		await checked(["--endpoint", `${other}/api/dashboards`, ...flags]);
		expect([seen.at(-1)?.cookie, seen.at(-1)?.["x-team"]]).toEqual(["a=1; b=2", "ops"]);
	});

	it("never repeats a header it cannot read: it may be a secret", async () => {
		const { code, lines } = await checked([
			"--endpoint",
			`${other}/api/dashboards`,
			"--header",
			"secret-token-with-no-name",
		]);
		expect([code, lines]).toEqual([2, ['--header is "name: value".']]);
	});

	it("says what --timeout takes", async () => {
		const { code, lines } = await check(`${urls.silent}/api/dashboards`, ["--timeout", "soon"]);
		expect([code, lines]).toEqual([2, ["--timeout is a number of seconds above 0."]]);
	});
});

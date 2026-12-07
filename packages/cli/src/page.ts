import { readFile, writeFile } from "node:fs/promises";
import { basename, dirname, extname, join, resolve } from "node:path";
import type { PageIssue } from "@derive-to/dashboards-page/fill";
import type { Io } from "./io";

// `page check` and `page fill`: a data page's questions checked against a dashboards endpoint,
// and its answers written in. The endpoint and its headers come from the flags, else from
// DERIVE_DASHBOARDS_ENDPOINT and DERIVE_DASHBOARDS_HEADERS, so a secret need never be on a
// command line.

export type PageFlags = {
	args?: string[];
	endpoint?: string;
	header?: string[];
	runtime?: string;
	json?: boolean;
	out?: string;
};

/** What an endpoint refused, with its code, as `ask` throws it. */
class EndpointRefused extends Error {
	readonly code: string;
	constructor(code: string, message: string) {
		super(message);
		this.name = "EndpointRefused";
		this.code = code;
	}
}

/** The endpoint's own error in a refusal's body, else its HTTP status. */
function refusalOf(status: number, text: string): EndpointRefused {
	try {
		const body: unknown = JSON.parse(text);
		const error =
			typeof body === "object" && body !== null && "error" in body ? body.error : undefined;
		if (typeof error === "object" && error !== null && "code" in error && "message" in error)
			return new EndpointRefused(String(error.code), String(error.message));
	} catch {
		// Not JSON: something in front of the handler answered; its status says what.
	}
	return new EndpointRefused(`HTTP_${String(status)}`, `The endpoint answered ${String(status)}.`);
}

/** Each line of a streamed answer, as `dashboards.call` gives them. */
const linesOf = (text: string): unknown[] =>
	text
		.split("\n")
		.filter((line) => line.trim() !== "")
		.map((line): unknown => JSON.parse(line));

/**
 * One call to the endpoint over HTTP: a GET without a body, a POST with one; a streamed answer
 * read to its end as its lines, as `dashboards.call` gives it.
 */
function httpAsk(endpoint: string, headers: Readonly<Record<string, string>>) {
	const base = endpoint.replace(/\/+$/u, "");
	return async (path: string, body: unknown): Promise<unknown> => {
		const sent =
			body === undefined
				? { method: "GET", headers }
				: {
						method: "POST",
						headers: { ...headers, "content-type": "application/json" },
						body: JSON.stringify(body),
					};
		const response = await fetch(`${base}${path}`, sent);
		const text = await response.text();
		if (!response.ok) throw refusalOf(response.status, text);
		const streamed = response.headers.get("content-type")?.includes("ndjson") === true;
		return streamed ? linesOf(text) : (JSON.parse(text) as unknown);
	};
}

/** The headers to send: each `--header "name: value"`, else DERIVE_DASHBOARDS_HEADERS (a JSON object). */
function headersOf(given: readonly string[] | undefined): Record<string, string> {
	if (given !== undefined && given.length > 0)
		return Object.fromEntries(
			given.map((h) => {
				const at = h.indexOf(":");
				if (at < 1) throw new Error(`--header is "name: value", not "${h}".`);
				return [h.slice(0, at).trim(), h.slice(at + 1).trim()];
			}),
		);
	const env = process.env["DERIVE_DASHBOARDS_HEADERS"];
	if (env === undefined || env.trim() === "") return {};
	const parsed: unknown = JSON.parse(env);
	if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed))
		throw new Error("DERIVE_DASHBOARDS_HEADERS is a JSON object of header names and values.");
	return Object.fromEntries(Object.entries(parsed).map(([k, v]) => [k, String(v)]));
}

/** Where a filled page goes: `-o`, else `<name>.filled.html` beside the page. Never the page itself. */
function outOf(file: string, out: string | undefined, cwd: string): string {
	const input = resolve(cwd, file);
	const ext = extname(input);
	const target =
		out === undefined
			? join(dirname(input), `${basename(input, ext)}.filled${ext === "" ? ".html" : ext}`)
			: resolve(cwd, out);
	if (target === input)
		throw new Error("page fill never writes over its input: the unfilled page is the source.");
	return target;
}

type Parts = { sub: "check" | "fill"; file: string; endpoint: string; runtime: "cdn" | "inline" };

/** The subcommand, the file and the endpoint, or a usage error that says what is missing. */
function partsOf(flags: PageFlags): Parts {
	const [sub, file] = flags.args ?? [];
	if (sub !== "check" && sub !== "fill")
		throw new Error("page is `page check <file>` or `page fill <file>`.");
	if (file === undefined) throw new Error(`page ${sub} needs the page's file.`);
	const endpoint = flags.endpoint ?? process.env["DERIVE_DASHBOARDS_ENDPOINT"];
	if (endpoint === undefined || endpoint === "")
		throw new Error(
			"page needs --endpoint <url> (or DERIVE_DASHBOARDS_ENDPOINT): the dashboards handler's base, such as http://localhost:4317/api/dashboards.",
		);
	return { sub, file, endpoint, runtime: runtimeOf(flags.runtime) };
}

/** Where a filled page loads its script from: the CDN by default, or written into the page. */
function runtimeOf(runtime = "cdn"): Parts["runtime"] {
	if (runtime !== "cdn" && runtime !== "inline") throw new Error("--runtime is cdn or inline.");
	return runtime;
}

/** `page check` and `page fill`: 0 when the page passes (warnings said), 1 with its issues. */
export async function pageCommand(flags: PageFlags, io: Io): Promise<number> {
	const parts = partsOf(flags);
	// Loaded only here, so no other command reads it. It needs no React installed: of the React
	// kit it reads the number writers alone.
	const fill = await import("@derive-to/dashboards-page/fill");
	const ask = httpAsk(parts.endpoint, headersOf(flags.header));
	const html = await readFile(resolve(io.cwd, parts.file), "utf8");
	const tell = (issues: readonly PageIssue[]) => {
		for (const issue of issues) io.err(fill.issueLine(issue));
	};
	if (parts.sub === "check") {
		const issues = await fill.checkPage(html, ask);
		if (flags.json === true) io.out(JSON.stringify({ issues }, null, 2));
		else tell(issues);
		return issues.some((i) => i.severity === "error") ? 1 : 0;
	}
	const out = outOf(parts.file, flags.out, io.cwd);
	const filled = await fill.fillPage(html, ask, {
		runtime: parts.runtime,
		endpoint: parts.endpoint,
	});
	const refused = filled.issues.some((i) => i.severity === "error");
	if (!refused) await writeFile(out, filled.html);
	const said = { issues: filled.issues, charts: filled.charts, values: filled.values };
	if (flags.json === true) io.out(JSON.stringify(refused ? said : { ...said, out }, null, 2));
	else {
		tell(filled.issues);
		if (!refused)
			io.out(`Filled ${String(filled.charts)} charts and ${String(filled.values)} values: ${out}`);
	}
	return refused ? 1 : 0;
}

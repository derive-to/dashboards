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
	timeout?: string;
};

/** How long one call to the endpoint may take, in seconds, where no `--timeout` says. */
const DEADLINE_SECONDS = 120;

/** What an endpoint refused, with its code, as `ask` throws it. */
class EndpointRefused extends Error {
	readonly code: string;
	constructor(code: string, message: string) {
		super(message);
		this.name = "EndpointRefused";
		this.code = code;
	}
}

/** What a response says its body is: its content type, without its parameters. */
const typeOf = (response: Response) =>
	response.headers.get("content-type")?.split(";")[0]?.trim() ?? "";

/** What is said of a body that is not JSON: something in front of the handler wrote it. */
const notJson = (type: string) =>
	`${type === "" ? "no content type" : type}, not JSON. Something in front of it answered, often a sign-in page: check --endpoint and the headers.`;

/** The endpoint's own error in a refusal's body, else its HTTP status and what answered. */
function refusalOf(response: Response, text: string): EndpointRefused {
	const status = String(response.status);
	try {
		const body: unknown = JSON.parse(text);
		const error =
			typeof body === "object" && body !== null && "error" in body ? body.error : undefined;
		if (typeof error === "object" && error !== null && "code" in error && "message" in error)
			return new EndpointRefused(String(error.code), String(error.message));
	} catch {
		// Not JSON: something in front of the handler answered; its status and type say what.
		return new EndpointRefused(
			`HTTP_${status}`,
			`The endpoint answered ${status} with ${notJson(typeOf(response))}`,
		);
	}
	return new EndpointRefused(`HTTP_${status}`, `The endpoint answered ${status}.`);
}

/** Each line of a streamed answer, as `dashboards.call` gives them. */
const linesOf = (text: string): unknown[] =>
	text
		.split("\n")
		.filter((line) => line.trim() !== "")
		.map((line): unknown => JSON.parse(line));

/**
 * An answer's body as the handler writes it: JSON, or its lines where it streams. Anything
 * else came from something in front of the handler (a sign-in page, a proxy's own page), and
 * is refused by what it said it was, not by where a parser stopped reading it.
 */
function bodyOf(response: Response, text: string): unknown {
	const type = typeOf(response);
	try {
		return type.includes("ndjson") ? linesOf(text) : (JSON.parse(text) as unknown);
	} catch {
		throw new EndpointRefused("ENDPOINT_NOT_JSON", `The endpoint answered with ${notJson(type)}`);
	}
}

/** What is sent with every call: the page's headers, and how long a call may take. */
type Calling = { headers: Readonly<Record<string, string>>; seconds: number };

/** Where a redirect points, read against the address asked; one that cannot be read is not said. */
function sentTo(response: Response, url: string): string {
	const to = response.headers.get("location");
	return to !== null && URL.canParse(to, url) ? new URL(to, url).href : "another address";
}

/**
 * A call's answer as text, read to its end within the deadline. A call sent on to another
 * address is refused and not followed: the headers hold what signs the viewer in, and they go
 * to the endpoint named and to no other.
 */
async function answered(url: string, sent: RequestInit, seconds: number) {
	try {
		const signal = AbortSignal.timeout(seconds * 1000);
		const response = await fetch(url, { ...sent, redirect: "manual", signal });
		if (response.status >= 300 && response.status < 400)
			throw new EndpointRefused(
				"ENDPOINT_REDIRECTED",
				`The endpoint sent this call on to ${sentTo(response, url)}. Give the address it answers at as --endpoint: a page's headers go to no other.`,
			);
		return { response, text: await response.text() };
	} catch (problem) {
		if (problem instanceof Error && problem.name === "TimeoutError")
			throw new EndpointRefused(
				"ENDPOINT_TIMEOUT",
				`The endpoint did not answer within ${String(seconds)} seconds (--timeout).`,
			);
		throw problem;
	}
}

/**
 * One call to the endpoint over HTTP: a GET without a body, a POST with one; a streamed answer
 * read to its end as its lines, as `dashboards.call` gives it.
 */
function httpAsk(endpoint: string, { headers, seconds }: Calling) {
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
		const { response, text } = await answered(`${base}${path}`, sent, seconds);
		if (!response.ok) throw refusalOf(response, text);
		return bodyOf(response, text);
	};
}

/** How long a call may take: `--timeout` in seconds, else two minutes. */
function secondsOf(given: string | undefined): number {
	if (given === undefined) return DEADLINE_SECONDS;
	const seconds = Number(given);
	if (!Number.isFinite(seconds) || seconds <= 0)
		throw new Error("--timeout is a number of seconds above 0.");
	return seconds;
}

/** The headers to send: each `--header "name: value"`, else DERIVE_DASHBOARDS_HEADERS (a JSON object). */
function headersOf(given: readonly string[] | undefined): Record<string, string> {
	if (given !== undefined && given.length > 0) return joined(given.map((h) => pairOf(h)));
	const env = process.env["DERIVE_DASHBOARDS_HEADERS"];
	if (env === undefined || env.trim() === "") return {};
	const parsed = envObject(env);
	if (parsed === undefined)
		throw new Error("DERIVE_DASHBOARDS_HEADERS is a JSON object of header names and values.");
	return joined(Object.entries(parsed).map(([k, v]) => [k.trim().toLowerCase(), String(v)]));
}

/** One `--header "name: value"`. One that cannot be read is never said back: it may hold a secret. */
function pairOf(header: string): readonly [string, string] {
	const at = header.indexOf(":");
	if (at < 1) throw new Error('--header is "name: value".');
	return [header.slice(0, at).trim().toLowerCase(), header.slice(at + 1).trim()];
}

/** A header given more than once sends every value, joined as HTTP joins them: cookies with "; ", the rest with ", ". */
function joined(pairs: readonly (readonly [string, string])[]): Record<string, string> {
	const names = [...new Set(pairs.map(([name]) => name))];
	return Object.fromEntries(
		names.map((name) => {
			const values = pairs.filter(([n]) => n === name).map(([, value]) => value);
			return [name, values.join(name === "cookie" ? "; " : ", ")];
		}),
	);
}

/** A variable's text as a JSON object, or none where it is not one. Its text is never said: it holds a secret. */
function envObject(text: string): object | undefined {
	try {
		const parsed: unknown = JSON.parse(text);
		return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)
			? parsed
			: undefined;
	} catch {
		return undefined;
	}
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

type Parts = {
	sub: "check" | "fill";
	file: string;
	endpoint: string;
	runtime: "cdn" | "inline" | "none";
};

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
	if (runtime !== "cdn" && runtime !== "inline" && runtime !== "none")
		throw new Error("--runtime is cdn, inline or none.");
	return runtime;
}

/** `page check` and `page fill`: 0 when the page passes (warnings said), 1 with its issues. */
export async function pageCommand(flags: PageFlags, io: Io): Promise<number> {
	const parts = partsOf(flags);
	// Loaded only here, so no other command reads it. It needs no React installed: of the React
	// kit it reads the number writers alone.
	const fill = await import("@derive-to/dashboards-page/fill");
	const ask = httpAsk(parts.endpoint, {
		headers: headersOf(flags.header),
		seconds: secondsOf(flags.timeout),
	});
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

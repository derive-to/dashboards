import { BASE_ERROR_CODES } from "@derive-to/dashboards-core";
import { EngineError } from "@derive-to/dashboards-core/engine";
import { describe, expect, it } from "vitest";
import { HttpError } from "../src/http";
import { lineError, streamLines } from "../src/tiles";

/**
 * Laws of a stream's lines, on every combination of a small world: one to four jobs, each
 * ending one of four ways (an answer, an engine refusal, a refusal that keeps a cause for the
 * host, a failure nobody expected), read one, two and six at a time, by a request that is
 * still waited for and by one that was abandoned. No way a job ends takes a line from another
 * job or the `done` line from the stream, and what only the host may read (a database's own
 * message) reaches `onError` and never a line.
 */
const ENDS = ["answers", "refused", "keeps", "fails"] as const;
type End = (typeof ENDS)[number];

/** What only the host may read: a database's own words, which can name columns and echo values. */
const SECRET = 'column f.no_such_column does not exist; row (42, "ada@example.com")';

const thrown: Record<Exclude<End, "answers">, (i: number) => unknown> = {
	refused: (i) => new EngineError("FILTER_UNBOUND", `Filter ${i} is not bound.`),
	keeps: (i) => new HttpError(400, "QUERY_INVALID", `Value ${i} does not fit.`, { cause: SECRET }),
	fails: () => new Error(SECRET),
};

function jobOf(end: End, i: number): () => Promise<number> {
	return async () => {
		await Promise.resolve();
		if (end === "answers") return i;
		throw thrown[end](i);
	};
}

/** Every way `count` jobs can end. */
function worlds(count: number): End[][] {
	if (count === 0) return [[]];
	return worlds(count - 1).flatMap((rest) => ENDS.map((end) => [...rest, end]));
}

function requestOf(abandoned: boolean): Request {
	const leaving = new AbortController();
	if (abandoned) leaving.abort();
	return new Request("http://app.test/api/dashboards/dashboards/tiles", { signal: leaving.signal });
}

/** The stream of one world read to its end, and what the host's `onError` was given. */
async function read(ends: readonly End[], width: number, abandoned: boolean) {
	const told: unknown[] = [];
	const request = requestOf(abandoned);
	const options = {
		onError: (error: unknown, at: Request) => {
			told.push([error, at === request]);
		},
	};
	const lines: unknown[] = [];
	const stream = streamLines(
		ends.map((end, i) => jobOf(end, i)),
		{ width },
		lineError(options, request),
	);
	for await (const line of stream) lines.push(line);
	return { lines, told };
}

/** The line a job that ended this way has. */
function lineOf(end: End, i: number, abandoned: boolean) {
	if (end === "answers") return { i, ok: true, result: i };
	const unexpected = abandoned ? "CANCELLED" : "INTERNAL";
	const error = {
		refused: { code: "FILTER_UNBOUND", message: `Filter ${i} is not bound.` },
		keeps: { code: "QUERY_INVALID", message: `Value ${i} does not fit.` },
		fails: { code: unexpected, message: BASE_ERROR_CODES[unexpected].message },
	}[end];
	return { i, ok: false, error };
}

/** What the host is told of a job that ended this way: nothing of an abandoned request's failure. */
function toldOf(end: End, abandoned: boolean): unknown[] {
	if (end === "keeps") return [[SECRET, true]];
	if (end !== "fails" || abandoned) return [];
	return [[new Error(SECRET), true]];
}

const CASES = [1, 2, 3, 4].flatMap((count) =>
	worlds(count).flatMap((ends) =>
		[1, 2, 6].flatMap((width) => [false, true].map((abandoned) => ({ ends, width, abandoned }))),
	),
);

describe("a stream's lines", () => {
	it("give every job its own line and end with done, however each job ended", async () => {
		expect(CASES).toHaveLength((4 + 16 + 64 + 256) * 3 * 2);
		for (const { ends, width, abandoned } of CASES) {
			// oxlint-disable-next-line no-await-in-loop -- one world at a time
			const { lines } = await read(ends, width, abandoned);
			// In whatever order the jobs finished: each line once, by its job's place.
			const expected = ends.map((end, i) => lineOf(end, i, abandoned));
			expect(lines.slice(0, -1), `${ends.join(" ")} at ${width}`).toHaveLength(expected.length);
			expect(lines.slice(0, -1)).toEqual(expect.arrayContaining(expected));
			expect(lines.at(-1)).toEqual({ done: true });
		}
	});

	it("tell the host what a line never says: each failure and each cause, once", async () => {
		for (const { ends, width, abandoned } of CASES) {
			// oxlint-disable-next-line no-await-in-loop -- one world at a time
			const { lines, told } = await read(ends, width, abandoned);
			expect(JSON.stringify(lines)).not.toContain("no_such_column");
			expect(JSON.stringify(lines)).not.toContain("ada@example.com");
			// In whatever order the jobs finished.
			const expected = ends.flatMap((end) => toldOf(end, abandoned));
			expect(told, `${ends.join(" ")} at ${width}`).toHaveLength(expected.length);
			expect(told).toEqual(expect.arrayContaining(expected));
		}
	});
});

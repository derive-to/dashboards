/**
 * One call to a dashboards endpoint: its path (`/query/validate`) and its body, and back the
 * endpoint's answer; a streamed answer (`/query/batch`) as its lines. A refusal is thrown, with
 * the endpoint's `code` and `message`. The CLI makes one over HTTP; a host's own job makes one
 * with `(path, body) => dashboards.call(path, { body, viewer })`, with no HTTP hop.
 */
export type Ask = (path: string, body?: unknown) => Promise<unknown>;

/** What a refusal said: its code (`ASK_FAILED` for a failure with none) and its message. */
export function refusalOf(error: unknown): { code: string; message: string } {
	const said = typeof error === "object" && error !== null ? error : {};
	const code = "code" in said && typeof said.code === "string" ? said.code : "ASK_FAILED";
	const message = error instanceof Error ? error.message : String(error);
	return { code, message };
}

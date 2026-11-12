import type { RuntimeErrorCode } from "@derive-dashboards/core";

/** A refusal the handler turns into a JSON error response. */
export class HttpError extends Error {
	readonly status: number;
	readonly code: RuntimeErrorCode | "NOT_FOUND" | "UNAUTHORIZED";
	constructor(status: number, code: HttpError["code"], message: string) {
		super(message);
		this.name = "HttpError";
		this.status = status;
		this.code = code;
	}
}

export function json(status: number, body: unknown): Response {
	return new Response(JSON.stringify(body), {
		status,
		headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
	});
}

export function errorResponse(error: HttpError): Response {
	return json(error.status, { error: { code: error.code, message: error.message } });
}

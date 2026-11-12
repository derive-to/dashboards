import type {
	ApiError,
	DashboardResponse,
	MetaResponse,
	TilesRequest,
	TilesResponse,
} from "@derive-dashboards/core";

/** A refusal from the handler, with its code. */
export class DashboardsError extends Error {
	readonly code: string;
	readonly status: number;
	constructor(status: number, error: ApiError) {
		super(error.message);
		this.name = "DashboardsError";
		this.code = error.code;
		this.status = status;
	}
}

export type DashboardsClient = {
	meta(): Promise<MetaResponse>;
	dashboard(id: string): Promise<DashboardResponse>;
	tiles(request: TilesRequest): Promise<TilesResponse>;
};

export type ClientOptions = {
	/** Where the handler is mounted. Defaults to "/api/dashboards". */
	baseURL?: string;
	fetch?: typeof fetch;
	/** Sent with every request, for hosts that authenticate by header. */
	headers?: () => Record<string, string>;
};

function isApiError(value: unknown): value is { error: ApiError } {
	return typeof value === "object" && value !== null && "error" in value;
}

/** The typed client for the handler's endpoints. */
export function createDashboardsClient(options: ClientOptions = {}): DashboardsClient {
	const base = options.baseURL ?? "/api/dashboards";
	const doFetch = options.fetch ?? globalThis.fetch.bind(globalThis);
	async function call<T>(path: string, body?: unknown): Promise<T> {
		const response = await doFetch(`${base}${path}`, {
			method: body === undefined ? "GET" : "POST",
			credentials: "same-origin",
			headers: { "content-type": "application/json", ...options.headers?.() },
			...(body === undefined ? {} : { body: JSON.stringify(body) }),
		});
		const parsed: unknown = await response.json();
		if (!response.ok || isApiError(parsed)) {
			const error = isApiError(parsed)
				? parsed.error
				: { code: "RETRYABLE", message: response.statusText };
			throw new DashboardsError(response.status, error);
		}
		// The handler's response for this path; its shape is the shared contract in core.
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion
		return parsed as T;
	}
	return {
		meta: () => call<MetaResponse>("/meta"),
		dashboard: (id) => call<DashboardResponse>("/dashboards/get", { dashboardId: id }),
		tiles: (request) => call<TilesResponse>("/dashboards/tiles", request),
	};
}

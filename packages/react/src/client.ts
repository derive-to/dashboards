import type {
	ApiError,
	Command,
	DashboardListResponse,
	DashboardResponse,
	DraftResponse,
	MetaResponse,
	Picks,
	PublishResponse,
	QueryAnswer,
	RecordsResponse,
	TileLine,
	TilesRequest,
	ValuesResponse,
	VersionEntry,
	WireQuery,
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
	/** Each tile's answer as it finishes, then `{ done: true }`. Stops when `signal` aborts. */
	tiles(request: TilesRequest, signal?: AbortSignal): AsyncIterable<TileLine>;
	/** A filter control's values: its own list, or the values its member has under the dashboard. */
	controlValues(request: {
		dashboardId: string;
		controlId: string;
		search?: string;
		limit?: number;
	}): Promise<ValuesResponse>;
	/** A query of the viewer's own, as the widget builder runs it: needs view on what it reads. */
	run(query: WireQuery, signal?: AbortSignal): Promise<QueryAnswer>;
	/** A page of a member's values that this viewer can see. */
	memberValues(request: {
		member: string;
		search?: string;
		limit?: number;
	}): Promise<ValuesResponse>;
	/** A page of the rows behind a tile, under the same filters as its answer. */
	records(request: {
		dashboardId: string;
		widgetId: string;
		picks?: Picks;
		offset?: number;
		limit?: number;
		draft?: true;
	}): Promise<RecordsResponse>;
	/** The caller's open draft of a dashboard, or a new one from its current version. */
	startDraft(dashboardId: string): Promise<DraftResponse>;
	/** A draft of a new dashboard; it serves nothing until its first publish. */
	/** A draft of a new dashboard, which only its maker sees until they publish it; `requestId` makes a retry create it once. */
	newDashboard(request: { title: string; requestId?: string }): Promise<DraftResponse>;
	/** Applies edits to the draft, all or nothing, against the revision they were made on. */
	applyDraft(request: {
		dashboardId: string;
		baseRevision: number;
		commands: readonly Command[];
	}): Promise<{ draft: DraftResponse; acknowledged: readonly string[] }>;
	/** Publishes the draft as the next version. A retry with the same `requestId` returns it again. */
	publishDraft(request: {
		dashboardId: string;
		expectedRevision: number;
		requestId: string;
	}): Promise<PublishResponse>;
	/** Drops the draft; a dashboard never published goes with it, unless another editor has it open. */
	discardDraft(request: {
		dashboardId: string;
		expectedRevision: number;
	}): Promise<{ discarded: true; removed: boolean }>;
	/** Every dashboard the viewer can open, and their own unpublished ones. */
	list(): Promise<DashboardListResponse>;
	/** A dashboard's published versions, newest first. */
	versions(dashboardId: string): Promise<{ versions: VersionEntry[] }>;
	/** Publishes an old version as the next one, for everyone. */
	restore(request: {
		dashboardId: string;
		version: number;
		requestId: string;
	}): Promise<PublishResponse>;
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

async function failure(response: Response): Promise<DashboardsError> {
	const parsed: unknown = await response.json().catch(() => null);
	const error = isApiError(parsed)
		? parsed.error
		: { code: "RETRYABLE", message: response.statusText };
	return new DashboardsError(response.status, error);
}

/** Splits a response body into its JSON lines, parsing each as it arrives. */
async function* lines(body: ReadableStream<Uint8Array>): AsyncGenerator {
	const decoder = new TextDecoder();
	let buffer = "";
	for await (const chunk of body) {
		buffer += decoder.decode(chunk, { stream: true });
		const parts = buffer.split("\n");
		buffer = parts.pop() ?? "";
		for (const part of parts) if (part !== "") yield JSON.parse(part);
	}
	if (buffer.trim() !== "") yield JSON.parse(buffer);
}

/** The typed client for the handler's endpoints. */
export function createDashboardsClient(options: ClientOptions = {}): DashboardsClient {
	const base = options.baseURL ?? "/api/dashboards";
	const doFetch = options.fetch ?? globalThis.fetch.bind(globalThis);
	const request = (path: string, body: unknown, signal?: AbortSignal) =>
		doFetch(`${base}${path}`, {
			method: body === undefined ? "GET" : "POST",
			credentials: "same-origin",
			headers: { "content-type": "application/json", ...options.headers?.() },
			...(body === undefined ? {} : { body: JSON.stringify(body) }),
			...(signal === undefined ? {} : { signal }),
		});
	async function call<T>(path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
		const response = await request(path, body, signal);
		if (!response.ok) throw await failure(response);
		// The handler's response for this path; its shape is the shared contract in core.
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion
		return (await response.json()) as T;
	}
	async function* tiles(body: TilesRequest, signal?: AbortSignal): AsyncGenerator<TileLine> {
		const response = await request("/dashboards/tiles", body, signal);
		if (!response.ok || response.body === null) throw await failure(response);
		let done = false;
		for await (const line of lines(response.body)) {
			// Each line is a TileLine, the shared contract in core.
			// oxlint-disable-next-line typescript/no-unsafe-type-assertion
			const tile = line as TileLine;
			done = "done" in tile;
			yield tile;
		}
		if (!done)
			throw new DashboardsError(502, { code: "RETRYABLE", message: "The answer was cut off." });
	}
	return {
		meta: () => call<MetaResponse>("/meta"),
		dashboard: (id) => call<DashboardResponse>("/dashboards/get", { dashboardId: id }),
		tiles,
		controlValues: (body) => call<ValuesResponse>("/dashboards/control-values", body),
		records: (body) => call<RecordsResponse>("/dashboards/records", body),
		run: (query, signal) => call<QueryAnswer>("/query/run", { query }, signal),
		memberValues: (body) => call<ValuesResponse>("/meta/values", body),
		startDraft: (dashboardId) => call<DraftResponse>("/dashboards/edit", { dashboardId }),
		newDashboard: (body) => call<DraftResponse>("/dashboards/new", body),
		applyDraft: (body) => call("/dashboards/draft/apply", body),
		publishDraft: (body) => call<PublishResponse>("/dashboards/draft/publish", body),
		discardDraft: (body) =>
			call<{ discarded: true; removed: boolean }>("/dashboards/draft/discard", body),
		list: () => call<DashboardListResponse>("/dashboards/list"),
		versions: (dashboardId) =>
			call<{ versions: VersionEntry[] }>("/dashboards/versions", { dashboardId }),
		restore: (body) => call<PublishResponse>("/dashboards/restore", body),
	};
}

import type {
	ApiError,
	Command,
	DashboardListResponse,
	DashboardResponse,
	DashEndpoint,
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

/** A tiles request's answers, one line per tile as it finishes; a stream cut short is refused. */
async function* tileLines(
	request: (path: string, body: unknown, signal?: AbortSignal) => Promise<Response>,
	body: TilesRequest,
	signal?: AbortSignal,
): AsyncGenerator<TileLine> {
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

/** What a typed client reads from the server: pass `typeof dashboards` (what `deriveDashboards` returned). */
export type DashboardsServer = { $Infer: { Endpoints: object } };

/** The endpoint's body, answer and method, read from its definition. */
type Parts<X> =
	X extends DashEndpoint<string, infer Body, infer Output, infer Method>
		? { body: Body; answer: Awaited<Output>; method: Method }
		: never;

/** Endpoints that answer with one JSON body: streamed ones have their own methods (`tiles`). */
type JsonPaths<E> = {
	[P in keyof E & string]: Parts<E[P]>["answer"] extends AsyncIterable<unknown> ? never : P;
}[keyof E & string];

/**
 * Any endpoint of the server by its path, the library's and each plugin's, with the body it
 * takes and the answer it gives, inferred from the server's type. A GET takes no body.
 */
export type TypedCall<E> = <P extends JsonPaths<E>>(
	path: P,
	...args: Parts<E[P]>["method"] extends "GET"
		? []
		: [body: Parts<E[P]>["body"], signal?: AbortSignal]
) => Promise<Parts<E[P]>["answer"]>;

/**
 * The client for the handler's endpoints. Its named methods are what the components use;
 * `call` reaches any endpoint by path. Give it the server's type,
 * `createDashboardsClient<typeof dashboards>()`, and `call` is typed from the server, plugin
 * endpoints included, the way better-auth's client is typed from `auth`.
 */
export function createDashboardsClient<S extends DashboardsServer = DashboardsServer>(
	options: ClientOptions = {},
): DashboardsClient & { call: TypedCall<S["$Infer"]["Endpoints"]> } {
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
	async function fetchJson<T>(path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
		const response = await request(path, body, signal);
		if (!response.ok) throw await failure(response);
		// The handler's response for this path; its shape is the shared contract in core.
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion
		return (await response.json()) as T;
	}
	const typed = (path: string, body?: unknown, signal?: AbortSignal) =>
		fetchJson(path, body, signal);
	return {
		// The answer is the server's, typed by TypedCall from the server's own endpoint.
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion
		call: typed as TypedCall<S["$Infer"]["Endpoints"]>,
		meta: () => fetchJson<MetaResponse>("/meta"),
		dashboard: (id) => fetchJson<DashboardResponse>("/dashboards/get", { dashboardId: id }),
		tiles: (body, signal) => tileLines(request, body, signal),
		controlValues: (body) => fetchJson<ValuesResponse>("/dashboards/control-values", body),
		records: (body) => fetchJson<RecordsResponse>("/dashboards/records", body),
		run: (query, signal) => fetchJson<QueryAnswer>("/query/run", { query }, signal),
		memberValues: (body) => fetchJson<ValuesResponse>("/meta/values", body),
		startDraft: (dashboardId) => fetchJson<DraftResponse>("/dashboards/edit", { dashboardId }),
		newDashboard: (body) => fetchJson<DraftResponse>("/dashboards/new", body),
		applyDraft: (body) => fetchJson("/dashboards/draft/apply", body),
		publishDraft: (body) => fetchJson<PublishResponse>("/dashboards/draft/publish", body),
		discardDraft: (body) =>
			fetchJson<{ discarded: true; removed: boolean }>("/dashboards/draft/discard", body),
		list: () => fetchJson<DashboardListResponse>("/dashboards/list"),
		versions: (dashboardId) =>
			fetchJson<{ versions: VersionEntry[] }>("/dashboards/versions", { dashboardId }),
		restore: (body) => fetchJson<PublishResponse>("/dashboards/restore", body),
	};
}

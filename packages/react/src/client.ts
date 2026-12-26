import { DashboardsError } from "./errors";
import { signedOut } from "./failure-words";

export { DashboardsError, type DashboardsErrorCode } from "./errors";

import {
	type ApiError,
	admitJson,
	CONTEXT_HEADER,
	ContextShapeError,
	type CoreContract,
	contextKeyOf,
	type DashEndpoint,
	encodeContext,
	type Json,
	type Note,
	type NoteAt,
	noteKey,
	type OpenLine,
	type OpenRequest,
	type TileLine,
	type TilesRequest,
	type WireQuery,
} from "@derive-to/dashboards-core";
import {
	type ClientSchemas,
	checkContract,
	methodLost,
	type Reader,
	readerOf,
	redirectedAway,
	unfollowed,
} from "./read";

/** The answer and body of one of the library's endpoints, from the one contract in core. */
type Answer<P extends keyof CoreContract> = Promise<CoreContract[P]["answer"]>;
type BodyOf<P extends keyof CoreContract> = CoreContract[P]["body"];

/** The library's endpoints as methods, each typed from `CoreContract`: what the components use. */
export type DashboardsClient = {
	/** The key of the host's context this client sends ("absent" for none): what answers are kept by. */
	readonly contextKey: string;
	/** This client, sending the host's context with every request: what `DashboardsProvider`'s `context` does. */
	withContext(context: unknown): DashboardsClient;
	meta(): Answer<"/meta">;
	/** JSON Schemas of an edit command, a free query and filter picks, for an agent's tools. */
	schemas(): Answer<"/meta/schemas">;
	getDashboard(id: string): Answer<"/dashboards/get">;
	/**
	 * Opens a dashboard in one request: its document, and with it the tiles and other reads asked
	 * for, each as its own endpoint answers. What a board asks first, where a client has it.
	 */
	open?(request: OpenRequest): Opening;
	/** An opening the page asked for itself (`/dashboards/open`), read as `open`'s is. */
	opened?(response: Response | PromiseLike<Response>): Opening;
	/** Each tile's answer as it finishes, then `{ done: true }`. Stops when `signal` aborts. */
	tiles(request: TilesRequest, signal?: AbortSignal): AsyncIterable<TileLine>;
	/** A filter control's values: its own list, or the values its member has under the dashboard. */
	controlValues(
		request: BodyOf<"/dashboards/control-values">,
	): Answer<"/dashboards/control-values">;
	/** A query of the viewer's own, as the widget builder runs it: needs view on what it reads. */
	queryRun(query: WireQuery, signal?: AbortSignal): Answer<"/query/run">;
	/** A page of a member's values that this viewer can see. */
	memberValues(request: BodyOf<"/meta/values">): Answer<"/meta/values">;
	/** A page of the rows behind a tile, under the same filters as its answer. */
	records(request: BodyOf<"/dashboards/records">): Answer<"/dashboards/records">;
	/** A tab's slices under the picks, to answer its tiles in the browser (`local` answers). */
	slices?(
		request: BodyOf<"/dashboards/slices">,
		signal?: AbortSignal,
	): Answer<"/dashboards/slices">;
	/** The rows behind a mark: of a dashboard's tile, or (origin `query`) of a free query. */
	drill(request: BodyOf<"/dashboards/drill">, signal?: AbortSignal): Answer<"/dashboards/drill">;
	/** The caller's open draft of a dashboard, or a new one from its current version. */
	startDraft(dashboardId: string): Answer<"/dashboards/draft/start">;
	/** A draft of a new dashboard, which only its maker sees until they publish it; `requestId` makes a retry create it once. */
	newDashboard(request: BodyOf<"/dashboards/new">): Answer<"/dashboards/new">;
	/** Applies edits to the draft, all or nothing, against the revision they were made on. */
	applyDraft(request: BodyOf<"/dashboards/draft/apply">): Answer<"/dashboards/draft/apply">;
	/** Steps back the draft's last edit; its commands come back, so Redo can apply them again. */
	undoDraft(request: BodyOf<"/dashboards/draft/undo">): Answer<"/dashboards/draft/undo">;
	/** The steps Undo can take back: of the open draft, or of the viewer's last publish. */
	draftSteps?(dashboardId: string): Answer<"/dashboards/draft/steps">;
	/** What publishing the draft would do now, on the current version, without writing anything. */
	previewDraft(dashboardId: string): Answer<"/dashboards/draft/preview">;
	/** Moves the draft onto the current version, dropping or putting back the changes that no longer apply. */
	rebaseDraft(request: BodyOf<"/dashboards/draft/rebase">): Answer<"/dashboards/draft/rebase">;
	/**
	 * Publishes the draft as the next version on top of `head`, the version its review showed.
	 * A retry with the same `requestId` returns it again.
	 */
	publishDraft(request: BodyOf<"/dashboards/draft/publish">): Answer<"/dashboards/draft/publish">;
	/** Drops the draft; a dashboard never published goes with it, unless another editor has it open. */
	discardDraft(request: BodyOf<"/dashboards/draft/discard">): Answer<"/dashboards/draft/discard">;
	/** Every dashboard the viewer can open, and their own unpublished ones. */
	listDashboards(): Answer<"/dashboards/list">;
	/** A dashboard's published versions, newest first. */
	versions(dashboardId: string, before?: number): Answer<"/dashboards/versions">;
	/** An earlier version's document, to preview it in place. */
	version(request: BodyOf<"/dashboards/version">): Answer<"/dashboards/version">;
	/** Publishes an old version as the next one, for everyone. */
	restore(request: BodyOf<"/dashboards/restore">): Answer<"/dashboards/restore">;
	/** Deletes a dashboard for everyone; needs `manage`. A client without it offers no delete. */
	archive?(dashboardId: string): Answer<"/dashboards/archive">;
	/**
	 * Notes on a dashboard's tiles, when the server has the notes plugin: every note of one
	 * dashboard in one read. The dashboard asks only when the provider's `notes` is on.
	 */
	listNotes?(dashboardId: string, signal?: AbortSignal): Promise<{ notes: readonly Note[] }>;
	/**
	 * Writes the note at a place on a tile. With `expectedUpdatedAt` (the note the writer saw), a
	 * note someone else saved since is not overwritten: the answer is `conflict`, with that note
	 * as it is now (null when it was taken away), so the writer can keep theirs or overwrite.
	 */
	saveNote?(dashboardId: string, note: NoteWrite, signal?: AbortSignal): Promise<NoteSaved>;
	/**
	 * Takes away the note at a place on a tile, and answers it (null when there was none). With
	 * `expectedUpdatedAt`, only the note the writer saw: else `conflict`, with the note as it is.
	 */
	deleteNote?(
		dashboardId: string,
		place: NotePlace & { expectedUpdatedAt?: string },
		signal?: AbortSignal,
	): Promise<{ removed: Note | null } | { conflict: Note | null }>;
};

/** A dashboard being opened: one request, whose lines any number of readers read from the first. */
export type Opening = {
	lines: () => AsyncGenerator<OpenLine>;
	/** Nobody needs what has not come: the request ends, and its readers with it. */
	stop: () => void;
};

/** A place on a tile a note sits at: one note per place. */
export type NotePlace = { widgetId: string; at: NoteAt };

/**
 * A note as a writer sends it; `expectedUpdatedAt`: the `updatedAt` of the note they saw, or null
 * when they saw none (the write then never replaces one written meanwhile).
 */
export type NoteWrite = NotePlace & { text: string; expectedUpdatedAt?: string | null };

/** A note written, or the one someone else saved since the writer read it (null: taken away). */
export type NoteSaved = { note: Note } | { conflict: Note | null };

export type ClientOptions = {
	/** Where the handler is mounted. Defaults to "/api/dashboards". */
	baseURL?: string;
	fetch?: typeof fetch;
	/** Sent with every request, for hosts that authenticate by header. */
	headers?: () => Record<string, string>;
	/**
	 * Check every answer against the contract's schemas before reading it:
	 * `{ answers: answerSchemas, tileLine: tileLineSchema }` from `derive-dashboards/core/schema`.
	 * Off by default, so the schema library is not in the bundle; the contract fingerprint is
	 * checked either way.
	 */
	schemas?: ClientSchemas;
	/**
	 * Called when a request finds the viewer signed out: the handler's own 401 (your `viewer`
	 * found no one), or something in front of the handler turning them away (a sign-in layer's
	 * redirect, its 401 or 403). Once, until a request is answered again, however many were
	 * turned away; never for a request that was stopped, nor for the handler's own 403. Send the
	 * viewer to sign in here: the client asks with `redirect: "manual"`, so a `fetch` of the
	 * host's own never sees a sign-in layer's redirect as a 401.
	 */
	onSignedOut?: () => void;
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

/** A streamed answer's lines, the last of them `{ done: true }`: one cut short is refused. */
async function* streamed<T extends object>(
	asked: () => Promise<Response>,
	read: (line: unknown) => T,
	stopped?: AbortSignal,
): AsyncGenerator<T> {
	const response = await asked();
	if (!response.ok || response.body === null) throw await failure(response);
	let done = false;
	// A request of the client's own ends with its signal. A response handed to it is ended here.
	const body =
		stopped === undefined
			? response.body
			: response.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>(), {
					signal: stopped,
				});
	for await (const line of lines(body)) {
		const next = read(line);
		done = "done" in next;
		yield next;
	}
	if (!done)
		throw new DashboardsError(502, { code: "RETRYABLE", message: "The answer was cut off." });
}

/** A stream read once and kept: each reader reads it from its first line, whenever it starts. */
function kept<T>(stream: AsyncGenerator<T>): () => AsyncGenerator<T> {
	const came: Promise<IteratorResult<T>>[] = [];
	return async function* read() {
		for (let at = 0; ; at++) {
			came[at] ??= stream.next();
			// oxlint-disable-next-line no-await-in-loop -- one line after another
			const next = await came[at];
			if (next === undefined || next.done === true) return;
			yield next.value;
		}
	};
}

/** An opening read from the response `asked` gives, until it is stopped. */
function openingOf(reader: Reader, asked: (signal: AbortSignal) => Promise<Response>): Opening {
	const stopping = new AbortController();
	const { signal } = stopping;
	return {
		lines: kept(
			streamed(
				() => asked(signal),
				(json) => reader.opening(json),
				signal,
			),
		),
		stop: () => {
			stopping.abort();
		},
	};
}

/** Whether a request failed because it was stopped, which is never a failure to tell anyone of. */
const stopped = (error: unknown, init: RequestInit) =>
	init.signal?.aborted === true || (error instanceof Error && error.name === "AbortError");

/**
 * Follows a redirect once, to see whose answer is behind it. Once the first answer was a
 * redirect, any failure of this second ask, a real network drop included, reads as a redirect
 * somewhere this page may not read: a browser rejects a cross-origin redirect it will not let
 * the page read exactly as it rejects a dropped connection, so the two cannot be told apart.
 */
async function follow(doFetch: typeof fetch, url: string, init: RequestInit): Promise<Response> {
	try {
		return await doFetch(url, { ...init, redirect: "follow" });
	} catch (error) {
		throw stopped(error, init) ? error : redirectedAway(url);
	}
}

/**
 * Where a redirect led to the handler's own answer, by the URL asked. It is asked there from
 * then on: a handler behind a redirect that keeps the method (a trailing slash sent with a 308)
 * then costs one request a call, where asking, meeting the redirect and following it cost three.
 */
type Led = Map<string, string>;

/** The site a URL is on; a path alone is on the page's own, where there is a page. */
function originOf(url: string): string | undefined {
	const page: string | undefined = globalThis.location?.href;
	return URL.canParse(url, page) ? new URL(url, page).origin : undefined;
}

/**
 * Where to ask next time, when a followed answer is the handler's own (it has the fingerprint)
 * at another address of the same site. Never another site, though a redirect led there: the
 * request is asked for where its host wrote it, with the credentials of that site.
 */
function ledTo(asked: string, followed: Response): string | undefined {
	if (!followed.redirected || followed.headers.get("dd-contract") === null) return undefined;
	const [from, to] = [originOf(asked), originOf(followed.url)];
	return from !== undefined && from === to ? followed.url : undefined;
}

/**
 * Asks without following a redirect, since the handler never sends one. A browser that follows
 * a sign-in layer's redirect to a page on another origin fails CORS, and fetch rejects as if the
 * server were down. A redirect is followed once (`follow`): the handler's answer behind it (a
 * trailing slash, say) is read, and where it led is asked directly from then on (`led`), unless
 * the redirect turned a POST into a GET (`methodLost`); a page the browser will not let this
 * page read is a sign-in page on another site, a viewer turned away.
 */
async function ask(
	doFetch: typeof fetch,
	url: string,
	init: RequestInit,
	led: Led,
): Promise<Response> {
	const first = await doFetch(led.get(url) ?? url, { ...init, redirect: "manual" });
	if (!unfollowed(first)) return first;
	// A redirect, also where one had led before: followed afresh from the URL the host wrote.
	led.delete(url);
	const followed = await follow(doFetch, url, init);
	const lost = await methodLost(first, followed, { url, method: init.method });
	if (lost !== undefined) throw lost;
	const to = ledTo(url, followed);
	if (to !== undefined) led.set(url, to);
	return followed;
}

/**
 * Tells the host, once a spell, that the viewer is signed out (`onSignedOut`): a spell ends
 * when a request is answered. A host's mistake in the callback is the host's to see on
 * the console; it never takes the place of the request's own failure.
 */
function signedOutOnce(onSignedOut: (() => void) | undefined) {
	let away = false;
	return {
		answered: () => {
			away = false;
		},
		signedOut: () => {
			if (away || onSignedOut === undefined) return;
			away = true;
			try {
				onSignedOut();
			} catch (mistake) {
				// oxlint-disable-next-line no-console -- the host's callback failed; the request's own failure is what is thrown.
				console.error("derive-dashboards: onSignedOut threw", mistake);
			}
		},
	};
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
): TypedClient<S> {
	const shared = {
		base: options.baseURL ?? "/api/dashboards",
		doFetch: options.fetch ?? globalThis.fetch.bind(globalThis),
		reader: readerOf(options.schemas),
		spell: signedOutOnce(options.onSignedOut),
		led: new Map() as Led,
	};
	return boundClient<S>(options, shared);
}

/** A client of the server `S`, its `call` typed from the server's endpoints. */
export type TypedClient<S extends DashboardsServer = DashboardsServer> = Omit<
	DashboardsClient,
	"withContext"
> & {
	call: TypedCall<S["$Infer"]["Endpoints"]>;
	/** Typed as the server's `context` schema takes it, where the server says. */
	withContext(context: ContextFor<S>): TypedClient<S>;
};

/** What a server's `context` schema takes; anything where the type does not say. */
type ContextFor<S extends DashboardsServer> = S["$Infer"] extends { Context: infer C }
	? [C] extends [never]
		? unknown
		: C
	: unknown;

type Shared = {
	base: string;
	doFetch: typeof fetch;
	reader: ReturnType<typeof readerOf>;
	spell: ReturnType<typeof signedOutOnce>;
	led: Led;
};

/** A host's context as its header, or the refusal a client throws before asking: too large, or not JSON. */
function contextHeader(context: unknown): string {
	try {
		return encodeContext(context);
	} catch (error) {
		if (!(error instanceof ContextShapeError)) throw error;
		throw new DashboardsError(400, { code: error.code, message: error.message });
	}
}

/**
 * A request carrying a context goes straight to its address and never follows a redirect: what
 * a redirect leads to cannot be checked to keep the context, and an answer without it could be
 * wider. A redirect reads as a viewer turned away.
 */
async function askDirect(doFetch: typeof fetch, url: string, init: RequestInit): Promise<Response> {
	const first = await doFetch(url, { ...init, redirect: "manual" });
	if (unfollowed(first)) throw redirectedAway(url);
	return first;
}

/** What a request is sent with: its method, the host's headers, its context, its body and signal. */
function requestInit(
	options: ClientOptions,
	at: { body: unknown; signal: AbortSignal | undefined; header: string | undefined },
): RequestInit {
	return {
		method: at.body === undefined ? "GET" : "POST",
		credentials: "same-origin",
		headers: {
			"content-type": "application/json",
			...options.headers?.(),
			...(at.header === undefined ? {} : { [CONTEXT_HEADER]: at.header }),
		},
		...(at.body === undefined ? {} : { body: JSON.stringify(at.body) }),
		...(at.signal === undefined ? {} : { signal: at.signal }),
	};
}

/**
 * A client's context: its header, or the refusal of one that is not JSON or too large, which
 * each request gives before asking (so a provider handed one draws its tiles' refusals, never
 * a crash).
 */
type Bound = { key: string } & ({ header: string } | { refused: DashboardsError });

/**
 * Two independent 53-bit hashes of a text, as one short key: what every tile, list and drill key
 * carries in place of the context itself.
 */
function shortHash(text: string): string {
	let a = 0xde_ad_be_ef;
	let b = 0x41_c6_ce_57;
	for (let i = 0; i < text.length; i++) {
		const c = text.codePointAt(i) ?? 0;
		a = Math.imul(a ^ c, 2_654_435_761);
		b = Math.imul(b ^ c, 1_597_334_677);
	}
	a = Math.imul(a ^ (a >>> 16), 2_246_822_507) ^ Math.imul(b ^ (b >>> 13), 3_266_489_909);
	b = Math.imul(b ^ (b >>> 16), 2_246_822_507) ^ Math.imul(a ^ (a >>> 13), 3_266_489_909);
	const high = (4_294_967_296 * (2_097_151 & b) + (a >>> 0)).toString(36);
	const low = (4_294_967_296 * (2_097_151 & a) + (b >>> 0)).toString(36);
	return `${high}.${low}`;
}

/** The key a client keeps a context's answers by: equal content alike, short whatever its size. */
export function contextKeyFor(admitted: Json): string {
	const full = contextKeyOf(admitted);
	return `${full.slice(0, full.indexOf(":"))}:${shortHash(full)}`;
}

/** The client bound to a context; the refusal of one it cannot send. */
function bindingOf(picks: unknown): Bound | undefined {
	if (picks === undefined) return undefined;
	try {
		const admitted = admitJsonOrRefuse(picks);
		return { header: contextHeader(admitted), key: contextKeyFor(admitted) };
	} catch (error) {
		if (!(error instanceof DashboardsError)) throw error;
		return { refused: error, key: `refused:${error.code}` };
	}
}

/** The client, bound to a host's context (its header) or to none. */
function boundClient<S extends DashboardsServer>(
	options: ClientOptions,
	shared: Shared,
	context?: Bound,
): TypedClient<S> {
	const { base, doFetch, reader, spell, led } = shared;
	const header = context !== undefined && "header" in context ? context.header : undefined;
	const request = async (path: string, body: unknown, signal?: AbortSignal) => {
		if (context !== undefined && "refused" in context) throw context.refused;
		const url = `${base}${path}`;
		const init = requestInit(options, { body, signal, header });
		try {
			const response =
				context === undefined
					? await ask(doFetch, url, init, led)
					: await askDirect(doFetch, url, init);
			checkContract(response, options.schemas, url);
			// The handler's own 401 is its host's `viewer` finding no one: as signed out as a
			// viewer a sign-in layer turned away. Any other answer of its own ends the spell.
			if (response.status === 401) spell.signedOut();
			else spell.answered();
			return response;
		} catch (error) {
			if (signal?.aborted !== true && signedOut(error)) spell.signedOut();
			throw error;
		}
	};
	async function fetchJson(path: string, body?: unknown, signal?: AbortSignal): Promise<unknown> {
		const response = await request(path, body, signal);
		if (!response.ok) throw await failure(response);
		return response.json();
	}
	const typed = async (path: string, body?: unknown, signal?: AbortSignal) =>
		reader.any(path, await fetchJson(path, body, signal));
	/** One of the library's endpoints, its body from the contract, its answer read by `reader`. */
	const core: Core = async (path, ...args) => reader.answer(path, await fetchJson(path, ...args));
	const listNotes = async (dashboardId: string, signal?: AbortSignal) =>
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the notes plugin's own answer to /notes/list
		(await fetchJson("/notes/list", { dashboardId }, signal)) as { notes: readonly Note[] };
	/** A write the server refused as a conflict: the note there now, read once; any other failure throws. */
	const conflictOf = async (
		error: unknown,
		at: { dashboardId: string; place: NotePlace; signal: AbortSignal | undefined },
	) => {
		if (!(error instanceof DashboardsError) || error.code !== "NOTE_CONFLICT") throw error;
		// The refusal says only that the note changed: what it is now is read once, here.
		const key = noteKey(at.place.widgetId, at.place.at);
		const { notes } = await listNotes(at.dashboardId, at.signal);
		return { conflict: notes.find((n) => noteKey(n.widgetId, n.at) === key) ?? null };
	};
	return {
		call: typed,
		contextKey: context?.key ?? contextKeyOf(),
		withContext: (picks: unknown) => boundClient<S>(options, shared, bindingOf(picks)),
		tiles: (body, signal) =>
			streamed(() => request("/dashboards/tiles", body, signal), reader.line),
		open: (body) => openingOf(reader, (signal) => request("/dashboards/open", body, signal)),
		opened: (given) =>
			openingOf(reader, async () => {
				const response = await given;
				checkContract(response, options.schemas, response.url);
				return response;
			}),
		listNotes,
		saveNote: async (dashboardId, note, signal) => {
			try {
				// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the notes plugin's own answer to /notes/save
				return (await fetchJson("/notes/save", { dashboardId, ...note }, signal)) as {
					note: Note;
				};
			} catch (error) {
				return conflictOf(error, { dashboardId, place: note, signal });
			}
		},
		deleteNote: async (dashboardId, place, signal) => {
			try {
				// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the notes plugin's own answer to /notes/delete
				return (await fetchJson("/notes/delete", { dashboardId, ...place }, signal)) as {
					removed: Note | null;
				};
			} catch (error) {
				return conflictOf(error, { dashboardId, place, signal });
			}
		},
		...methods(core),
	};
}

/** A context as JSON, or the client's refusal of it (never coerced). */
function admitJsonOrRefuse(context: unknown) {
	try {
		return admitJson(context);
	} catch (error) {
		if (!(error instanceof ContextShapeError)) throw error;
		throw new DashboardsError(400, { code: error.code, message: error.message });
	}
}

/** One of the library's endpoints, by path, with its body from the contract. */
type Core = <P extends keyof CoreContract>(
	path: P,
	...args: BodyOf<P> extends undefined ? [] : [body: BodyOf<P>, signal?: AbortSignal]
) => Promise<CoreContract[P]["answer"]>;

/** The named methods, each one endpoint of the contract. */
function methods(
	core: Core,
): Omit<DashboardsClient, "tiles" | "open" | "opened" | "contextKey" | "withContext"> {
	return {
		meta: () => core("/meta"),
		schemas: () => core("/meta/schemas"),
		getDashboard: (dashboardId) => core("/dashboards/get", { dashboardId }),
		controlValues: (body) => core("/dashboards/control-values", body),
		records: (body) => core("/dashboards/records", body),
		slices: (body, signal) => core("/dashboards/slices", body, signal),
		drill: (body, signal) =>
			body.state.origin.kind === "query"
				? core("/query/drill", body, signal)
				: core("/dashboards/drill", body, signal),
		queryRun: (query, signal) => core("/query/run", { query }, signal),
		memberValues: (body) => core("/meta/values", body),
		startDraft: (dashboardId) => core("/dashboards/draft/start", { dashboardId }),
		newDashboard: (body) => core("/dashboards/new", body),
		applyDraft: (body) => core("/dashboards/draft/apply", body),
		undoDraft: (body) => core("/dashboards/draft/undo", body),
		draftSteps: (dashboardId) => core("/dashboards/draft/steps", { dashboardId }),
		previewDraft: (dashboardId) => core("/dashboards/draft/preview", { dashboardId }),
		rebaseDraft: (body) => core("/dashboards/draft/rebase", body),
		publishDraft: (body) => core("/dashboards/draft/publish", body),
		discardDraft: (body) => core("/dashboards/draft/discard", body),
		listDashboards: () => core("/dashboards/list"),
		versions: (dashboardId, before) =>
			core("/dashboards/versions", { dashboardId, ...(before === undefined ? {} : { before }) }),
		version: (body) => core("/dashboards/version", body),
		restore: (body) => core("/dashboards/restore", body),
		archive: (dashboardId) => core("/dashboards/archive", { dashboardId }),
	};
}

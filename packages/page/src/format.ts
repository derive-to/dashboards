import {
	type ApiError,
	type QueryAnswer,
	type Widget,
	writtenQuery,
} from "@derive-to/dashboards-core";

// The data page format, version 1: what the page holds and the names it holds it by. Both the
// browser bundle (which reads it) and the filling step (which writes it) take it from here.

/** The two elements that carry data. */
export const CHART = "dd-chart";
export const VALUE = "dd-value";

/** What each part inside an element is, by its `data-dd` attribute. */
export const PART = {
	widget: "widget",
	answer: "answer",
	fallback: "fallback",
	runtime: "runtime",
	/** Why a value has no number, in words beside its mark. */
	why: "why",
} as const;

/** What the filling step adds beside each answer: when, and the endpoint's origin. */
export type Filled = {
	/** When the answer was read, as an ISO instant. */
	filledAt: string;
	/** Where it was read from: an origin or a name, never a credential or a header. */
	endpoint: string;
	/** The names a reader knows the source and fields by, from `/meta`, by id. */
	labels?: Readonly<Record<string, string>>;
};

/** One named query's stored answer: what `/query/run` gave, or why it was refused. */
export type StoredAnswer = (QueryAnswer | { error: ApiError }) & Filled;

/** An element's answer script: one stored answer per named query of its widget. */
export type StoredAnswers = Readonly<Record<string, StoredAnswer>>;

/**
 * One element of a live page: a `<dd-chart>` or `<dd-value>` that holds no answer, which the
 * page asks its host for as it opens. Its widget is as the page has it, not yet checked.
 */
export type AskedElement = { id: string; tag: typeof CHART | typeof VALUE; widget: unknown };

/** What a live page asks: every element with no answer of its own, and the page's `lang`. */
export type PageQuestions = { lang?: string; elements: readonly AskedElement[] };

/**
 * One element's answer: what the filling step would have stored for it (a refusal as an
 * `error`, never thrown), and a value's text, written as the filling step writes it.
 */
export type PageAnswer = { answers: StoredAnswers; text?: string };

/** Each asked element's answer, by its id. */
export type PageAnswers = Readonly<Record<string, PageAnswer>>;

/**
 * How a live page asks its host: every element at once. The host answers as whoever is
 * reading (`answerPage` from `derive-dashboards/page/fill` does, from an `ask`).
 */
export type AnswerPage = (questions: PageQuestions) => Promise<PageAnswers>;

/** The `working` attribute: the "How this was worked out" block closed, open, or left out. */
export type Working = "closed" | "open" | "none";

export const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === "object" && value !== null && !Array.isArray(value);

/** Whether a stored answer was refused rather than answered. */
export const isRefused = (stored: StoredAnswer): stored is { error: ApiError } & Filled =>
	"error" in stored;

/** Whether a receipt has what the page itself reads of it: its sources and its calendar's zone. */
function isReceipt(value: unknown): boolean {
	if (!isRecord(value) || !Array.isArray(value["sources"])) return false;
	const calendar = value["calendar"];
	return isRecord(calendar) && typeof calendar["timezone"] === "string";
}

/**
 * Whether a value has the shape a stored answer has: an answer's rows, columns and receipt, or
 * an error's code and message; and when it was filled. The page wrote it, so this is a guard
 * against a hand edit, not a schema: the bundle carries no schema library. What a tile then
 * cannot draw, the tile says in its own error state.
 */
function isStoredAnswer(value: unknown): value is StoredAnswer {
	if (!isRecord(value) || typeof value["filledAt"] !== "string") return false;
	const error = value["error"];
	if (isRecord(error))
		return typeof error["code"] === "string" && typeof error["message"] === "string";
	return (
		Array.isArray(value["rows"]) && Array.isArray(value["columns"]) && isReceipt(value["receipt"])
	);
}

/** Whether a value is an answer script's content: a stored answer for each name. */
export function isStoredAnswers(value: unknown): value is StoredAnswers {
	return isRecord(value) && Object.values(value).every((v) => isStoredAnswer(v));
}

/** Whether a value is one element's live answer: stored answers, and text where it has any. */
export function isPageAnswer(value: unknown): value is PageAnswer {
	if (!isRecord(value) || !isStoredAnswers(value["answers"])) return false;
	return value["text"] === undefined || typeof value["text"] === "string";
}

/**
 * Whether a value has a widget's outline: a kind, a title and its queries. The filling step
 * checks a widget fully against the schema `widget.add` uses; a page reaches the bundle only
 * after that, so the bundle checks no more than it reads.
 */
export function isWidget(value: unknown): value is Widget {
	return (
		isRecord(value) &&
		typeof value["kind"] === "string" &&
		typeof value["title"] === "string" &&
		isRecord(value["queries"])
	);
}

/**
 * The widget a page holds, to draw: each query read as the filling step read it (`writtenQuery`),
 * so one written without its kind or its ids is drawn as the query that was checked and answered.
 * None for a value without a widget's outline.
 */
export function widgetOf(value: unknown): Widget | undefined {
	if (!isWidget(value)) return undefined;
	const queries = Object.entries(value.queries).map(([name, query]) => [name, writtenQuery(query)]);
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the filling step held each query, read this way, to the stored shape
	return { ...value, queries: Object.fromEntries(queries) as Widget["queries"] };
}

/**
 * A page's `lang` as the language its numbers and dates are written in: none where the page
 * has none, or has one that is no language tag (`en_US`), which no number can be written in.
 * The reader's own language is used then.
 */
export function localeOf(lang: string | null | undefined): string | undefined {
	if (lang === undefined || lang === null || lang.trim() === "") return undefined;
	try {
		Intl.getCanonicalLocales(lang);
		return lang;
	} catch {
		return undefined;
	}
}

/** The `working` attribute as one of its three values; closed when absent or unknown. */
export const workingOf = (attribute: string | null): Working =>
	attribute === "open" || attribute === "none" ? attribute : "closed";

/**
 * JSON for inside a script element: nothing in it can end the element or read as markup, and
 * the two line separators JavaScript once refused are escaped too. `JSON.parse` reads it back
 * as the same value.
 */
export function scriptJson(value: unknown): string {
	return JSON.stringify(value)
		.replaceAll("<", "\\u003c")
		.replaceAll(">", "\\u003e")
		.replaceAll("&", "\\u0026")
		.replaceAll(" ", "\\u2028")
		.replaceAll(" ", "\\u2029");
}

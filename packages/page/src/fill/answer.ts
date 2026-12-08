import type { QueryAnswer } from "@derive-to/dashboards-core";
import {
	type AskedElement,
	CHART,
	type Filled,
	isRecord,
	localeOf,
	type PageAnswer,
	type PageAnswers,
	type StoredAnswer,
	VALUE,
} from "../format";
import type { Ask } from "./ask";
import { type Checked, checkElement } from "./check";
import { shownEndpoint } from "./fill";
import type { DataElement } from "./html";
import { type PageIssue, refuses } from "./issues";
import { labelsFor, readLabels, runAll } from "./run";
import { NO_VALUE, valueWords } from "./write";

/** The most elements one call answers: more than a page a person reads holds. */
const MOST = 200;

/** The most queries one call runs, over all its elements: eight calls to the endpoint. */
const MOST_QUERIES = 400;

export type AnswerOptions = {
	/** When the answers were read; now by default. */
	now?: Date;
	/** Where they are read from, as the page says it: see `FillOptions.endpoint`. */
	endpoint?: string;
};

const SHAPE =
	"A page asks with { elements }: each an id, a tag (dd-chart or dd-value) and its widget.";

const isAsked = (value: unknown): value is AskedElement =>
	isRecord(value) &&
	typeof value["id"] === "string" &&
	(value["tag"] === CHART || value["tag"] === VALUE);

/** What a page asked, read: its elements, the first of each id, and the language it writes in. */
function read(questions: unknown): { elements: AskedElement[]; locale: string | undefined } {
	const elements = isRecord(questions) ? questions["elements"] : undefined;
	if (!Array.isArray(elements) || !elements.every((e): e is AskedElement => isAsked(e)))
		throw new TypeError(SHAPE);
	if (elements.length > MOST)
		throw new RangeError(
			`A page asks for at most ${String(MOST)} elements at once; this one asked for ${String(elements.length)}.`,
		);
	const lang = isRecord(questions) ? questions["lang"] : undefined;
	const byId = new Map<string, AskedElement>();
	for (const asked of elements) if (!byId.has(asked.id)) byId.set(asked.id, asked);
	return {
		elements: [...byId.values()],
		locale: typeof lang === "string" ? localeOf(lang) : undefined,
	};
}

/**
 * An asked element as the page element it came from, for the check a page's elements get. It
 * has one widget script of the right type by construction; its id, its widget and its kind are
 * what is checked.
 */
function asElement(asked: AskedElement): DataElement {
	const nowhere = { start: 0, end: 0 };
	const text = JSON.stringify(asked.widget ?? null);
	return {
		tag: asked.tag,
		id: asked.id,
		attributes: {},
		line: 0,
		open: 0,
		inner: nowhere,
		widgets: [{ span: nowhere, type: "application/json", text }],
		answer: undefined,
		fallback: undefined,
	};
}

/** What is stored for a query that gave no answer: why, as the endpoint or the check said it. */
const refused = (issue: Pick<PageIssue, "code" | "message">, filled: Filled): StoredAnswer => ({
	error: { code: issue.code, message: issue.message },
	...filled,
});

/** An element that did not pass its check: its first error in its answer's place. */
function unchecked(asked: AskedElement, issues: readonly PageIssue[], filled: Filled): PageAnswer {
	const first = issues.find((i) => i.severity === "error") ?? {
		code: "WIDGET_MISSING",
		message: "This element's widget could not be read.",
	};
	const answers = { main: refused(first, filled) };
	return asked.tag === VALUE ? { answers, text: NO_VALUE } : { answers };
}

type Ran = {
	answers: ReadonlyMap<string, QueryAnswer>;
	/** Each query of the element that was refused, by its name. */
	refusals: ReadonlyMap<string, PageIssue>;
	labels: ReadonlyMap<string, string>;
};

/** A checked element's answer: each query's, or its refusal; and a value's words. */
function answered(c: Checked, ran: Ran, at: { filled: Filled; locale: string | undefined }) {
	const none = { code: "ANSWER_MISSING", message: "No answer came for this query." };
	const answers = Object.fromEntries(
		c.queries.map(({ name }): [string, StoredAnswer] => {
			const answer = ran.answers.get(name);
			return [
				name,
				answer === undefined
					? refused(ran.refusals.get(name) ?? none, at.filled)
					: { ...answer, ...at.filled, labels: labelsFor(answer, ran.labels) },
			];
		}),
	);
	const main = answers["main"];
	return c.element.tag === VALUE && main !== undefined
		? { answers, text: valueWords(c.widget, main, { locale: at.locale }) }
		: { answers };
}

/** Each refused query of each element: by the element's label, then by the query's name. */
function refusalsOf(issues: readonly PageIssue[]): Map<string, Map<string, PageIssue>> {
	const byLabel = new Map<string, Map<string, PageIssue>>();
	for (const issue of issues) {
		const own = byLabel.get(issue.id) ?? new Map<string, PageIssue>();
		own.set(String(issue.path[1] ?? ""), issue);
		byLabel.set(issue.id, own);
	}
	return byLabel;
}

/**
 * A live page's answers: what `fillPage` would store for each element asked, read now, for a
 * page that holds no answers and asks as it opens (`defineDataPage({ live })`). `ask` is one
 * call to the dashboards endpoint as whoever is reading, so each reader gets what they may
 * read. Each widget gets the check a page's widgets get; one that fails, and a query the
 * endpoint refuses, comes back as that element's `error`, which its tile says: one element's
 * failure is never another's. What was asked is read as it comes from a page, untrusted: a
 * question of another shape, more than 200 elements at once, or more than 400 queries over
 * them all, throws before the endpoint is asked anything.
 */
export async function answerPage(
	questions: unknown,
	ask: Ask,
	options: AnswerOptions = {},
): Promise<PageAnswers> {
	const { elements, locale } = read(questions);
	const filled: Filled = {
		filledAt: (options.now ?? new Date()).toISOString(),
		endpoint: shownEndpoint(options.endpoint),
	};
	const each = elements.map((asked) => ({ asked, ...checkElement(asElement(asked), new Set()) }));
	const passed = each.flatMap((e) =>
		e.checked === undefined || refuses(e.issues) ? [] : [e.checked],
	);
	if (passed.length === 0)
		return Object.fromEntries(each.map((e) => [e.asked.id, unchecked(e.asked, e.issues, filled)]));
	const queries = passed.reduce((count, c) => count + c.queries.length, 0);
	if (queries > MOST_QUERIES)
		throw new RangeError(
			`A page asks at most ${String(MOST_QUERIES)} queries at once; this one asked ${String(queries)}.`,
		);
	const [ran, named] = await Promise.all([runAll(ask, passed), readLabels(ask)]);
	const refusals = refusalsOf(ran.issues);
	const byId = new Map(
		passed.map((c, at) => [
			c.label,
			answered(
				c,
				{
					answers: ran.answers[at] ?? new Map(),
					refusals: refusals.get(c.label) ?? new Map(),
					labels: named.labels,
				},
				{ filled, locale },
			),
		]),
	);
	return Object.fromEntries(
		each.map((e) => [e.asked.id, byId.get(e.asked.id) ?? unchecked(e.asked, e.issues, filled)]),
	);
}

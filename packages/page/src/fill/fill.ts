import type { QueryAnswer, Widget } from "@derive-to/dashboards-core";
import { CHART, type StoredAnswer, type StoredAnswers } from "../format";
import type { Ask } from "./ask";
import { type Checked, checkMap } from "./check";
import { type DataElement, readPage } from "./html";
import { type PageIssue, refuses } from "./issues";
import { type Answers, labelsFor, readLabels, runAll } from "./run";
import { LIBRARY, type Library, type RuntimeMode, runtimeEdits, runtimeKept } from "./runtime";
import { type Edit, splice } from "./splice";
import { answerScript, fallback, valueText, type Writing } from "./write";

export type FillOptions = {
	/** When the answers were read; now by default. */
	now?: Date;
	/**
	 * Where the page loads its script from: the CDN (the default), written into the page, or
	 * `none`, for a page whose host loads the script itself and which carries no tag of its own.
	 */
	runtime?: RuntimeMode;
	/**
	 * Where the answers are read from, as the page says it: an endpoint's URL (only its origin
	 * is kept, never a credential, a path's secret or a header) or a name of the host's own.
	 */
	endpoint?: string;
};

export type FillResult = {
	/** The filled page; the page as given when any issue is an error. */
	html: string;
	issues: PageIssue[];
	/** How many charts and values were filled: none when the page was refused. */
	charts: number;
	values: number;
};

/** An address's origin, where it has one: an http or https URL's. */
function originOf(address: string): string | undefined {
	if (!URL.canParse(address)) return undefined;
	const { origin } = new URL(address);
	return origin === "null" ? undefined : origin;
}

/**
 * What a page says it read from: a URL's origin, or the name it was given. An address written
 * without its scheme is still an address: its host is said, never its path or what follows it,
 * which may hold a key.
 */
export function shownEndpoint(endpoint: string | undefined): string {
	const name = endpoint?.trim() ?? "";
	if (name === "") return "this server";
	const bare = /\s/u.test(name) ? undefined : originOf(`https://${name}`);
	return originOf(name) ?? bare?.slice("https://".length) ?? name;
}

/** The edits that put a chart's answer script and fallback in, where any were before. */
function chartEdits(e: DataElement, widget: Widget, stored: StoredAnswers, w: Writing): Edit[] {
	const after = e.widgets[0]?.span.end ?? 0;
	const main = stored["main"];
	const answer = answerScript(stored);
	const figure = main === undefined ? "" : fallback(widget, main, w);
	const here = { start: after, end: after };
	if (e.answer !== undefined && e.fallback !== undefined)
		return [
			{ span: e.answer.span, text: answer },
			{ span: e.fallback, text: figure },
		];
	if (e.answer !== undefined) return [{ span: e.answer.span, text: `${answer}${figure}` }];
	if (e.fallback !== undefined)
		return [
			{ span: here, text: answer },
			{ span: e.fallback, text: figure },
		];
	return [{ span: here, text: `${answer}${figure}` }];
}

/** The edit that writes a value's answer script and text after its widget, in place of what was there. */
function valueEdit(e: DataElement, widget: Widget, stored: StoredAnswers, w: Writing): Edit {
	const start = e.widgets[0]?.span.end ?? 0;
	const main = stored["main"];
	const text = main === undefined ? "" : valueText(widget, main, w);
	return { span: { start, end: e.inner?.end ?? start }, text: `${answerScript(stored)}${text}` };
}

/** Each element's stored answers: what each query answered, and when and where it was read. */
function storedOf(
	answers: ReadonlyMap<string, QueryAnswer>,
	filled: { filledAt: string; endpoint: string },
	labels: ReadonlyMap<string, string>,
): StoredAnswers {
	return Object.fromEntries(
		[...answers].map(([name, answer]): [string, StoredAnswer] => [
			name,
			{ ...answer, ...filled, labels: labelsFor(answer, labels) },
		]),
	);
}

/** Every edit a filled page needs: each element's, then the runtime script's. */
function editsOf(
	checked: readonly Checked[],
	answers: Answers,
	stored: (answers: ReadonlyMap<string, QueryAnswer>) => StoredAnswers,
	w: Writing,
): Edit[] {
	return checked.flatMap((c, at) => {
		const own = stored(answers[at] ?? new Map());
		return c.element.tag === CHART
			? chartEdits(c.element, c.widget, own, w)
			: [valueEdit(c.element, c.widget, own, w)];
	});
}

/** `fillPage` with the library it reads its version and page script from given. */
export async function fillWith(
	html: string,
	ask: Ask,
	options: FillOptions,
	library: Library,
): Promise<FillResult> {
	const map = readPage(html);
	const refused = (issues: PageIssue[]) => ({ html, issues, charts: 0, values: 0 });
	const { checked, issues } = await checkMap(map, ask);
	if (refuses(issues)) return refused(issues);
	// A page with nothing to draw is given back as it is: no answers, and no script to draw them.
	if (checked.length === 0) return { html, issues, charts: 0, values: 0 };
	const ran = await runAll(ask, checked);
	const named = await readLabels(ask);
	const all = [...issues, ...ran.issues, ...named.issues];
	if (refuses(all)) return refused(all);
	const filled = {
		filledAt: (options.now ?? new Date()).toISOString(),
		endpoint: shownEndpoint(options.endpoint),
	};
	const mode = options.runtime ?? "cdn";
	const wanted = {
		mode,
		version: await library.version(),
		script: mode === "inline" ? await library.script() : "",
	};
	const edits = [
		...editsOf(checked, ran.answers, (a) => storedOf(a, filled, named.labels), {
			locale: map.lang,
		}),
		...runtimeEdits(map.runtime, map.runtimeAt, wanted),
	];
	const charts = checked.filter((c) => c.element.tag === CHART).length;
	return {
		html: splice(html, edits),
		issues: [...all, ...runtimeKept(map.runtime, wanted)],
		charts,
		values: checked.length - charts,
	};
}

/**
 * A page checked, every query run (`/query/batch`), and the answers written in: each element's
 * answer script, a chart's fallback and a value's text, and the runtime script tag. Nothing
 * else in the file changes. When any issue is an error, the page comes back as it was, with
 * the issues: a page is never half filled.
 */
export function fillPage(html: string, ask: Ask, options: FillOptions = {}): Promise<FillResult> {
	return fillWith(html, ask, options, LIBRARY);
}

/** A page with every answer taken out again: answer scripts, fallbacks, values' text and the runtime tag. */
export function unfillPage(html: string): string {
	const map = readPage(html);
	const edits = map.elements.flatMap((e): Edit[] => {
		if (e.tag === CHART)
			return [e.answer?.span, e.fallback].flatMap((span) =>
				span === undefined ? [] : [{ span, text: "" }],
			);
		const start = e.widgets[0]?.span.end;
		return start === undefined || e.inner === undefined
			? []
			: [{ span: { start, end: e.inner.end }, text: "" }];
	});
	const runtime = map.runtime === undefined ? [] : [{ span: map.runtime.span, text: "" }];
	return splice(html, [...edits, ...runtime]);
}

import {
	displayOf,
	documentDisplayIssues,
	emptyDoc,
	type Issue,
	LIBRARY_WIDGET_KINDS,
	toWire,
	type Widget,
	type WireQuery,
} from "@derive-to/dashboards-core";
import { parseCommands, parseWireQuery } from "@derive-to/dashboards-core/schema";
import { CHART, isRecord, localeOf, VALUE } from "../format";
import { type Ask, refusalOf } from "./ask";
import { type DataElement, type PageMap, readPage } from "./html";
import type { PageIssue } from "./issues";

/** An element whose widget passed: the widget as the schema read it, and each query to run. */
export type Checked = {
	element: DataElement;
	/** How issues name it: its id, else its tag and line. */
	label: string;
	widget: Widget;
	queries: readonly { name: string; wire: WireQuery }[];
};

const WORKING = new Set(["closed", "open", "none"]);
/** The most elements whose queries are asked about at once (`/query/validate`). */
const AT_ONCE = 8;
/** The kinds the page script draws: the library's own. A host's own kind has no renderer on a page. */
const KINDS: readonly string[] = LIBRARY_WIDGET_KINDS;
/** The type that makes a script data: a browser does not run it. */
const JSON_TYPE = "application/json";
/** What a later version of `<dd-value>` will read, which this one refuses rather than ignores. */
const LATER_VALUE = ["of", "entry", "row"];

const labelOf = (e: DataElement) =>
	e.id === undefined || e.id === "" ? `${e.tag} on line ${String(e.line)}` : e.id;

const error = (id: string, code: string, message: string, path: PageIssue["path"] = []) =>
	({ id, path, code, message, severity: "error" }) satisfies PageIssue;

/** The ids more than one element of a page has. */
function repeated(ids: readonly string[]): ReadonlySet<string> {
	const seen = new Set<string>();
	const twice = new Set<string>();
	for (const id of ids) (seen.has(id) ? twice : seen).add(id);
	return twice;
}

/** What is wrong with an element's shape: its id (`twice`: the ids the page repeats), its end tag, its one widget script. */
function shapeIssues(e: DataElement, twice: ReadonlySet<string>): PageIssue[] {
	const id = labelOf(e);
	const issues: PageIssue[] = [];
	if (e.id === undefined || e.id.trim() === "")
		issues.push(error(id, "ID_MISSING", `A ${e.tag} needs an id that never changes.`));
	else if (/\s/u.test(e.id)) issues.push(error(id, "ID_INVALID", "An id has no spaces in it."));
	else if (twice.has(e.id))
		issues.push(error(id, "ID_DUPLICATE", `The id "${e.id}" is on more than one element.`));
	if (e.inner === undefined)
		issues.push(error(id, "END_TAG_MISSING", `The ${e.tag} has no </${e.tag}>.`));
	if (e.widgets.length !== 1)
		issues.push(
			error(
				id,
				"WIDGET_MISSING",
				`A ${e.tag} holds exactly one <script type="application/json" data-dd="widget">; it has ${String(e.widgets.length)}.`,
			),
		);
	if (e.widgets.some((script) => script.type?.trim().toLowerCase() !== JSON_TYPE))
		issues.push(
			error(
				id,
				"WIDGET_TYPE",
				`The widget script needs type="${JSON_TYPE}": without it a browser runs it as a program.`,
			),
		);
	return issues;
}

/** What is wrong with an element's attributes: values the format does not have. */
function attributeIssues(e: DataElement): PageIssue[] {
	const id = labelOf(e);
	const working = e.attributes["working"];
	const issues: PageIssue[] = [];
	if (e.tag === CHART && working !== undefined && !WORKING.has(working))
		issues.push({
			...error(id, "WORKING_INVALID", `working is closed, open or none, not "${working}".`),
			severity: "warning",
		});
	for (const name of LATER_VALUE.filter((n) => e.tag === VALUE && n in e.attributes))
		issues.push(
			error(
				id,
				"VALUE_ATTRIBUTE",
				`A dd-value has no "${name}" in version 1: give it a number widget of its own.`,
			),
		);
	return issues;
}

/** A widget script's JSON, or why it does not read. */
function jsonOf(text: string): { value: unknown } | { problem: string } {
	try {
		return { value: JSON.parse(text) };
	} catch (problem) {
		return { problem: problem instanceof Error ? problem.message : String(problem) };
	}
}

/** The widget, checked by the schema a draft's `widget.add` uses, or its issues by their path. */
function widgetOf(e: DataElement, text: string): { widget?: Widget; issues: PageIssue[] } {
	const id = labelOf(e);
	const read = jsonOf(text);
	if ("problem" in read) return { issues: [error(id, "WIDGET_JSON", read.problem)] };
	const at = { x: 0, y: 0, w: 1, h: 1 };
	const command = { commandId: "page", type: "widget.add", tab: "page", id: "page", at };
	const parsed = parseCommands([{ ...command, widget: read.value }]);
	if (!parsed.ok)
		return {
			issues: parsed.issues.map((i) => error(id, i.code, i.message, i.path.slice(2))),
		};
	const added = parsed.commands[0];
	const widget = added?.type === "widget.add" ? added.widget : undefined;
	if (widget === undefined) return { issues: [] };
	const kind = kindIssues(e, widget);
	const issues =
		kind.length > 0 ? kind : displayIssues(widget).map((i) => error(id, i.code, i.message, i.path));
	return issues.length > 0 ? { issues } : { widget, issues: [] };
}

/** What is wrong with a widget's kind: a value's is a number, and any is one the page script draws. */
function kindIssues(e: DataElement, widget: Widget): PageIssue[] {
	const id = labelOf(e);
	if (e.tag === VALUE && widget.kind !== "number")
		return [
			error(id, "VALUE_NOT_NUMBER", `A dd-value's widget is a number, not a ${widget.kind}.`, [
				"kind",
			]),
		];
	if (widget.kind === "list" && displayOf("list", widget.display).records === true)
		return [
			error(
				id,
				"RECORDS_ON_PAGE",
				"A list of its records reads them as the page opens, and a data page reads nothing. Group the list (a dimension) or make it a table.",
				["display", "records"],
			),
		];
	if (KINDS.includes(widget.kind)) return [];
	return [
		error(
			id,
			"KIND_UNKNOWN",
			`The page script draws no "${widget.kind}". Its kinds are: ${KINDS.join(", ")}.`,
			["kind"],
		),
	];
}

/**
 * What is wrong with a widget's options, by the check a code dashboard's get at start: an
 * option of the wrong type, one its kind does not take, and one that names a value its query
 * does not have. A tile ignores each of those and draws something else, which a page would
 * print as the answer.
 */
function displayIssues(widget: Widget): Issue[] {
	const alone = { ...emptyDoc(""), widgets: { page: widget } };
	return documentDisplayIssues(alone).map((i) => ({ ...i, path: i.path.slice(2) }));
}

/**
 * A stored query in the form that runs, or what is wrong with it: one that does not resolve,
 * and one the endpoint's own check of a query from outside refuses. The endpoint refuses a
 * whole call for a query of the wrong shape, so one such query would cost every element asked
 * for beside it its answer: it is found here, and never sent.
 */
function wireOf(stored: Widget["queries"][string]): { wire: WireQuery } | { issues: Issue[] } {
	try {
		const { wire } = toWire(stored);
		const parsed = parseWireQuery(wire);
		if (parsed.ok) return { wire };
		// Said as the endpoint says it of a query it is asked to validate: where, then what.
		return {
			issues: parsed.issues.map((i) => ({
				...i,
				path: [],
				message: i.path.length === 0 ? i.message : `query.${i.path.join(".")}: ${i.message}`,
			})),
		};
	} catch (problem) {
		const message = problem instanceof Error ? problem.message : String(problem);
		return { issues: [{ code: "QUERY_INVALID", message, path: [] }] };
	}
}

/** Each named query of a widget in the form that runs, or why one does not. */
function wiresOf(label: string, widget: Widget) {
	const queries: { name: string; wire: WireQuery }[] = [];
	const issues: PageIssue[] = [];
	for (const [name, stored] of Object.entries(widget.queries)) {
		const read = wireOf(stored);
		if ("wire" in read) queries.push({ name, wire: read.wire });
		else
			issues.push(
				...read.issues.map((i) => error(label, i.code, i.message, ["queries", name, ...i.path])),
			);
	}
	return { queries, issues };
}

/** What is said of an answer to `/query/validate` that is no list of issues. */
const NO_ISSUES = [
	"VALIDATE_INVALID",
	"/query/validate did not answer with a list of issues. Check that the call reaches the dashboards handler.",
] as const;

const isIssues = (value: unknown): value is { issues: readonly Issue[] } =>
	isRecord(value) && Array.isArray(value["issues"]);

/** What the endpoint says of one query: each reference that does not resolve, and its suggestion. */
async function validated(ask: Ask, checked: Checked): Promise<PageIssue[]> {
	const each = await Promise.all(
		checked.queries.map(async ({ name, wire }) => {
			try {
				const answer = await ask("/query/validate", { query: wire });
				// An answer of another shape is no pass: something else answered the call.
				if (!isIssues(answer)) return [error(checked.label, ...NO_ISSUES, ["queries", name])];
				return answer.issues.map((i) =>
					error(checked.label, i.code, i.message, ["queries", name, ...i.path]),
				);
			} catch (refused) {
				const { code, message } = refusalOf(refused);
				return [error(checked.label, code, message, ["queries", name])];
			}
		}),
	);
	return each.flat();
}

/** One element checked on its own: its shape, its attributes, its widget and its queries' form. */
export function checkElement(e: DataElement, twice: ReadonlySet<string>) {
	const label = labelOf(e);
	const own = [...shapeIssues(e, twice), ...attributeIssues(e)];
	const script = e.widgets[0];
	if (e.widgets.length !== 1 || script === undefined) return { issues: own };
	const { widget, issues } = widgetOf(e, script.text);
	if (widget === undefined) return { issues: [...own, ...issues] };
	const wires = wiresOf(label, widget);
	const checked: Checked = { element: e, label, widget, queries: wires.queries };
	return { checked, issues: [...own, ...issues, ...wires.issues] };
}

/** What is wrong with the page's own `lang`: the filling step writes every number and date in it. */
function langIssues(lang: string | undefined): PageIssue[] {
	if (lang === undefined || lang.trim() === "" || localeOf(lang) !== undefined) return [];
	return [
		error(
			"page",
			"LANG_INVALID",
			`The page's lang "${lang}" is not a language tag, such as en-US: numbers and dates are written in it.`,
		),
	];
}

/** A page's issues, and the elements that passed with what each runs: runs nothing. */
export async function checkMap(map: PageMap, ask: Ask) {
	const twice = repeated(map.ids);
	const each = map.elements.map((e) => checkElement(e, twice));
	const checked = each.flatMap((c) => (c.checked === undefined ? [] : [c.checked]));
	const asked: PageIssue[][] = [];
	for (let i = 0; i < checked.length; i += AT_ONCE)
		asked.push(
			// oxlint-disable-next-line eslint/no-await-in-loop -- a few at a time, so a long page does not send the endpoint every query at once
			...(await Promise.all(checked.slice(i, i + AT_ONCE).map((c) => validated(ask, c)))),
		);
	const issues = [...langIssues(map.lang), ...each.flatMap((c) => c.issues), ...asked.flat()];
	return { checked, issues };
}

/**
 * A page checked: its `lang`, where it has one, is a language tag. And every `<dd-chart>` and
 * `<dd-value>` of it: each has an id, unique on the page;
 * each holds one widget, in a script a browser does not run, which passes the schema a draft's
 * `widget.add` uses; its kind is one the page script draws and its options are ones its kind
 * takes; a value's is a number; each query passes the endpoint's `/query/validate`, which names
 * each reference that does not resolve and what it most likely meant. It runs no query.
 */
export async function checkPage(html: string, ask: Ask): Promise<PageIssue[]> {
	return (await checkMap(readPage(html), ask)).issues;
}

import type { Doc, Widget } from "../document/types";
import type { Issue } from "../types/primitives";
import { canonical } from "../value/canonical";
import { isKitKind } from "./library";
import { readOptions } from "./options";
import { type Kinds, queryNameHint } from "./registry";
import type { WidgetKind } from "./types";

/**
 * What an edit made of a widget that its kind does not take. Only what the edit changed is
 * checked, so a widget saved before its kind asked for this, or of a kind this server does not
 * know, can always be moved, renamed, copied and removed. Checked where an edit arrives, never
 * in the reducer: a draft's own commands always replay.
 */

const same = (a: unknown, b: unknown) => canonical(a ?? null) === canonical(b ?? null);

/** Whether a widget may be without a title: a kind says so, and one no one here knows is held to it. */
const mayBeUntitled = (kind: WidgetKind | undefined) => kind?.title === "optional";

function titleIssues(at: Edited): Issue[] {
	const { before, after, kind, path } = at;
	const emptied =
		after.title === "" && (before === undefined ? hostKind(kind) : before.title !== "");
	if (!emptied || mayBeUntitled(kind)) return [];
	return [{ code: "TITLE_EMPTY", message: "A widget needs a title.", path: [...path, "title"] }];
}

/** A kind the host defined: the library checks its own options, and drew them before kinds were checked. */
const hostKind = (kind: WidgetKind | undefined): kind is WidgetKind =>
	kind !== undefined && !isKitKind(kind.name);

/** The queries a widget must have and has not. One of a kind not known here runs "main", as it always did. */
function missingQueries({ before, after, kind, path }: Edited): Issue[] {
	const asked = kind === undefined ? { main: "required" } : kind.queries;
	const changed =
		before === undefined ||
		before.kind !== after.kind ||
		Object.keys(before.queries).some((name) => !Object.hasOwn(after.queries, name));
	if (!changed) return [];
	return Object.entries(asked)
		.filter(([name, need]) => need === "required" && !Object.hasOwn(after.queries, name))
		.map(([name]) => ({
			code: "KIND_QUERY_MISSING",
			message: `A ${after.kind} needs a query named "${name}".`,
			path: [...path, "queries", name],
		}));
}

/** The queries a widget was given that its kind does not ask: they would never be read. */
function unasked({ before, after, kind, path }: Edited): Issue[] {
	if (!hostKind(kind)) return [];
	const had = before?.kind === after.kind ? before.queries : {};
	return Object.keys(after.queries)
		.filter((name) => !Object.hasOwn(kind.queries, name) && !Object.hasOwn(had, name))
		.map((name) => ({
			code: "KIND_QUERY_UNKNOWN",
			message: `A ${kind.name} has no query "${name}". ${queryNameHint(kind, name)}`,
			path: [...path, "queries", name],
		}));
}

/** What is wrong with the options an edit changed. A problem that was there before it is not the edit's. */
function optionIssues({ before, after, kind, path }: Edited): Issue[] {
	if (!hostKind(kind)) return [];
	const kept = before?.kind === after.kind;
	if (kept && same(before.display, after.display)) return [];
	const at = [...path, "display"];
	const read = readOptions(kind, after.display, at);
	if (read.ok) return [];
	const old = kept ? readOptions(kind, before.display, at) : undefined;
	const known = new Set(old === undefined || old.ok ? [] : old.issues.map((i) => canonical(i)));
	return read.issues.filter((issue) => !known.has(canonical(issue)));
}

type Edited = {
	before: Widget | undefined;
	after: Widget;
	kind: WidgetKind | undefined;
	path: Issue["path"];
};

/** Everything an edit from `before` to `after` did that a widget's kind refuses, each at its path. */
export function editedKindIssues(before: Doc, after: Doc, kinds: Kinds): Issue[] {
	return Object.entries(after.widgets).flatMap(([id, widget]) => {
		const old = Object.hasOwn(before.widgets, id) ? before.widgets[id] : undefined;
		if (old === widget) return [];
		const edited = {
			before: old,
			after: widget,
			kind: kinds.get(widget.kind),
			path: ["widgets", id],
		};
		return [titleIssues, missingQueries, unasked, optionIssues].flatMap((check) => check(edited));
	});
}

/** What a whole document's widgets of a host's own kinds hold that those refuse: a code dashboard's at start. */
export function documentKindIssues(doc: Doc, kinds: Kinds): Issue[] {
	const own = Object.entries(doc.widgets).filter(([, widget]) => hostKind(kinds.get(widget.kind)));
	const none = { ...doc, widgets: {} };
	return editedKindIssues(none, { ...doc, widgets: Object.fromEntries(own) }, kinds);
}

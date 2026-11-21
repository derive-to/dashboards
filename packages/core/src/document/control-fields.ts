import { parseMemberId, resolveDimension } from "../model/member";
import type { Model } from "../model/types";
import type { Control } from "../query/types";
import type { Issue } from "../types/primitives";

// A filter control names a field of the model (`member`), and may name the same field on
// other sources (`also`), so one control reaches the tiles of each. A name that could never
// apply is a mistake to fix where the dashboard is written: a filter that silently narrows
// nothing reads as a dashboard that ignores its viewer.

type Filter = Extract<Control, { kind: "filter" }>;
type Named = { id: string; path: Issue["path"] };

/** The source and kind of a field the model has; none for a name that is not one. */
function fieldOf(model: Model, id: string) {
	const ref = parseMemberId(id);
	const found = ref === undefined ? undefined : resolveDimension(model, ref.source, id);
	return found === undefined || ref === undefined
		? undefined
		: { source: ref.source, kind: found.dimension.kind };
}

const issue = (path: Issue["path"], message: string): Issue => ({
	code: "CONTROL_FIELD",
	message,
	path,
});

/** What is wrong with one more field of a control, given the fields named before it. */
function alsoIssue(model: Model, named: Named, before: readonly string[]): Issue | undefined {
	const [first = ""] = before;
	const field = fieldOf(model, named.id);
	if (field === undefined) return issue(named.path, `"${named.id}" is not a field of the model.`);
	const covers = before.find((id) => fieldOf(model, id)?.source === field.source);
	if (covers !== undefined)
		return issue(
			named.path,
			`"${named.id}" is on "${field.source}", which "${covers}" already covers: a tile on "${field.source}" would never use it.`,
		);
	const kind = fieldOf(model, first)?.kind;
	if (kind === undefined || kind === field.kind) return undefined;
	return issue(
		named.path,
		`"${named.id}" is a ${field.kind}, and "${first}" is a ${kind}: one pick cannot narrow both.`,
	);
}

/** What is wrong with one filter control's fields, at `path`. */
function filterIssues(model: Model, control: Filter, path: Issue["path"]): Issue[] {
	const own =
		fieldOf(model, control.member) === undefined
			? [issue([...path, "member"], `"${control.member}" is not a field of the model.`)]
			: [];
	const more = (control.also ?? []).flatMap((id, at) => {
		const before = [control.member, ...(control.also ?? []).slice(0, at)];
		const found = alsoIssue(model, { id, path: [...path, "also", at] }, before);
		return found === undefined ? [] : [found];
	});
	return [...own, ...more];
}

/**
 * What is wrong with a dashboard's filter controls against the model, each at its place in
 * `controls`: a field the model does not have; a second field on a source one of the control's
 * fields already covers, which no tile would ever use; and a field of another kind than the
 * control's own, which one pick cannot narrow.
 */
export function controlFieldIssues(controls: readonly Control[], model: Model): Issue[] {
	return controls.flatMap((control, at) =>
		control.kind === "filter" ? filterIssues(model, control, [at]) : [],
	);
}

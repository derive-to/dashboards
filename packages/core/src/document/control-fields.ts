import {
	type DimensionValueType,
	dimensionValueType,
	parseMemberId,
	resolveDimension,
	sourceOf,
} from "../model/member";
import type { Model } from "../model/types";
import { didYouMean } from "../model/validate/fields";
import type { Offer } from "../query/closure";
import type { Control } from "../query/types";
import type { Issue } from "../types/primitives";

// A filter control names a field of the model (`member`), and may name the same field on
// other sources (`also`), so one control reaches the tiles of each. A name that could never
// apply is a mistake to fix where the dashboard is written: a filter that silently narrows
// nothing reads as a dashboard that ignores its viewer.

type Filter = Extract<Control, { kind: "filter" }>;
type Named = { id: string; path: Issue["path"] };
type Field = { source: string; type: DimensionValueType };

/** The source and value type of a field the model has; none for a name that is not one. */
function fieldOf(model: Model, id: string): Field | undefined {
	const source = parseMemberId(id)?.source;
	const found = source === undefined ? undefined : resolveDimension(model, source, id);
	return found === undefined || source === undefined
		? undefined
		: { source, type: dimensionValueType(found.dimension) };
}

const issue = (path: Issue["path"], message: string): Issue => ({
	code: "CONTROL_FIELD",
	message,
	path,
});

/**
 * The field a mistyped one most likely meant, among its source's own dimensions the model shows
 * (never a hidden or sensitive one) and the asker may read (`offer`), as `didYouMean` words it.
 */
function meantField(model: Model, id: string, offer: Offer): string {
	const source = parseMemberId(id)?.source ?? "";
	const shown = Object.entries(sourceOf(model, source)?.dimensions ?? {})
		.filter(([, d]) => d.hidden !== true && d.sensitive !== true)
		.map(([name]) => `${source}.${name}`)
		.filter((field) => offer(field));
	return didYouMean(id, shown);
}

const missing = (model: Model, named: Named, offer: Offer) =>
	issue(
		named.path,
		`"${named.id}" is not a field of the model.${meantField(model, named.id, offer)}`,
	);

/** What is wrong with one more field of a control, given the fields named before it. */
function alsoIssue(model: Model, named: Named, before: readonly string[], offer: Offer) {
	const [first = ""] = before;
	const field = fieldOf(model, named.id);
	if (field === undefined) return missing(model, named, offer);
	const covers = before.find((id) => fieldOf(model, id)?.source === field.source);
	if (covers !== undefined)
		return issue(
			named.path,
			`"${named.id}" is on "${field.source}", which "${covers}" already covers: a tile on "${field.source}" would never use it.`,
		);
	const type = fieldOf(model, first)?.type;
	if (type === undefined || type === field.type) return;
	return issue(
		named.path,
		`"${named.id}" is ${valueWords[field.type]}, and "${first}" is ${valueWords[type]}: one pick cannot narrow both.`,
	);
}

/** A value type in a message: what a field of it is. */
const valueWords: Record<DimensionValueType, string> = {
	string: "a string",
	number: "a number",
	boolean: "a boolean",
	time: "a time",
};

/** What is wrong with one filter control's fields, at `path`. */
function filterIssues(model: Model, control: Filter, path: Issue["path"], offer: Offer) {
	const own =
		fieldOf(model, control.member) === undefined
			? [missing(model, { id: control.member, path: [...path, "member"] }, offer)]
			: [];
	const more = (control.also ?? []).flatMap((id, at) => {
		const before = [control.member, ...(control.also ?? []).slice(0, at)];
		const found = alsoIssue(model, { id, path: [...path, "also", at] }, before, offer);
		return found === undefined ? [] : [found];
	});
	return [...own, ...more];
}

/**
 * What is wrong with a dashboard's filter controls against the model, each at its place in
 * `controls`: a field the model does not have; a second field on a source one of the control's
 * fields already covers, which no tile would ever use; and a field holding another type of
 * value than the control's own, which one pick cannot narrow. A mistyped field is offered its
 * nearest name only among fields `offer` allows: none by default.
 */
export function controlFieldIssues(
	controls: readonly Control[],
	model: Model,
	offer: Offer = () => false,
): Issue[] {
	return controls.flatMap((control, at) =>
		control.kind === "filter" ? filterIssues(model, control, [at], offer) : [],
	);
}

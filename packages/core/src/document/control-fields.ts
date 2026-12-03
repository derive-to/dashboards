import {
	type DimensionValueType,
	dimensionValueType,
	memberIdOf,
	parseMemberId,
	resolveDimension,
	resolveMeasure,
	sourceOf,
} from "../model/member";
import { sensitiveNames } from "../model/sensitive";
import type { Model } from "../model/types";
import { didYouMean, nearTo } from "../model/validate/fields";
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

/** The dimensions of a name's source that a refusal may offer: those the model shows, never a hidden or sensitive one. */
function shownFields(model: Model, id: string): string[] {
	const source = parseMemberId(id)?.source ?? "";
	const sensitive = sensitiveNames(model, source);
	return Object.entries(sourceOf(model, source)?.dimensions ?? {})
		.filter(([name, d]) => d.hidden !== true && !sensitive.has(name))
		.map(([name]) => memberIdOf(source, name));
}

/**
 * The field a mistyped one most likely meant, among its source's own dimensions the model shows
 * and the asker may read (`offer`), as `didYouMean` words it.
 */
const meantField = (model: Model, id: string, offer: Offer): string =>
	didYouMean(
		id,
		shownFields(model, id).filter((field) => offer(field)),
	);

/** Whether a name is a measure of the model: a number added up over rows, which no filter narrows by. */
function isMeasure(model: Model, id: string): boolean {
	const source = parseMemberId(id)?.source;
	return source !== undefined && resolveMeasure(model, source, id) !== undefined;
}

/**
 * A name that is no field of the model. A measure the asker may read (`offer`) is said to be
 * one: it is in the model, so "not a field" would read as a typo that is not there. Any other
 * name is offered the field it most likely meant.
 */
function missing(model: Model, named: Named, offer: Offer): Issue {
	if (isMeasure(model, named.id) && offer(named.id))
		return issue(
			named.path,
			`"${named.id}" is a measure, and a filter narrows by a dimension: a field of the rows themselves.`,
		);
	return issue(
		named.path,
		`"${named.id}" is not a field of the model.${meantField(model, named.id, offer)}`,
	);
}

/** A value type in a message: what a field of it is. */
const valueWords: Record<DimensionValueType, string> = {
	string: "a string",
	number: "a number",
	boolean: "a boolean",
	time: "a time",
};

/** What a control's fields named so far say of one more: the control's own field, and which field covers each source. */
type Before = {
	first: string;
	type: DimensionValueType | undefined;
	covered: ReadonlyMap<string, string>;
};

/** What is wrong with one more field of a control, given the fields named before it. */
function alsoIssue(named: Named, field: Field, before: Before): Issue | undefined {
	const covers = before.covered.get(field.source);
	if (covers !== undefined)
		return issue(
			named.path,
			`"${named.id}" is on "${field.source}", which "${covers}" already covers: a tile on "${field.source}" would never use it.`,
		);
	if (before.type === undefined || before.type === field.type) return;
	return issue(
		named.path,
		`"${named.id}" is ${valueWords[field.type]}, and "${before.first}" is ${valueWords[before.type]}: one pick cannot narrow both.`,
	);
}

/**
 * What is wrong with one filter control's fields, at `path`. Each field is read from the model
 * once, and the sources covered so far are kept by name, so a control over many sources costs
 * as many lookups as it names fields.
 */
function filterIssues(model: Model, control: Filter, path: Issue["path"], offer: Offer) {
	const own = fieldOf(model, control.member);
	const issues =
		own === undefined
			? [missing(model, { id: control.member, path: [...path, "member"] }, offer)]
			: [];
	const covered = new Map<string, string>(own === undefined ? [] : [[own.source, control.member]]);
	const before = { first: control.member, type: own?.type, covered };
	for (const [at, id] of (control.also ?? []).entries()) {
		const named = { id, path: [...path, "also", at] };
		const field = fieldOf(model, id);
		const found =
			field === undefined ? missing(model, named, offer) : alsoIssue(named, field, before);
		if (found !== undefined) issues.push(found);
		if (field !== undefined && !covered.has(field.source)) covered.set(field.source, id);
	}
	return issues;
}

/** The most fields a typo is weighed against where each costs a question of the host: its nearest. */
const MOST_MEANT = 5;

/** The members a refusal of one name may offer: itself when it is a measure, else the fields nearest it. */
function offersOf(model: Model, id: string): string[] {
	if (fieldOf(model, id) !== undefined) return [];
	return isMeasure(model, id) ? [id] : nearTo(id, shownFields(model, id)).slice(0, MOST_MEANT);
}

/**
 * The members a refusal of these controls' fields could name: for each name that is no field,
 * the name itself when it is a measure, and the five fields nearest a typo. A caller whose
 * `offer` asks its host asks about these alone, however many members the model has.
 * `controlFieldIssues` says the same with only these offered as with every member offered,
 * unless the asker may read none of a typo's five nearest: then it offers no name.
 */
export function controlFieldOffers(controls: readonly Control[], model: Model): string[] {
	const named = controls.flatMap((control) =>
		control.kind === "filter" ? [control.member, ...(control.also ?? [])] : [],
	);
	return [...new Set(named.flatMap((id) => offersOf(model, id)))];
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

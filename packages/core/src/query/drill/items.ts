import type { Tone } from "../../model/hints";
import { recordDimensions } from "../../model/member";
import type { DimensionDef, Model } from "../../model/types";
import type { WireQuery } from "../types";
import type { LineSemantics } from "./line";
import type { Drill } from "./types";

/** The fields a path fixes: every item has the same value there, so no item shows it. */
const fixedBy = (drill: Drill) =>
	new Set(drill.steps.flatMap((s) => ("group" in s ? s.group.map((g) => g.member) : [])));

/** A field name that names a row in words. */
const TITLE_NAMES: Readonly<Record<string, true>> = Object.freeze({
	name: true,
	title: true,
	subject: true,
	summary: true,
	label: true,
});
/** Field names that read as ids or addresses, never a title. */
const NOT_TITLE = /(?:^id$|Id$|_id$|email|key$)/iu;

/** A free text field: not one with declared values, which reads as a category (a badge). */
const isText = (def: DimensionDef) =>
	def.kind === "ref" || (def.kind === "string" && !Array.isArray(def.values));

/**
 * The field that names an item: `records.title`, else a name-like text field, else the first
 * free text field the path does not fix; none when there is no such field (a list then numbers
 * its rows by the source's noun).
 */
function titleOf(model: Model, source: string, shown: readonly string[]): string | undefined {
	const def = model.sources[source];
	if (def?.records?.title !== undefined) return def.records.title;
	const text = shown.filter((n) => {
		const d = def?.dimensions[n];
		return d !== undefined && isText(d) && !NOT_TITLE.test(n);
	});
	return text.find((n) => Object.hasOwn(TITLE_NAMES, n)) ?? text[0];
}

/** The field shown as a badge: one with declared values the path does not fix. */
function badgeOf(model: Model, source: string, shown: readonly string[]) {
	const dims = model.sources[source]?.dimensions ?? {};
	const name = shown.find((n) => {
		const d = dims[n];
		return d?.kind === "string" && Array.isArray(d.values);
	});
	const tones: Readonly<Record<string, Tone>> | undefined =
		name === undefined ? undefined : dims[name]?.tones;
	return name === undefined
		? undefined
		: { member: `${source}.${name}`, ...(tones === undefined ? {} : { tones }) };
}

/**
 * How a drill's items show: the columns read (the source's record columns less the fields the
 * path fixes, with the line's value field), their order (by that value, highest first, for an
 * average, percentile, min or max; else the source's record order), and the fields that title
 * and badge each item in a list.
 */
export function itemsShape(model: Model, set: WireQuery, drill: Drill, line: LineSemantics) {
	const fixed = fixedBy(drill);
	const source = set.source;
	const shown = recordDimensions(model, source).filter((n) => !fixed.has(`${source}.${n}`));
	const value = line.value?.split(".").at(-1);
	const flag = line.numerator?.flag?.split(".").at(-1);
	const extra = [value, flag].filter((n): n is string => n !== undefined && !shown.includes(n));
	const columns = [...shown, ...extra];
	const ranked = line.ranked === true && value !== undefined;
	const title = titleOf(model, source, shown);
	const badge = badgeOf(model, source, shown);
	return {
		columns,
		...(ranked ? { order: [[value, "desc"] as const] } : {}),
		...(title === undefined ? {} : { title: `${source}.${title}` }),
		...(badge === undefined ? {} : { badge }),
	};
}

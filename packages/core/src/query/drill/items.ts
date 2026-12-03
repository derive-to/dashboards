import type { Tone } from "../../model/hints";
import { parseMemberId } from "../../model/member";
import { recordDimensions, recordOrder } from "../../model/records";
import { sensitiveNames } from "../../model/sensitive";
import type { DimensionDef, Model, SourceDef } from "../../model/types";
import type { WireQuery } from "../types";
import type { LineSemantics } from "./line";
import type { Drill } from "./types";

/** The fields a path fixes: every item has the same value there, so no list row shows it. */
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
 * The field that names an item: `records.title` (read even when it is not a column; never a
 * hidden or sensitive field), else a name-like text field, else the first free text field the
 * path does not fix; none when there is no such field (a list then names its rows by the
 * source's noun).
 */
function titleOf(
	def: SourceDef,
	shown: readonly string[],
	sensitive: ReadonlySet<string>,
): string | undefined {
	const declared = def.records?.title;
	if (declared !== undefined) {
		const titled = def.dimensions[declared];
		const safe = titled !== undefined && titled.hidden !== true && !sensitive.has(declared);
		return safe ? declared : undefined;
	}
	const text = shown.filter((n) => {
		const d = def.dimensions[n];
		return d !== undefined && isText(d) && !NOT_TITLE.test(n);
	});
	return text.find((n) => Object.hasOwn(TITLE_NAMES, n)) ?? text[0];
}

/** The field shown as a badge: one with declared values the path does not fix. */
function badgeOf(def: SourceDef, source: string, shown: readonly string[]) {
	const name = shown.find((n) => {
		const d = def.dimensions[n];
		return d?.kind === "string" && Array.isArray(d.values);
	});
	if (name === undefined) return name;
	const tones: Readonly<Record<string, Tone>> | undefined = def.dimensions[name]?.tones;
	return { member: `${source}.${name}`, ...(tones === undefined ? {} : { tones }) };
}

/** How items are sorted, stated truthfully: by the line's value, or the records order. */
export type ItemsOrder = { member: string; dir: "asc" | "desc"; time: boolean };

function orderOf(model: Model, def: SourceDef, source: string): ItemsOrder | undefined {
	const [first] = recordOrder(model, source);
	if (first === undefined) return undefined;
	const [name, dir] = first;
	return { member: `${source}.${name}`, dir, time: def.dimensions[name]?.kind === "time" };
}

/** A member's own name on the source, when it is the source's own field. */
const ownName = (source: string, member: string | undefined) => {
	const ref = member === undefined ? undefined : parseMemberId(member);
	return ref?.source === source && ref.join === undefined ? ref.name : undefined;
};

/**
 * How a drill's items show: the columns read (the source's record columns, then the line's
 * value and flag fields), their order (by that value, highest first, for an average,
 * percentile, min or max; else the records order, which `sorted` states), the fields that
 * title and badge each item in a list, and the fields the path fixes, which a list leaves out
 * (a table shows every column).
 */
export function itemsShape(model: Model, set: WireQuery, drill: Drill, line: LineSemantics) {
	const fixed = fixedBy(drill);
	const source = set.source;
	const def = model.sources[source];
	if (def === undefined) return { columns: [], fixed: [] };
	const all = recordDimensions(model, source);
	const free = all.filter((n) => !fixed.has(`${source}.${n}`));
	const value = ownName(source, line.value);
	const flag = ownName(source, line.numerator?.flag);
	const title = titleOf(def, free, sensitiveNames(model, source));
	const extra = [title, value, flag].filter(
		(n): n is string => n !== undefined && !all.includes(n),
	);
	const ranked = line.ranked === true && value !== undefined;
	const badge = badgeOf(def, source, free);
	const order = ranked ? undefined : orderOf(model, def, source);
	return {
		columns: [...all, ...extra],
		fixed: all.filter((n) => fixed.has(`${source}.${n}`)).map((n) => `${source}.${n}`),
		...(ranked ? { order: [[value, "desc"] as const] } : {}),
		...(order === undefined ? {} : { sorted: order }),
		...(title === undefined ? {} : { title: `${source}.${title}` }),
		...(badge === undefined ? {} : { badge }),
	};
}

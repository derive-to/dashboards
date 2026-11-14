import {
	type Cell,
	composeDrill,
	countQuery,
	type DrillAbilities,
	type DrillField,
	type DrillSummary,
	drillMeasure,
	isMark,
	type LineSemantics,
	population,
	type ResultCell,
	trendDimension,
	type WireQuery,
} from "@derive-to/dashboards-core";
import { additive, clockOf, readableFor, running } from "./drill-context";
import type { Opened } from "./drill-open";
import { type Answered, execute } from "./execute";

/** A value cell as a plain cell: a mark (Other, Total) has no value of its own here. */
const plainCell = (cell: ResultCell | undefined): Cell =>
	cell === undefined || isMark(cell) ? null : cell;

/** A number from a count or sum's cell, exact ones from their digits. */
export const numberOf = (cell: Cell): number | undefined => {
	const v = typeof cell === "object" && cell !== null ? Number(cell.v) : cell;
	return typeof v === "number" && Number.isFinite(v) ? v : undefined;
};

/** A line's value in an answer of one row: at its column, or the first measure's. */
export function lineValue(answer: Answered, line: string | undefined): Cell {
	const at = answer.columns.findIndex((c) => c.id === (line ?? "m1"));
	return plainCell(answer.rows[0]?.[Math.max(0, at)]);
}

const ON = { ok: true } as const;
const off = (reason: string) => ({ ok: false as const, reason });

/** Whether this viewer may see a source's rows as items: `view` on its records. */
function mayList(o: Opened, source: string): Promise<boolean> {
	const { principal } = o.scope;
	if (principal.channel !== "user") return Promise.resolve(false);
	const can = o.x.rt.options.access.can;
	return Promise.resolve(can(principal.viewer, "view", { kind: "records", source }));
}

/** Which views a drill can show, and why not. */
async function abilities(
	o: Opened,
	line: LineSemantics,
	offered: readonly DrillField[],
): Promise<DrillAbilities> {
	const { model } = o.x.rt.options;
	const listed = line.items.ok && (await mayList(o, o.x.query.source));
	return {
		breakdown: offered.length > 0 ? ON : off("There is no field to break this down by."),
		trend:
			trendDimension(model, o.x.query) === undefined ? off("This source has no time field.") : ON,
		items: listed
			? ON
			: line.items.ok
				? off("Rows of this source are not shown here.")
				: line.items,
		explanation: line.semantics === "expression" ? ON : off("Only a formula has an explanation."),
	};
}

/** An object without its undefined fields, so an optional field is absent rather than undefined. */
function defined<T extends object>(o: T): { [K in keyof T]?: Exclude<T[K], undefined> } {
	// Only the undefined entries are dropped, so each kept value is of its own key's type.
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion
	return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as {
		[K in keyof T]?: Exclude<T[K], undefined>;
	};
}

/** The value of the step before, for a share of it; undefined at the root. */
async function parentValue(o: Opened, set: WireQuery): Promise<number | undefined> {
	// The root, or a total, has no step before it to be a share of.
	if ((o.selections.at(-1)?.steps.length ?? 0) === 0) return undefined;
	const before = o.selections.slice(0, -1).flatMap((s) => s.steps);
	const parent = composeDrill({
		model: o.x.rt.options.model,
		query: o.x.query,
		drill: { ...o.drill, steps: before },
		readable: readableFor(o.x),
		clock: clockOf(o.x),
	});
	return numberOf(lineValue(await execute(running(o.x, parent)), drillMeasure(set, o.drill)));
}

/** A share of the step before: only for a line that adds up, with no negatives. */
function shareOf(value: Cell, parent: number | undefined): DrillSummary["share"] {
	const part = numberOf(value);
	if (part === undefined || parent === undefined || part < 0 || parent <= 0) return undefined;
	return { value: part / parent, of: "parent" };
}

/**
 * A drill's numbers, kept apart: its line's value now, its value when the chart was drawn,
 * how many rows are behind it (by the drill's own count, never the mark), its share of the
 * step before, what it can show, and the receipt of the read.
 */
export async function summarize(
	o: Opened,
	set: WireQuery,
	line: LineSemantics,
	offered: readonly DrillField[],
): Promise<DrillSummary> {
	const { model } = o.x.rt.options;
	const counting = countQuery(model, population(model, set, o.drill));
	const entry = drillMeasure(set, o.drill);
	const [own, counted, parent, can] = await Promise.all([
		execute(running(o.x, set)),
		counting === undefined ? undefined : execute(running(o.x, counting)),
		additive(o.x, set, o.drill) ? parentValue(o, set) : undefined,
		abilities(o, line, offered),
	]);
	const clickedLine = entry ?? "m1";
	const value = lineValue(own, entry);
	const optional = {
		clicked: o.selections.at(-1)?.clicked?.[clickedLine],
		itemCount: counted === undefined ? undefined : lineValue(counted, "m1"),
		share: shareOf(value, parent),
		column: own.columns.find((c) => c.id === clickedLine),
		noun: model.sources[set.source]?.noun,
	};
	return { value, semantics: line.semantics, can, receipt: own.receipt, ...defined(optional) };
}

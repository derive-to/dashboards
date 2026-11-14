/**
 * What an importer reads out of another semantic layer, before the database is asked how each
 * column is stored: sources with plain columns, aggregates, joins and the notes on everything
 * it could not express.
 */

type Meta = { name: string; label?: string; description?: string };

const PERCENTILES = [50, 75, 90, 95, 99] as const;
export type Percentile = (typeof PERCENTILES)[number];

export type DraftMeasure = Meta &
	(
		| { agg: "count"; distinct?: string }
		| { agg: "sum" | "min" | "max" | "avg"; of: string }
		| { agg: "percentile"; of: string; p: Percentile }
		| { agg: "ratio"; numerator: string; denominator: string }
	);

export type DraftDimension = Meta & {
	type: "string" | "time" | "number" | "boolean";
	column: string;
};

export type DraftJoin = {
	name: string;
	to: string;
	on: (readonly [local: string, foreign: string])[];
	relationship: "many_to_one" | "one_to_one";
};

export type DraftSource = {
	name: string;
	relation: { table: string; schema?: string } | { sql: string };
	key: string[];
	time?: string;
	measures: DraftMeasure[];
	dimensions: DraftDimension[];
	joins: DraftJoin[];
};

/** An importer's result: the sources it read, and every thing it left out or could not know. */
export type Imported = { sources: DraftSource[]; notes: string[] };

/** A plain column name, the only expression the import carries over as it is. */
export const IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/u;

/** A member's label and description, each only when it has one. */
export function labelsOf(item: { label?: string | undefined; description?: string | undefined }) {
	return {
		...(item.label === undefined ? {} : { label: item.label }),
		...(item.description === undefined ? {} : { description: item.description }),
	};
}

/** A member's name, with its label and description when it has them. */
export function metaOf(name: string, label?: string, description?: string): Meta {
	return { name, ...labelsOf({ label, description }) };
}

/** The percentile a fraction (0.9) or a whole number (90) names, when the model has it. */
export function percentileOf(value: number): Percentile | undefined {
	const p = value <= 1 ? Math.round(value * 100) : value;
	return PERCENTILES.find((allowed) => allowed === p);
}

/** Every column a draft reads, for describing a source's own sql. */
export function columnsRead(source: DraftSource): string[] {
	const measures = source.measures.flatMap((m) => {
		if (m.agg === "count") return m.distinct === undefined ? [] : [m.distinct];
		return m.agg === "ratio" ? [] : [m.of];
	});
	return [
		...new Set([
			...source.key,
			...source.dimensions.map((d) => d.column),
			...measures,
			...source.joins.flatMap((j) => j.on.map(([local]) => local)),
		]),
	];
}

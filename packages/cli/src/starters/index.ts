import type { CodeDashboard, IntrospectingConnection, Model } from "@derive-to/dashboards-core";
import { type Cardinality, FEW, MAX_DASHBOARDS, rankSources, sourceOf } from "./model";
import { starterFor } from "./widgets";

export type { Cardinality } from "./model";

/** Up to three starters, one per source, best sources first. */
/** The sources starters are made for: those named, else the best three. */
export function startersFor(model: Model, names?: readonly string[]): readonly string[] {
	return names ?? rankSources(model).slice(0, MAX_DASHBOARDS);
}

/** One starter per source: those named, else the three best sources. */
export function starters(
	model: Model,
	cardinality: Cardinality,
	names?: readonly string[],
): CodeDashboard[] {
	return startersFor(model, names).map((name) => starterFor(model, name, cardinality));
}

const quote = (id: string) => `"${id.replaceAll('"', '""')}"`;

/** Each text column of the sources a starter is made for, as [member id, the SQL that counts its values]. */
function countsToRun(model: Model, names: readonly string[]): [string, string][] {
	return names.flatMap((name) => {
		const def = sourceOf(model, name);
		if (def.sql !== undefined) return [];
		const table = [def.schema, def.table ?? name]
			.filter((p) => p !== undefined)
			.map((p) => quote(p))
			.join(".");
		return Object.entries(def.dimensions).flatMap(([dim, d]): [string, string][] =>
			d.kind === "string" && typeof d.column === "string"
				? [
						[
							`${name}.${dim}`,
							`SELECT count(*) FROM (SELECT DISTINCT ${quote(d.column)} FROM ${table} LIMIT ${String(FEW.max + 1)}) AS v`,
						],
					]
				: [],
		);
	});
}

/**
 * How many distinct values each text dimension has, up to one more than readable, read from the
 * database for the sources a starter is made for. A source with its own sql, or a column the
 * database refuses, is left unknown: the starter has no bar by it.
 */
export async function cardinalityOf(
	model: Model,
	connection: IntrospectingConnection,
	names: readonly string[],
): Promise<Cardinality> {
	const options = {
		signal: new AbortController().signal,
		deadline: Date.now() + 30_000,
		maxRows: 1,
	};
	const counted = await Promise.all(
		countsToRun(model, names).map(async ([member, text]): Promise<[string, number] | undefined> => {
			try {
				const { value } = await connection.session(options, (s) => s.run({ text, params: [] }));
				return [member, Number(value.rows[0]?.[0])];
			} catch {
				return undefined;
			}
		}),
	);
	return new Map(counted.filter((c) => c !== undefined));
}

/** The module `add dashboards` writes: the starters as code, for the host's `dashboards` option. */
export function renderStarters(list: readonly CodeDashboard[]): string {
	return `import type { CodeDashboard } from "derive-dashboards/core";

/**
 * Starter dashboards, written by \`derive-dashboards add dashboards\` from the model. They are
 * yours: rename, move and delete widgets here, or let people customize them in the app.
 * Pass them to deriveDashboards({ dashboards: STARTERS }) and open one as "default:<key>".
 */
export const STARTERS: readonly CodeDashboard[] = ${JSON.stringify(list, null, "\t")};
`;
}

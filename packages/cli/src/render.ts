import { type Model, TABLES } from "@derive-dashboards/core";

const IDENT = /"([A-Za-z_$][A-Za-z0-9_$]*)":/gu;

/** A value as a TypeScript literal: JSON with plain keys, tab-indented. */
function literal(value: unknown): string {
	return JSON.stringify(value, null, "\t").replaceAll(IDENT, "$1:");
}

/** The model `init` writes: a module a person reads, confirms and edits. */
export function renderModel(model: Model, notes: readonly string[]): string {
	const confirm =
		notes.length === 0
			? ""
			: `\n *\n * Confirm before use:\n${notes.map((n) => ` * - ${n}`).join("\n")}`;
	return `import { defineModel } from "@derive-dashboards/core";

/**
 * Proposed by \`derive-dashboards init\` from the database's own tables and foreign keys.
 * Run \`derive-dashboards check\` after any change.${confirm}
 */
export const model = defineModel(${literal(model)});
`;
}

const DRIZZLE = {
	string: "text",
	integer: "bigint",
	boolean: "boolean",
	json: "jsonb",
	timestamp: "timestamp",
} as const;
const TS = {
	string: "string",
	integer: "number",
	boolean: "boolean",
	json: "unknown",
	timestamp: "string",
} as const;

/**
 * The library's tables as Drizzle table definitions, for typing and so drizzle-kit leaves
 * them alone. `derive-dashboards migrate` owns them; do not migrate them with drizzle-kit.
 */
export function renderDrizzle(): string {
	const tables = Object.entries(TABLES).map(([name, def]) => {
		const columns = Object.entries(def.fields).map(([column, field]) => {
			const base = `${DRIZZLE[field.type]}(${JSON.stringify(column)}${field.type === "integer" ? ', { mode: "number" }' : field.type === "timestamp" ? ', { withTimezone: true, mode: "string" }' : ""})`;
			return `\t${column}: ${base}${"nullable" in field ? "" : ".notNull()"},`;
		});
		return `export const ${name} = pgTable(${JSON.stringify(name)}, {\n${columns.join("\n")}\n});`;
	});
	return `// Written by \`derive-dashboards generate\`. Owned by \`derive-dashboards migrate\`; do not edit.
import { bigint, boolean, jsonb, pgTable, text, timestamp } from "drizzle-orm/pg-core";

${tables.join("\n\n")}
`;
}

/** The library's tables as a Kysely database interface, for typing. */
export function renderKysely(): string {
	const tables = Object.entries(TABLES).map(([name, def]) => {
		const columns = Object.entries(def.fields).map(
			([column, field]) =>
				`\t\t${column}: ${TS[field.type]}${"nullable" in field ? " | null" : ""};`,
		);
		return `\t${name}: {\n${columns.join("\n")}\n\t};`;
	});
	return `// Written by \`derive-dashboards generate\`. Owned by \`derive-dashboards migrate\`; do not edit.
export interface DeriveDashboardsTables {
${tables.join("\n")}
}
`;
}

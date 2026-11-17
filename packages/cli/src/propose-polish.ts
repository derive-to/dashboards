import type { DbSchema, Model, SourceDef } from "@derive-to/dashboards-core";
import { isAuthTable } from "./detect";
import { type Proposal, proposeModel } from "./propose";

/** Which tables `init` reads: `--only` keeps just those, `--exclude` leaves those out. */
export type TableChoice = { only?: readonly string[]; exclude?: readonly string[] };

/**
 * The schema `init` proposes from: without a sign-in library's own tables (an OAuth `Account`,
 * sessions, verification tokens), which hold credentials and are never dashboards, and as
 * `--only` and `--exclude` say. What is left out is named.
 */
export function chooseTables(schema: DbSchema, choice: TableChoice, notes: string[]): DbSchema {
	const auth = schema.tables.filter((t) => isAuthTable(t)).map((t) => t.name);
	if (auth.length > 0)
		notes.push(`Left out as the sign-in library's own tables: ${auth.join(", ")}.`);
	const keep = (name: string) =>
		!auth.includes(name) &&
		(choice.only === undefined || choice.only.includes(name)) &&
		choice.exclude?.includes(name) !== true;
	return { tables: schema.tables.filter((t) => keep(t.name)) };
}

// Columns that hold secrets by what they are called: offered to nobody until a person says so.
const SECRET =
	/(password|passwd|secret|token|hash|salt|api_?key|private_?key|credential|otp|totp|2fa)/iu;

/** A source made valid and safe by default: secrets hidden, a clashing count renamed, an open policy said aloud. */
function polishSource(model: Model, name: string, def: SourceDef, hidden: string[]): SourceDef {
	const dimensions = Object.fromEntries(
		Object.entries(def.dimensions).map(([dim, d]) => {
			if (!("column" in d) || typeof d.column !== "string" || !SECRET.test(d.column))
				return [dim, d];
			hidden.push(`${name}.${dim}`);
			return [dim, { ...d, hidden: true }];
		}),
	);
	const { count, ...rest } = def.measures;
	const measures =
		count !== undefined && dimensions["count"] !== undefined
			? { rows: count, ...rest }
			: def.measures;
	const joinsRestricted = Object.values(def.joins ?? {}).some(
		(j) => model.sources[j.to]?.policy !== "all",
	);
	const open = def.policy === "all" && joinsRestricted;
	return {
		...def,
		dimensions,
		measures,
		...(open ? { acknowledgeOpenPolicy: true as const } : {}),
	};
}

/** Notes that repeat for many tables, folded into one line each. */
function foldNotes(notes: readonly string[]): string[] {
	const zone = notes.filter((n) => n.includes("has no time zone"));
	const open = notes.filter((n) => n.includes("every viewer in the tenant reads every row"));
	const rest = notes.filter((n) => !zone.includes(n) && !open.includes(n));
	const columns = zone.map((n) => n.split(" ")[0]);
	const sources = open.map((n) => n.split(":")[0]);
	return [
		...rest,
		...(columns.length === 0
			? []
			: [
					`${String(columns.length)} timestamp columns have no time zone and are read as UTC, which is what Prisma and most ORMs write. Confirm, or give one its zone: ${columns.join(", ")}.`,
				]),
		...(sources.length === 0
			? []
			: [
					`${String(sources.length)} sources are read in full by everyone in the tenant (policy "all"). Confirm, or give one a policy (references/model.md): ${sources.join(", ")}.`,
				]),
	];
}

/** The proposal as `init` writes it: every source polished, and its notes folded. */
export function polish(proposal: Proposal): Proposal {
	const { model } = proposal;
	const hidden: string[] = [];
	const sources = Object.fromEntries(
		Object.entries(model.sources).map(([name, def]) => [
			name,
			polishSource(model, name, def, hidden),
		]),
	);
	const notes = foldNotes(proposal.notes);
	if (hidden.length > 0)
		notes.push(
			`Hidden because their names say they hold secrets (set hidden: false to offer one): ${hidden.join(", ")}.`,
		);
	return { model: { ...model, sources }, notes };
}

/** `init`'s proposal: the chosen tables, proposed, then polished. */
export function proposeFor(
	schema: DbSchema,
	tenant: Record<string, string>,
	choice: TableChoice,
): Proposal {
	const notes: string[] = [];
	const proposal = proposeModel(chooseTables(schema, choice, notes), tenant);
	return polish({ model: proposal.model, notes: [...notes, ...proposal.notes] });
}

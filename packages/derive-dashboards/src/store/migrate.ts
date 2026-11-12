import {
	type DashAdapter,
	LEDGER,
	ledgerStatements,
	MIGRATIONS,
	type MigrationUnit,
} from "@derive-dashboards/core";
import { sha256 } from "../cache";

export type MigrationReport = { applied: string[]; current: string[] };

/** Thrown when an applied unit's statements no longer match the ledger: the schema was edited, not extended. */
export class MigrationChecksumError extends Error {
	constructor(unit: string) {
		super(
			`The migration "${unit}" changed after it was applied. Add a new unit instead of editing one.`,
		);
		this.name = "MigrationChecksumError";
	}
}

/** Runs `fn` on each item in order, each after the one before: migrations must not overlap. */
async function inOrder<T>(items: readonly T[], fn: (item: T) => Promise<void>): Promise<void> {
	await items.reduce<Promise<void>>((done, item) => done.then(() => fn(item)), Promise.resolve());
}

/** Applies one unit and records it, in one transaction, so a failed unit leaves nothing behind. */
async function apply(locked: DashAdapter, unit: MigrationUnit, checksum: string, by: string) {
	await locked.transaction(async (tx) => {
		await inOrder(unit.statements(tx.migration.dialect), (s) => tx.migration.execute(s));
		const appliedAt = new Date().toISOString();
		await tx.create({
			table: LEDGER,
			data: { unit: unit.unit, checksum, applied_at: appliedAt, applied_by: by },
		});
	});
}

/**
 * Brings the library's tables up to date, holding the database's one migration lock so two
 * deploys cannot race. Each unit runs in its own transaction with its ledger row, so a failed
 * unit leaves no half-made tables and is retried whole by the next run. A unit already applied
 * with other statements is refused. `units` is for tests.
 */
export function migrate(
	adapter: DashAdapter,
	options: { by?: string; units?: readonly MigrationUnit[] } = {},
): Promise<MigrationReport> {
	const units = options.units ?? MIGRATIONS;
	return adapter.migration.lock(async (locked) => {
		await inOrder(ledgerStatements(locked.migration.dialect), (s) => locked.migration.execute(s));
		const rows = await locked.findMany({ table: LEDGER });
		const done = new Map(rows.map((r) => [String(r["unit"]), String(r["checksum"])]));
		const report: MigrationReport = { applied: [], current: [] };
		await inOrder(units, async (unit) => {
			const checksum = await sha256(unit.statements(locked.migration.dialect).join(";\n"));
			const recorded = done.get(unit.unit);
			if (recorded === undefined) {
				await apply(locked, unit, checksum, options.by ?? "derive-dashboards");
				report.applied.push(unit.unit);
			} else if (recorded === checksum) report.current.push(unit.unit);
			else throw new MigrationChecksumError(unit.unit);
		});
		return report;
	});
}

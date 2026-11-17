import { describe, expect, it } from "vitest";
import { detect } from "../src/index";

const column = (name: string) => ({ name, type: "text" as const, nullable: false });

/** A table with an `id` key and a foreign key per `<table>_id` column. */
const table = (name: string, fks: string[]) => ({
	name,
	kind: "table" as const,
	columns: [column("id"), ...fks.map((c) => column(c))],
	keys: [{ columns: ["id"], primary: true }],
	foreignKeys: fks.map((c) => ({
		columns: [c],
		references: { table: c.slice(0, -3), columns: ["id"] },
	})),
	checks: [],
});

/** Tenant detection on small schemas, each built to tempt it into a wrong pick. */
describe("detect on tempting schemas", () => {
	it("leaves the choice to a person when two tenant-named tables tie as many tables", () => {
		const found = detect({
			tables: [
				table("team", []),
				table("workspace", []),
				table("doc", ["team_id", "workspace_id"]),
				table("page", ["team_id", "workspace_id"]),
			],
		});
		expect(found.pick).toEqual({
			none: "team.team_id and workspace.workspace_id tie as many tables; say which one with --tenant.",
		});
	});

	it("never takes a sign-in library's Account table as the tenant", () => {
		const oauth = {
			...table("account", ["user_id"]),
			columns: [
				...table("account", ["user_id"]).columns,
				column("provider"),
				column("providerAccountId"),
			],
		};
		const found = detect({
			tables: [
				table("user", []),
				oauth,
				table("note", ["account_id"]),
				table("tag", ["account_id"]),
			],
		});
		expect(found.tenants.map((t) => t.table)).not.toContain("account");
	});

	it("never takes a one-to-one extension's own key, or a shared outside id, as the tenant column", () => {
		const billing = {
			...table("billing", []),
			foreignKeys: [{ columns: ["id"], references: { table: "team", columns: ["id"] } }],
		};
		const stripe = (name: string) => ({
			...table(name, ["team_id"]),
			columns: [...table(name, ["team_id"]).columns, column("stripe_id")],
		});
		const found = detect({ tables: [table("team", []), billing, stripe("doc"), stripe("page")] });
		expect(found.tenants.map((t) => `${t.key}=${t.column}`)).toEqual(["team=team_id"]);
	});

	it("asks when the tenant-named table ties too few tables to be the tenant", () => {
		const found = detect({
			tables: [
				table("team", []),
				table("doc", ["team_id"]),
				table("page", ["team_id"]),
				...["a", "b", "c", "d", "e", "f"].map((n) => table(n, [])),
			],
		});
		expect(found.pick).toEqual({
			none: "team.team_id is named like a tenant but ties only 3 of 9 tables; say which tenant with --tenant.",
		});
	});
});

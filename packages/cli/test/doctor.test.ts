import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defineModel } from "@derive-to/dashboards-core";
import { PGlite } from "@electric-sql/pglite";
import { createTables, postgresStore } from "derive-dashboards";
import { afterAll, describe, expect, it } from "vitest";
import { configured, doctor } from "../src/doctor";

const SHOP = defineModel({
	version: 1,
	sources: {
		ticket: {
			in: "main",
			key: ["id"],
			measures: { count: { kind: "count", merge: "sum" } },
			dimensions: { id: { kind: "string", column: "id", collation: "binary" } },
		},
	},
});

/** A folder with these files, each written as JSON or as text. */
async function folder(files: Record<string, unknown>): Promise<string> {
	const cwd = await mkdtemp(join(tmpdir(), "dd-doctor-"));
	for (const [name, body] of Object.entries(files)) {
		// oxlint-disable-next-line no-await-in-loop -- a few files, nested folders first
		await mkdir(join(cwd, name, ".."), { recursive: true });
		// oxlint-disable-next-line no-await-in-loop -- as above
		await writeFile(join(cwd, name), typeof body === "string" ? body : JSON.stringify(body));
	}
	return cwd;
}

/** Runs the doctor in a folder and returns what it printed and its exit code. */
async function look(cwd: string, env: NodeJS.ProcessEnv) {
	const lines: string[] = [];
	const io = { cwd, out: (l: string) => lines.push(l), err: (l: string) => lines.push(l) };
	const code = await doctor(io, {}, env);
	return { code, text: lines.join("\n") };
}

describe("derive-dashboards doctor", () => {
	it("names each missing piece with its fix: config, secret, old React, an unsupported shadcn base", async () => {
		const cwd = await folder({
			"package.json": { dependencies: { "derive-dashboards": "^0.1.1", react: "^18.1.0" } },
			"node_modules/react/package.json": { version: "18.1.0" },
			"components.json": { style: "aria-nova" },
		});
		const { code, text } = await look(cwd, {});
		expect(code).toBe(1);
		expect(text).toContain("fix   No derive-dashboards.config.ts");
		expect(text).toContain("fix   DASHBOARDS_SECRET is not set");
		expect(text).toContain("fix   react 18.1.0 is older than derive-dashboards/react needs");
		expect(text).toContain("→ npm install react@^19");
		expect(text).toContain("fix   shadcn on aria");
		expect(text).toContain("\n4 to fix.\nNot checked here: where the handler is mounted");
	});

	it("takes React 18.2 and 18.3 as well as React 19, and nothing older or newer", async () => {
		const reactAt = async (version: string) => {
			const cwd = await folder({
				"package.json": { dependencies: { "derive-dashboards": "^0.2.0", react: version } },
				"node_modules/react/package.json": { version },
			});
			return (await look(cwd, {})).text;
		};
		expect(await reactAt("18.3.1")).toContain("ok    react 18.3.1");
		expect(await reactAt("19.2.0")).toContain("ok    react 19.2.0");
		expect(await reactAt("18.2.0")).toContain("ok    react 18.2.0");
		expect(await reactAt("18.1.0")).toContain("fix   react 18.1.0 is older than");
		expect(await reactAt("17.0.2")).toContain("fix   react 17.0.2 is older than");
		expect(await reactAt("20.0.0")).toContain("fix   react 20.0.0 is newer than the major");
	});

	it("says a config that does not load, and why", async () => {
		const cwd = await folder({
			"package.json": { dependencies: { "derive-dashboards": "^0.1.1" } },
			"derive-dashboards.config.ts": "export const notDefault = 1;\n",
		});
		const { text } = await look(cwd, { DASHBOARDS_SECRET: "x".repeat(40) });
		expect(text).toContain("fix   derive-dashboards.config.ts does not load");
		expect(text).toContain("must export its config as the default export");
		expect(text).toContain("ok    DASHBOARDS_SECRET is set");
		expect(text).toContain("ok    No React: server only");
	});

	it("passes a host on Base UI with React 19 and a long secret, short of the config", async () => {
		const cwd = await folder({
			"package.json": {
				dependencies: {
					"derive-dashboards": "^0.1.1",
					react: "^19.2.0",
					"react-dom": "^19.2.0",
					recharts: "^3.2.0",
				},
			},
			"components.json": { base: "base" },
		});
		const { text } = await look(cwd, { DASHBOARDS_SECRET: "x".repeat(40) });
		expect(text).toContain("ok    react ^19.2.0");
		expect(text).toContain("ok    recharts ^3.2.0");
		expect(text).toContain("ok    shadcn on Base UI");
		expect(text).toContain("\n1 to fix.\n");
	});
});

describe("a Tailwind app's layer order", () => {
	const app = (css: string) =>
		folder({
			"package.json": { dependencies: { "derive-dashboards": "^0.1.1" } },
			"components.json": { style: "radix-nova", tailwind: { css: "src/index.css" } },
			"src/index.css": css,
		});

	it("asks for the line when Tailwind's reset would sit above the theme", async () => {
		const { text } = await look(await app('@import "tailwindcss";\n'), {});
		expect(text).toContain("fix   src/index.css does not name the layer order");
		expect(text).toContain(
			"→ Add at its top: @layer theme, base, derive-dashboards, components, utilities;",
		);
	});

	it("passes once the theme sits between the reset and the utilities", async () => {
		const css =
			'@layer theme, base, derive-dashboards, components, utilities;\n@import "tailwindcss";\n';
		const { text } = await look(await app(css), {});
		expect(text).toContain("ok    src/index.css puts the theme above Tailwind's reset");
		const wrong =
			'@layer derive-dashboards, base, components, utilities;\n@import "tailwindcss";\n';
		expect((await look(await app(wrong), {})).text).toContain("fix   src/index.css");
	});
});

describe("the doctor's limits", () => {
	it("flags a major newer than the parts are built for", async () => {
		const cwd = await folder({
			"package.json": {
				dependencies: { "derive-dashboards": "^0.1.1", react: "^20.0.0", "react-dom": "^19.2.0" },
			},
		});
		const { text } = await look(cwd, {});
		expect(text).toContain(
			"fix   react ^20.0.0 is newer than the major derive-dashboards/react is built for",
		);
	});

	it("says a connection or store that does not answer, with the database's reason", async () => {
		const down = () => Promise.reject(new Error("connect ECONNREFUSED 127.0.0.1:5432"));
		const found = await configured({
			model: SHOP,
			connection: { introspect: down } as never,
			database: postgresStore({ run: down, transaction: down }),
		});
		expect(found.slice(1)).toEqual([
			{ ok: false, what: "Connection does not answer", fix: "connect ECONNREFUSED 127.0.0.1:5432" },
			{
				ok: false,
				what: "Store: could not read its tables",
				fix: "connect ECONNREFUSED 127.0.0.1:5432",
			},
		]);
	});
});

describe("the doctor's look at a config", { timeout: 30_000 }, () => {
	const dd = new PGlite();
	const database = postgresStore({
		run: async (text, params) => (await dd.query<Record<string, unknown>>(text, [...params])).rows,
		transaction: (fn) =>
			dd.transaction((tx) =>
				fn(
					async (text, params) => (await tx.query<Record<string, unknown>>(text, [...params])).rows,
				),
			),
	});
	afterAll(() => dd.close());

	it("says the store lacks its tables until create-tables makes them", async () => {
		const before = await configured({ model: SHOP, database });
		expect(before.map((f) => f.what)).toEqual([
			"Model: 1 source",
			"The config has no connection",
			expect.stringMatching(/^Store: \d+ tables or columns missing$/u),
		]);
		await createTables(database);
		const after = await configured({ model: SHOP, database });
		expect(after.at(-1)).toEqual({ ok: true, what: "Store: every dd_ table and column is there" });
	});
});

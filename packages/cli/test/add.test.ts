import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { shadcnBase } from "../src/add";
import { run } from "../src/cli";

async function host(files: Record<string, string>) {
	const cwd = await mkdtemp(join(tmpdir(), "dd-add-"));
	await Promise.all(Object.entries(files).map(([name, text]) => writeFile(join(cwd, name), text)));
	const out: string[] = [];
	const err: string[] = [];
	const io = { cwd, out: (l: string) => out.push(l), err: (l: string) => err.push(l) };
	return { io, out, err };
}

const APP = JSON.stringify({ dependencies: { react: "^19.1.0", "derive-dashboards": "^0.2.0" } });

describe("add filter-bar", () => {
	it("adds the shadcn item where the app has components.json", async () => {
		const { io, out } = await host({ "components.json": "{}", "package.json": APP });
		expect(await run(["add", "filter-bar", "--dry-run"], io)).toBe(0);
		const text = out.join("\n");
		expect(text).toMatch(/npx shadcn@4\.23\.0 add .*registry[/\\]filter-bar\.json/u);
		expect(text).toContain("components={{ FilterBar: DashboardFilterBar }}");
	});

	it("adds the copy to Base UI and Radix apps, and refuses React Aria with a way forward", async () => {
		const base = await host({ "components.json": '{"style":"base-nova"}', "package.json": APP });
		expect(await run(["add", "filter-bar", "--dry-run"], base.io)).toBe(0);
		expect(base.out.join("\n")).toContain("shadcn on Base UI");
		const radix = await host({ "components.json": '{"style":"radix-nova"}', "package.json": APP });
		expect(await run(["add", "filter-bar", "--dry-run"], radix.io)).toBe(0);
		expect(radix.out.join("\n")).toContain("shadcn on Radix");
		const aria = await host({ "components.json": '{"base":"aria"}', "package.json": APP });
		expect(await run(["add", "filter-bar", "--dry-run"], aria.io)).toBe(2);
		expect(aria.err.join("\n")).toContain("on React Aria");
		expect(aria.err.join("\n")).toContain("Keep the built-in bar");
	});

	it.each([
		['{"style":"default"}', "radix"],
		['{"style":"new-york"}', "radix"],
		['{"style":"new-york-v4"}', "radix"],
		['{"style":"radix-nova"}', "radix"],
		['{"style":"radix-maia"}', "radix"],
		['{"style":"base-nova"}', "base"],
		['{"style":"base-vega"}', "base"],
		['{"style":"aria-nova"}', "aria"],
		['{"base":"aria","style":"new-york"}', "aria"],
		["{}", "radix"],
	])("reads %s as on %s", async (config, base) => {
		const { io } = await host({ "components.json": config });
		expect(shadcnBase(io.cwd)).toBe(base);
	});

	it("says the built-in bar is already there where the app has no shadcn", async () => {
		const { io, out } = await host({ "pnpm-lock.yaml": "", "package.json": APP });
		expect(await run(["add", "filter-bar", "--dry-run"], io)).toBe(0);
		expect(out.join("\n")).toContain("Every dashboard already has the filter bar");
		expect(out.join("\n")).not.toContain("pnpm add");
	});

	it("needs no config file and refuses an item it does not know", async () => {
		const { io, err } = await host({});
		expect(await run(["add", "sidebar"], io)).toBe(2);
		expect(err.join("\n")).toContain("add knows one item: filter-bar");
	});

	it("refuses a folder with no package.json, so nothing installs into a parent project", async () => {
		const { io, out, err } = await host({});
		expect(await run(["add", "filter-bar", "--dry-run"], io)).toBe(2);
		expect(err.join("\n")).toContain("There is no package.json");
		expect(out.join("\n")).not.toContain("Last step");
	});

	it("refuses React 18 and an app without the library, saying what to do", async () => {
		const old = await host({
			"package.json": JSON.stringify({
				dependencies: { react: "^18.3.1", "derive-dashboards": "^0.2.0" },
			}),
		});
		expect(await run(["add", "filter-bar"], old.io)).toBe(2);
		expect(old.err.join("\n")).toContain("needs React 19");
		const none = await host({
			"package.json": JSON.stringify({ dependencies: { react: "^19.0.0" } }),
		});
		expect(await run(["add", "filter-bar"], none.io)).toBe(2);
		expect(none.err.join("\n")).toContain("npm install derive-dashboards");
	});

	it("works on another folder with --cwd", async () => {
		const app = await host({ "package.json": APP, "components.json": "{}" });
		const here = await host({});
		expect(await run(["add", "filter-bar", "--dry-run", "--cwd", app.io.cwd], here.io)).toBe(0);
		expect(here.out.join("\n")).toContain("components={{ FilterBar: DashboardFilterBar }}");
	});

	it("updates a copied shadcn bar only with --overwrite, and says how", async () => {
		const app = await host({ "package.json": APP, "components.json": "{}" });
		await (await import("node:fs/promises")).mkdir(join(app.io.cwd, "components"));
		await writeFile(join(app.io.cwd, "components/filter-bar.tsx"), "// mine");
		expect(await run(["add", "filter-bar", "--dry-run"], app.io)).toBe(0);
		expect(app.out.join("\n")).toContain("run again with --overwrite");
		const again = await host({ "package.json": APP, "components.json": "{}" });
		expect(await run(["add", "filter-bar", "--dry-run", "--overwrite"], again.io)).toBe(0);
		expect(again.out.join("\n")).toMatch(/filter-bar\.json --overwrite --yes/u);
	});
});

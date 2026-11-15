import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { run } from "../src/cli";

async function host(files: Record<string, string>) {
	const cwd = await mkdtemp(join(tmpdir(), "dd-add-"));
	await Promise.all(Object.entries(files).map(([name, text]) => writeFile(join(cwd, name), text)));
	const out: string[] = [];
	const err: string[] = [];
	const io = { cwd, out: (l: string) => out.push(l), err: (l: string) => err.push(l) };
	return { io, out, err };
}

describe("add filter-bar", () => {
	it("adds the shadcn item where the app has components.json", async () => {
		const { io, out } = await host({ "components.json": "{}" });
		expect(await run(["add", "filter-bar", "--dry-run"], io)).toBe(0);
		const text = out.join("\n");
		expect(text).toMatch(/npx shadcn@latest add .*registry[/\\]filter-bar\.json/u);
		expect(text).toContain("components={{ FilterBar: DashboardFilterBar }}");
	});

	it("installs the prebuilt bar's packages with the app's package manager otherwise", async () => {
		const { io, out } = await host({ "pnpm-lock.yaml": "" });
		expect(await run(["add", "filter-bar", "--dry-run"], io)).toBe(0);
		const text = out.join("\n");
		expect(text).toContain(
			"pnpm add radix-ui cmdk react-day-picker lucide-react cn class-variance-authority",
		);
		expect(text).toContain('import "derive-dashboards/filter-bar/filter-bar.css";');
		expect(text).toContain("components={{ FilterBar }}");
	});

	it("needs no config file and refuses an item it does not know", async () => {
		const { io, err } = await host({});
		expect(await run(["add", "sidebar"], io)).toBe(2);
		expect(err.join("\n")).toContain("add knows one item: filter-bar");
	});
});

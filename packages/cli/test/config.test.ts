import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config";

describe("the config module", () => {
	it("loads the way an app would: an import without an extension, and an enum", async () => {
		const cwd = await mkdtemp(join(tmpdir(), "dd-config-"));
		await writeFile(join(cwd, "names.ts"), 'export enum Name { Main = "main" }\n');
		await writeFile(
			join(cwd, "derive-dashboards.config.ts"),
			'import { Name } from "./names";\nexport default { model: undefined, close: undefined, id: Name.Main };\n',
		);
		const config = await loadConfig(cwd);
		expect(Reflect.get(config, "id")).toBe("main");
	});

	it("says where it looked and what to make when there is none", async () => {
		const cwd = await mkdtemp(join(tmpdir(), "dd-none-"));
		await expect(loadConfig(cwd)).rejects.toThrow(
			/There is no derive-dashboards\.config\.ts in .*defineConfig/u,
		);
	});
});

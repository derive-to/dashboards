import { describe, expect, it } from "vitest";
import { run } from "../src/index";

/** What a person sees when the command line is wrong, or when they ask for help. */
function output() {
	const out: string[] = [];
	const err: string[] = [];
	return {
		out,
		err,
		io: { cwd: "", out: (l: string) => out.push(l), err: (l: string) => err.push(l) },
	};
}

describe("the command line", () => {
	it("prints the usage for --help, -h and help, and exits 0", async () => {
		for (const argv of [["--help"], ["-h"], ["help"]]) {
			const o = output();
			// oxlint-disable-next-line no-await-in-loop -- one at a time
			expect(await run(argv, o.io, {})).toBe(0);
			expect(o.out[0]).toContain("Usage: derive-dashboards");
		}
	});

	it("names a flag or a command it does not know, with the usage, and exits 2", async () => {
		const flag = output();
		expect(await run(["check", "--bogus"], flag.io, {})).toBe(2);
		expect(flag.err[0]).toMatch(/--bogus[\s\S]*Usage: derive-dashboards/u);
		const command = output();
		expect(await run(["bogus"], command.io, {})).toBe(2);
		expect(command.err[0]).toMatch(/^Unknown command "bogus"\.[\s\S]*Usage/u);
	});

	it("says where the model goes when the config has none", async () => {
		const o = output();
		expect(await run(["check"], o.io, {})).toBe(2);
		expect(o.err[0]).toContain("Add `model` to defineConfig");
	});
});

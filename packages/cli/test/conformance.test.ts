import { describe, expect, it } from "vitest";
import { run } from "../src/index";

/** `check --conformance` loads a host module, fills its store, and runs the kit against it. */
function output() {
	const out: string[] = [];
	const err: string[] = [];
	return {
		io: {
			cwd: import.meta.dirname,
			out: (l: string) => out.push(l),
			err: (l: string) => err.push(l),
		},
		out,
		err,
	};
}

describe("check --conformance", () => {
	it("passes a host that keeps the contract, after loading the kit's dataset into it", async () => {
		const { io, out, err } = output();
		expect(await run(["check", "--conformance", "hosts/memory.ts"], io)).toBe(0);
		expect(err).toEqual([]);
		expect(out.join("\n")).toMatch(/keeps the contract: (\d+) of \1 cases/u);
	}, 60_000);

	it("fails a host that leaks across tenants, naming the cases and both answers", async () => {
		const { io, out, err } = output();
		expect(await run(["check", "--conformance", "hosts/leaky.ts"], io)).toBe(1);
		expect(err.join("\n")).toMatch(/asked by an owner of o2[\s\S]*expected[\s\S]*got/u);
		expect(out.join("\n")).toMatch(/cases differ from the oracle/u);
	}, 60_000);

	it("says what the module must export when it is not a host", async () => {
		const { io, err } = output();
		expect(await run(["check", "--conformance", "../src/config.ts"], io)).toBe(2);
		expect(err.join("\n")).toMatch(/must export `source`/u);
	});
});

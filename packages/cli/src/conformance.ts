import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import {
	type ConformanceHost,
	checkConformance,
	type Mismatch,
} from "@derive-dashboards/core/conformance";

type Io = { cwd: string; out: (line: string) => void; err: (line: string) => void };

const isObject = (value: unknown): value is Record<string, unknown> =>
	typeof value === "object" && value !== null;

/** A module's host: its default export, or its own `source` and `load` exports. */
function hostOf(module: unknown, path: string): ConformanceHost {
	const candidate = isObject(module) && isObject(module.default) ? module.default : module;
	const source = isObject(candidate) ? candidate.source : undefined;
	const load = isObject(candidate) ? candidate.load : undefined;
	const custom =
		isObject(source) && source.kind === "custom" && typeof source.answer === "function";
	if (!custom || (load !== undefined && typeof load !== "function"))
		throw new Error(
			`${path} must export \`source\` (a customSource({ answer, records })) and, to fill your store with the kit's dataset first, \`load(dataset)\`.`,
		);
	// Checked just above: a custom source, and a function or nothing for `load`.
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion
	return candidate as ConformanceHost;
}

/** One mismatch: the case, then what the oracle and the host answered. */
function describe(m: Mismatch): string[] {
	return [
		`  ${m.name}`,
		`    expected ${JSON.stringify(m.expected)}`,
		`    got      ${JSON.stringify(m.got)}`,
	];
}

/**
 * Runs the conformance kit against the host module at `path`: its custom source answers every
 * case, compared with the oracle. 0 when every case matches, 1 when one does not.
 */
export async function checkHost(io: Io, path: string): Promise<number> {
	const module: unknown = await import(pathToFileURL(resolve(io.cwd, path)).href);
	const report = await checkConformance(hostOf(module, path));
	for (const line of report.mismatches.slice(0, 20).flatMap((m) => describe(m))) io.err(line);
	const more = report.mismatches.length - 20;
	if (more > 0) io.err(`  ... and ${more} more.`);
	io.out(
		report.mismatches.length === 0
			? `The custom source keeps the contract: ${report.passed} of ${report.cases} cases match the oracle.`
			: `${report.mismatches.length} of ${report.cases} cases differ from the oracle.`,
	);
	return report.mismatches.length === 0 ? 0 : 1;
}

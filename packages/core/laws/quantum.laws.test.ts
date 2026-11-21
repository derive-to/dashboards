import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { EngineError } from "../src/engine/index";
import { requestInstant } from "../src/index";
import { dashOptionIssues } from "../src/schema/index";
import { MICROS_PER_SECOND } from "../src/time/instant";
import { INSTANTS } from "../src/time/text-time";

// Law: "now floored to the quantum" has one owner, `requestInstant`. It is the floor of now to a
// whole quantum, for every instant held and every quantum; a quantum that is not a whole number
// of seconds, 1 or more, is refused at start by the options schema and never guessed (a caller of
// the engine that skips the schema meets `EngineError` QUANTUM_INVALID). The server's cache key
// and the engine both read this instant (`derive-dashboards/test/cache-now.laws.test.ts`).

const moment = (micros: bigint) => ({ epochNanoseconds: micros * 1000n });
const instant = fc.bigInt({ min: INSTANTS.from, max: INSTANTS.to - 1n });
const quantum = fc.integer({ min: 1, max: 400 * 86_400 });

describe("a quantum", () => {
	it("is a whole number of seconds, 1 or more; anything else is refused, absent is the default", () => {
		const good: unknown[] = [undefined, 1, 60, 86_400, Number.MAX_SAFE_INTEGER];
		const bad: unknown[] = [
			0,
			-60,
			0.5,
			59.9,
			Number.NaN,
			Number.POSITIVE_INFINITY,
			2 ** 53,
			"60",
			null,
			60n,
		];
		const refused = (q: unknown) =>
			dashOptionIssues({ cache: q === undefined ? {} : { quantum: q } }).some(
				(issue) => issue.path.join(".") === "cache.quantum",
			);
		expect(good.filter((q) => refused(q))).toEqual([]);
		expect(bad.filter((q) => !refused(q))).toEqual([]);
		const thrown = bad
			.filter((q): q is number => typeof q === "number")
			.filter((q) => {
				try {
					requestInstant(new Date(0), q);
					return true;
				} catch (error) {
					return !(error instanceof EngineError && error.code === "QUANTUM_INVALID");
				}
			});
		expect(thrown).toEqual([]);
	});
});

describe("the request's instant", () => {
	it("is now floored to a whole quantum: at or before now, less than one quantum before", () => {
		fc.assert(
			fc.property(instant, quantum, (t, q) => {
				const at = requestInstant(moment(t), q);
				const size = BigInt(q) * MICROS_PER_SECOND;
				return at <= t && t - at < size && ((at % size) + size) % size === 0n;
			}),
			{ numRuns: 5000 },
		);
	});

	it("is now itself, to the microsecond, with no quantum", () => {
		fc.assert(fc.property(instant, (t) => requestInstant(moment(t)) === t));
	});
});

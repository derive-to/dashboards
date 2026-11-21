import * as fc from "fast-check";
import type { FunnelStep, Value } from "../src/index";
import { keyed, names, rowsOf, settled, values } from "./arbitraries";

// The steps every law of a funnel is run over, made to try the rates and the values a reader
// cannot tell apart: steps as a host might send them, now and then one a hair off the step
// before, flat funnels, and steps that all read alike.

/** A step as a host might send it: any name, any value. */
const step: fc.Arbitrary<FunnelStep<Value>> = fc.record({ label: names, value: values });

/**
 * Steps too small for any measure to write apart (each "0", "$0" or "0%"), whose rates are any:
 * a step may halve and still read as the one before it, and is then no drop.
 */
const alikeSteps: fc.Arbitrary<FunnelStep<Value>[]> = keyed(
	fc.array(fc.record({ label: names, value: fc.double({ min: 0, max: 4e-5, noNaN: true }) }), {
		minLength: 3,
		maxLength: 8,
	}),
);

/** How far a step is off the one before, as a share: a hair, so its rate reads as 100%. */
const hair = fc.double({ min: -6e-4, max: 6e-4, noNaN: true });

/** Steps in order, each a hair off the step before when it is given a share, else as given. */
function offBefore(
	list: readonly (readonly [FunnelStep<Value>, number | null])[],
): FunnelStep<Value>[] {
	const out: FunnelStep<Value>[] = [];
	for (const [given, off] of list) {
		const before = settled(out.at(-1)?.value ?? null);
		out.push({
			...given,
			value: off === null || before === null ? given.value : before * (1 + off),
		});
	}
	return out;
}

/** Steps, each a hair off the step before when `off` gives a share. */
const stepsNear = (off: fc.Arbitrary<number | null>): fc.Arbitrary<FunnelStep<Value>[]> =>
	keyed(rowsOf(fc.tuple(step, off)).map((list) => offBefore(list)));

/**
 * Steps as given, now and then one a hair off the step before, flat funnels where every step
 * is, and steps that all read alike: a rate that reads as 100% is often tried, a funnel with no
 * drop as read, and drops in rate between values a reader cannot tell apart.
 */
export const stepLists = fc.oneof(
	stepsNear(fc.oneof({ weight: 3, arbitrary: fc.constant(null) }, { weight: 1, arbitrary: hair })),
	stepsNear(hair),
	alikeSteps,
);

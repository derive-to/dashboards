import { BUCKET_CASES } from "./cases-buckets";
import { CORE_CASES } from "./cases-core";
import { DERIVED_CASES } from "./cases-derived";
import { DRILL_CASES } from "./cases-drill";
import { FILTER_CASES } from "./cases-filters";
import { NUMBER_CASES } from "./cases-numbers";
import { SEGMENT_CASES } from "./cases-segments";
import { TIME_CASES } from "./cases-time";

export type { ConformanceCase } from "./helpers";
export { OWNER } from "./helpers";

export const CASES = [
	...CORE_CASES,
	...TIME_CASES,
	...FILTER_CASES,
	...NUMBER_CASES,
	...DERIVED_CASES,
	...BUCKET_CASES,
	...SEGMENT_CASES,
	...DRILL_CASES,
];

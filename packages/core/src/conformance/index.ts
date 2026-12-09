// The custom data layer's conformance kit: a host runs it against its own `answer` and
// `records` to prove they keep the contract, including tenant isolation and row policy. Also the
// reference custom source (`memorySource`) and the helpers a host in TypeScript can build on.

export { readExact } from "../exact/stored";
export { evaluateLeaf as leafHolds } from "../oracle/filter";
export { bucketLabel } from "../time/bucket";
// How core reads a date and a naive time and places wall time in a zone, for a kit's own laws
// (charts' buckets) to hold itself to.
export { parseDate, parseNaiveTime } from "../time/instant";
export { readTime, timeValue } from "../time/stored";
export { offsetSegments, resolveNaive, startOfDate } from "../time/zone";
export { fold as foldCase } from "../value/casefold";
export { compareValues } from "../value/compare";
export type { KitCase } from "./cases";
export {
	type ConformanceHost,
	type ConformanceReport,
	checkConformance,
	type Mismatch,
} from "./check";
export { DATASET, tablesOf } from "./dataset";
export { memorySource } from "./memory/source";
export {
	checkProvider,
	type ProviderCheck,
	type ProviderDifference,
} from "./provider-check";

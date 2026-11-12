import { CORE_CASES } from "./cases-core";
import { FILTER_CASES } from "./cases-filters";
import { TIME_CASES } from "./cases-time";

export type { ConformanceCase } from "./helpers";
export { OWNER } from "./helpers";

export const CASES = [...CORE_CASES, ...TIME_CASES, ...FILTER_CASES];

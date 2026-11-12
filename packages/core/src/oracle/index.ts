export { fold } from "../value/casefold";
export { type DataRow, OracleError, type OracleInput, type SourceRow } from "./data";
export { evaluate, type OracleResult } from "./evaluate";
export { type Collation, compare, evaluateLeaf, VALUES } from "./filter";
export {
	compareKeys,
	type Group,
	groupRows,
	type Key,
	type LevelOptions,
	type Levels,
	levels,
} from "./levels";
export { type Logic, leaf, POSITIVE } from "./logic";
export { evaluateFilter, type RowReader } from "./tree";
export { visibleRows } from "./visible";

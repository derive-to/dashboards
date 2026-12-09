// Local answers: tiles answered in the browser from grouped rows the server read once.
export { type LocalPlan, planLocal, type TilePlan, tileForSlice } from "./plan";
export {
	answerLocally,
	type Column,
	type Fit,
	localFit,
	type Slice,
	type SliceRows,
	sliceQuery,
	sliceRows,
	type Unfit,
} from "./slice";

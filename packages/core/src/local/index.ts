// Local answers: tiles answered in the browser from grouped rows the server read once.
export { type LocalPlan, planLocal, type TilePlan, tileForSlice } from "./plan";
export {
	andOf,
	answerLocally,
	type Column,
	type Fit,
	localFit,
	type Slice,
	type SliceRows,
	sliceQuery,
	sliceRows,
	splitPicked,
	type Unfit,
} from "./slice";

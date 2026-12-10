// Local answers: tiles answered in the browser from grouped rows the server read once.
export { localMembers, localModel } from "./model";
export {
	controlMembers,
	type LocalPlan,
	planLocal,
	sliceInstant,
	type TilePlan,
	tileForSlice,
} from "./plan";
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
export { type HeldSlice, localTile } from "./tile";

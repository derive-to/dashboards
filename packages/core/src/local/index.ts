// Local answers: tiles answered in the browser from grouped rows the server read once.

export { andOf } from "../query/filter";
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

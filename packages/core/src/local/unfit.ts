// Why a tile is answered by the server rather than from a slice: a type and the list of it,
// with no import, so the answer schema a client checks reads it without the local engine.

/** Why a tile is answered by the server, not locally. */
export type Unfit =
	/** A parameter: only the host's engine reads one. */
	| "params"
	/** No time dimension: a slice is read by day. */
	| "no-time"
	/** By the hour or minute: a slice holds whole days. */
	| "grain"
	/** A measure whose groups do not combine: a percentile, a distinct count, an average. */
	| "measure"
	/**
	 * A dimension through a join, of time values, with parameters, or compared without case (its
	 * label is the least spelling of the rows read, which a slice of other rows does not keep).
	 */
	| "dimension"
	/** Other, where the host gives none. */
	| "other"
	/** A range, or its comparison, that starts or ends inside a day. */
	| "range"
	/** More fields or measures than one read takes. */
	| "wide"
	/**
	 * A total, Other or a share of the whole over a field whose groups do not add up: the whole
	 * is not the sum of its groups, so it is read from the rows, on the server.
	 */
	| "overlap"
	/** The tile does not compose (an unknown widget, a pick that does not fit): the server says why. */
	| "compose"
	/** A filter control is picked that the browser cannot apply as the server does (`TilePlan`). */
	| "control"
	/** The widget counts its days in a zone of its own, or draws other queries beside "main". */
	| "own"
	/** Its slice was refused or cut short, or the client's model lacks a member it reads. */
	| "refused"
	/** The host serves no slices (`query.slices` is not true). */
	| "off";

/** Every `Unfit`, for the schema a client checks a slices answer with. */
export const UNFITS = [
	"params",
	"no-time",
	"grain",
	"measure",
	"dimension",
	"other",
	"range",
	"wide",
	"overlap",
	"compose",
	"control",
	"own",
	"refused",
	"off",
] as const satisfies readonly Unfit[];

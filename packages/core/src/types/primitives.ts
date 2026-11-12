import type { IssueCode } from "../error/codes";

export type Awaitable<T> = T | Promise<T>;

/** A value a filter can compare against or a cell can hold before exact-number encoding. */
export type Primitive = string | number | boolean | null;

/** An IANA time zone name, such as "America/Los_Angeles". */
export type IanaZone = string;

/** An instant as text time with its offset, or, as a range end, a date meaning its first instant. */
export type IsoInstant = string;

/** First day of the week: 0 is Sunday, 1 is Monday, 6 is Saturday. */
export type WeekStart = 0 | 1 | 6;

/** A physical column name of a source's table. */
export type Column = string;

export type SourceName = string;
export type JoinName = string;
export type MeasureName = string;
export type DimensionName = string;
export type PolicyName = string;
export type ConnectionId = string;
export type TenantKey = string;

/** A problem found by a check. Checks return every issue they find; they do not stop at the first. */
export type Issue = {
	code: IssueCode;
	message: string;
	/** Where the problem is, as a path of keys from the root of the checked value. */
	path: readonly (string | number)[];
};

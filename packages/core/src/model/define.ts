import type { Issue } from "../types/primitives";
import type { Model } from "./types";
import { validateModel } from "./validate/index";

/**
 * Declares a model. The literal is kept exactly, so member ids such as `"job.spend"` are
 * known to the type checker. Throws if the model is not valid.
 */
export function defineModel<const M extends Model>(model: M): M {
	const issues = validateModel(model);
	if (issues.length > 0) {
		throw new ModelError(issues);
	}
	return model;
}

/** Thrown by `defineModel`: `code` is `MODEL_INVALID`, and each issue keeps its own code. */
export class ModelError extends Error {
	readonly code = "MODEL_INVALID";
	readonly issues: readonly Issue[];
	constructor(issues: readonly Issue[]) {
		const lines = issues.map((i) => `  ${i.path.join(".")}: ${i.message} [${i.code}]`);
		super(`The model is not valid:\n${lines.join("\n")}`);
		this.name = "ModelError";
		this.issues = issues;
	}
}

type Sources<M extends Model> = M["sources"];

/** The names of a model's sources. */
export type SourceNameOf<M extends Model> = keyof Sources<M> & string;

/** `source.measure`, for the sources in `S`. */
export type MeasureId<M extends Model, S extends SourceNameOf<M> = SourceNameOf<M>> = {
	[K in S]: `${K}.${keyof Sources<M>[K]["measures"] & string}`;
}[S];

/**
 * The dimension names an id may end in, by source: every dimension of each, unless a caller
 * keeps fewer (those holding one type of value, for a filter's fields).
 */
type DimensionNames<M extends Model> = {
	[K in SourceNameOf<M>]: keyof Sources<M>[K]["dimensions"] & string;
};

type Names<M extends Model> = Record<SourceNameOf<M>, string>;

/** `source.dimension`: a dimension the source owns, among the names `N` keeps. */
export type OwnDimensionId<
	M extends Model,
	S extends SourceNameOf<M> = SourceNameOf<M>,
	N extends Names<M> = DimensionNames<M>,
> = {
	[K in S]: `${K}.${N[K]}`;
}[S];

type Targets<K extends string, J, N> =
	J extends Record<string, { to: string }>
		? {
				[X in keyof J & string]: J[X]["to"] extends keyof N
					? `${K}.${X}.${N[J[X]["to"]] & string}`
					: never;
			}[keyof J & string]
		: never;

/**
 * `source.join.dimension`: a dimension reached through a named join, among the names `N`
 * keeps. Naming the join keeps two joins to one target apart (`created_by` and `assigned_to`
 * both reaching `user`). A named path also reaches just one source. This is the one walk of a model's joins in the types:
 * a type that wants fewer ids narrows `N`, and does not walk them again.
 */
export type JoinedDimensionId<
	M extends Model,
	S extends SourceNameOf<M> = SourceNameOf<M>,
	N extends Names<M> = DimensionNames<M>,
> = {
	[K in S]: Targets<K, Sources<M>[K]["joins"], N> | Targets<K, Sources<M>[K]["paths"], N>;
}[S];

export type DimensionId<
	M extends Model,
	S extends SourceNameOf<M> = SourceNameOf<M>,
	N extends Names<M> = DimensionNames<M>,
> = OwnDimensionId<M, S, N> | JoinedDimensionId<M, S, N>;

/** Every id a query, filter, order or formula may name. */
export type MemberId<M extends Model> = MeasureId<M> | DimensionId<M>;

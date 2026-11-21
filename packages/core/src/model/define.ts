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

/** `source.dimension`: a dimension the source owns. */
export type OwnDimensionId<M extends Model, S extends SourceNameOf<M> = SourceNameOf<M>> = {
	[K in S]: `${K}.${keyof Sources<M>[K]["dimensions"] & string}`;
}[S];

/**
 * `source.join.dimension`: a dimension reached through a named join. Naming the join keeps
 * two joins to one target apart (`created_by` and `assigned_to` both reaching `user`).
 * One hop only.
 */
export type JoinedDimensionId<M extends Model, S extends SourceNameOf<M> = SourceNameOf<M>> = {
	[K in S]: Sources<M>[K] extends { joins: infer J extends Record<string, { to: string }> }
		? {
				[N in keyof J & string]: J[N]["to"] extends SourceNameOf<M>
					? `${K}.${N}.${keyof Sources<M>[J[N]["to"]]["dimensions"] & string}`
					: never;
			}[keyof J & string]
		: never;
}[S];

export type DimensionId<M extends Model, S extends SourceNameOf<M> = SourceNameOf<M>> =
	| OwnDimensionId<M, S>
	| JoinedDimensionId<M, S>;

/** Every id a query, filter, order or formula may name. */
export type MemberId<M extends Model> = MeasureId<M> | DimensionId<M>;

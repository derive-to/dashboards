import { z } from "zod";
import { strict } from "../src/schema/strict";

/**
 * A walk over every schema a schema is made of, for the strictness laws: here and in the server
 * package, which checks the bodies it builds the same way.
 */

/** The unknown-key message of the one strict-object mechanism, compared by identity. */
const UNKNOWN_KEYS = strict({}).def.error;

/** The schemas one level down: an object's fields, a lazy's target, and every schema in its def. */
function children(schema: z.ZodType): unknown[] {
	if (schema instanceof z.ZodLazy) return [schema.def.getter()];
	const shape: unknown[] = schema instanceof z.ZodObject ? Object.values(schema.shape) : [];
	const parts: unknown[] = Object.values(schema.def);
	return [
		...shape,
		...parts.flatMap((part) => (Array.isArray(part) ? Array.from<unknown>(part) : [part])),
	];
}

/** Every schema a schema reaches, itself first, each once. */
function schemasIn(root: unknown): z.ZodType[] {
	const seen = new Set<z.ZodType>();
	const pending: unknown[] = [root];
	while (pending.length > 0) {
		const next = pending.pop();
		if (!(next instanceof z.ZodType) || seen.has(next)) continue;
		seen.add(next);
		pending.push(...children(next));
	}
	return [...seen];
}

/** Every object schema a schema reaches. */
export const objectsIn = (root: unknown) =>
	schemasIn(root).filter((s): s is z.ZodObject => s instanceof z.ZodObject);

/** Every map (record) schema a schema reaches. */
export const mapsIn = (root: unknown) =>
	schemasIn(root).filter((s): s is z.ZodRecord => s instanceof z.ZodRecord);

/** Every map built by `map`: the record its `__proto__` guard reads before. */
export const guardedMapsIn = (root: unknown, guard: unknown) =>
	schemasIn(root).flatMap((s) =>
		s instanceof z.ZodPipe &&
		s.def.in instanceof z.ZodTransform &&
		s.def.in.def.transform === guard &&
		s.def.out instanceof z.ZodRecord
			? [{ map: s, record: s.def.out }]
			: [],
	);

/** Built by `strict`:no other key, and the message that names an unknown one and the key it meant. */
export const isStrict = (object: z.ZodObject) =>
	object.def.catchall instanceof z.ZodNever && object.def.error === UNKNOWN_KEYS;

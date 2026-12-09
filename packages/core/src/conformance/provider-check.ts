// A host's check that its provider keeps the `combines` and `answerMany` contract on its own
// data: each read answered alone, then as the library would send them together (merged where
// they share a key, in one `answerMany` call where the host gives one), with no fallback, so a
// fallback cannot hide a difference. Run it on stable data (a snapshot): two answers of a table
// that changed between them differ for that reason alone. It checks only the reads given.

import type { ReadContext } from "../engine/custom/request";
import { type DispatchEntry, dispatch } from "../engine/provider/dispatch";
import type { ProviderAnswer, ProviderRead, QueryProvider } from "../engine/provider/request";
import type { Model } from "../model/types";
import { canonical } from "../value/canonical";

/** One read whose answer differs, at one level: `rows`, `totals`, `whole`, `other`, `compare`, `truncated` or `refusal`. */
export type ProviderDifference = {
	read: ProviderRead;
	level: string;
	alone: unknown;
	together: unknown;
};

export type ProviderCheck = {
	/** How many reads were asked. */
	reads: number;
	/** How many host calls asked them together. */
	calls: number;
	differences: ProviderDifference[];
};

type Outcome = { answer: ProviderAnswer } | { refused: string };

async function outcomeOf(run: () => Promise<ProviderAnswer>): Promise<Outcome> {
	try {
		return { answer: await run() };
	} catch (error) {
		const code =
			typeof error === "object" && error !== null && "code" in error ? String(error.code) : "";
		return { refused: code === "" ? "failed" : code };
	}
}

/** A cell as written for comparison: a whole number, a number and a text of one value differ. */
function typed(value: unknown): unknown {
	if (typeof value === "bigint") return { bigint: value.toString() };
	if (Array.isArray(value)) return value.map((cell) => typed(cell));
	if (typeof value === "object" && value !== null)
		return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, typed(v)]));
	return value;
}

/** The levels of an answer the read asked for, which is all the contract promises. */
function levelsOf(read: ProviderRead, answer: ProviderAnswer): Record<string, unknown> {
	const { wants } = read;
	const compare = answer.compare;
	return {
		rows: answer.rows,
		...(wants.totals ? { totals: answer.totals } : {}),
		...(wants.whole ? { whole: answer.whole } : {}),
		...(wants.other ? { other: answer.other } : {}),
		...(read.compare === undefined
			? {}
			: {
					compare:
						compare === undefined
							? undefined
							: {
									rows: compare.rows,
									...(wants.totals ? { totals: compare.totals } : {}),
									...(wants.whole ? { whole: compare.whole } : {}),
								},
				}),
		truncated: answer.truncated === true,
	};
}

/** Every level at which two outcomes of one read differ. */
function differences(read: ProviderRead, alone: Outcome, together: Outcome): ProviderDifference[] {
	if ("refused" in alone || "refused" in together) {
		const a = "refused" in alone ? alone.refused : "answered";
		const b = "refused" in together ? together.refused : "answered";
		return a === b ? [] : [{ read, level: "refusal", alone: a, together: b }];
	}
	const a = levelsOf(read, alone.answer);
	const b = levelsOf(read, together.answer);
	return Object.keys({ ...a, ...b }).flatMap((level) =>
		canonical(typed(a[level]) ?? null) === canonical(typed(b[level]) ?? null)
			? []
			: [{ read, level, alone: a[level], together: b[level] }],
	);
}

/**
 * Asks `reads` of `provider` alone and then together, and gives every difference. The reads are
 * ones the library would ask (a `ProviderRead` each, as `answer` receives them); reads that
 * differ only in their measures are what `combines` merges. `model` is the host's: each read's
 * part of a merged answer is read with it, as the library reads it.
 */
export async function checkProvider(
	provider: QueryProvider,
	at: { model: Model; reads: readonly ProviderRead[]; context?: ReadContext },
): Promise<ProviderCheck> {
	const context = at.context ?? {
		signal: new AbortController().signal,
		deadline: Number.POSITIVE_INFINITY,
	};
	const alone: Outcome[] = [];
	// oxlint-disable-next-line no-await-in-loop -- one read at a time, as a host's own engine
	for (const read of at.reads) alone.push(await outcomeOf(() => provider.answer(read, context)));
	let calls = 0;
	const answer = (read: ProviderRead) => {
		calls++;
		return provider.answer(read, context);
	};
	const { answerMany } = provider;
	const entries: DispatchEntry[] = at.reads.map((read) => ({
		read,
		model: at.model,
		attempt: () => answer(read),
	}));
	const sent = dispatch(
		entries,
		{
			combines: provider.combines === true,
			one: answer,
			...(answerMany === undefined
				? {}
				: {
						many: (reads: readonly ProviderRead[]) => {
							calls++;
							return answerMany(reads, context);
						},
					}),
		},
		{ signal: context.signal, fallback: false },
	);
	const together = await Promise.all(sent.map((result) => outcomeOf(() => result)));
	return {
		reads: at.reads.length,
		calls,
		differences: at.reads.flatMap((read, i) => {
			const a = alone[i];
			const b = together[i];
			return a === undefined || b === undefined ? [] : differences(read, a, b);
		}),
	};
}

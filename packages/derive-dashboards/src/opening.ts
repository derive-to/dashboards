import type { OpenLine, TileLine } from "@derive-to/dashboards-core";
import type { CancellableLines } from "./tiles";

/** The line of one endpoint asked for beside a dashboard. */
export type BesideLine = Extract<OpenLine, { beside: string }>;

type Came = { from: number; line: BesideLine } | { from: "tiles"; next: IteratorResult<TileLine> };

/**
 * An opening's lines: what was opened, then each tile's and each other part's as it comes,
 * whichever is first, then `{ done: true }` once. A reader that stops stops the tiles' reads at
 * once (`cancel`).
 */
export function openLines(
	opened: OpenLine,
	beside: readonly Promise<BesideLine>[],
	tiles: CancellableLines<unknown> | undefined,
): AsyncGenerator<OpenLine> & { cancel: () => void } {
	return Object.assign(merged(opened, beside, tiles), {
		cancel: () => {
			tiles?.cancel?.();
		},
	});
}

async function* merged(
	opened: OpenLine,
	beside: readonly Promise<BesideLine>[],
	tiles: AsyncGenerator<unknown> | undefined,
): AsyncGenerator<OpenLine> {
	const due = new Map<Came["from"], Promise<Came>>(
		beside.map((part, from) => [from, part.then((line) => ({ from, line }))]),
	);
	const awaitTile = () => {
		if (tiles === undefined) return;
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- `/dashboards/tiles`' own lines
		const next = tiles.next() as Promise<IteratorResult<TileLine>>;
		due.set(
			"tiles",
			next.then((each) => ({ from: "tiles", next: each })),
		);
	};
	try {
		yield opened;
		awaitTile();
		while (due.size > 0) {
			// oxlint-disable-next-line no-await-in-loop -- whichever part comes next
			const came = await Promise.race(due.values());
			due.delete(came.from);
			if (came.from !== "tiles") {
				yield came.line;
				continue;
			}
			// The tiles' own `done` ends the tiles, not the opening: another part may still be out.
			if (came.next.done === true || "done" in came.next.value) continue;
			awaitTile();
			yield came.next.value;
		}
		yield { done: true };
	} finally {
		await tiles?.return(null);
	}
}

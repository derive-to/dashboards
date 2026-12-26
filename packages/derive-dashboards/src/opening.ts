import { type OpenLine, type TileLine, together } from "@derive-to/dashboards-core";
import type { CancellableLines } from "./tiles";

/** The line of one endpoint asked for beside a dashboard. */
export type BesideLine = Extract<OpenLine, { beside: string }>;

async function* alone(line: Promise<BesideLine>): AsyncGenerator<OpenLine> {
	yield await line;
}

/** The tiles' own lines but their `done`, which ends the tiles and not the opening. */
async function* tilesOnly(
	tiles: Promise<AsyncGenerator<unknown> | undefined>,
): AsyncGenerator<OpenLine> {
	const lines = await tiles;
	if (lines === undefined) return;
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- `/dashboards/tiles`' own lines
	for await (const line of lines as AsyncGenerator<TileLine>) if (!("done" in line)) yield line;
}

async function* linesOf(
	opened: OpenLine,
	rest: readonly AsyncGenerator<OpenLine>[],
): AsyncGenerator<OpenLine> {
	yield opened;
	yield* together(rest);
	yield { done: true };
}

/**
 * An opening's lines: what was opened, then each tile's and each other part's as it comes,
 * whichever is first, then `{ done: true }` once. No part waits for another, or holds up what was
 * opened. A reader that stops stops the tiles' reads at once (`cancel`).
 */
export function openLines(
	opened: OpenLine,
	beside: readonly Promise<BesideLine>[],
	tiles: Promise<CancellableLines<unknown> | undefined>,
): AsyncGenerator<OpenLine> & { cancel: () => void } {
	const rest = [...beside.map((line) => alone(line)), tilesOnly(tiles)];
	return Object.assign(linesOf(opened, rest), {
		cancel: () => {
			void tiles.then((lines) => lines?.cancel?.());
		},
	});
}

import type { Outbox } from "./outbox";

// Where a browser keeps the edits the server does not have yet, so a reload or a closed tab
// loses none. Each open page writes under a name of its own; the page that opens the draft next
// takes in what any of them left. Only for a viewer the host names (`viewerKey`): without one, a
// shared browser could hand one person's edits to the next.

export type Kept = {
	/** The edits left for this draft; those left for an earlier one are dropped. */
	take: (generation: number) => Outbox;
	put: (generation: number, held: Outbox) => void;
};

const NOTHING: Kept = {
	take: () => [],
	put: () => {
		// Kept in the page alone.
	},
};

/** The browser's storage, or none where the page may not use it. */
function storage(): Storage | undefined {
	try {
		return globalThis.localStorage;
	} catch {
		return undefined;
	}
}

type Saved = { generation: number; held: Outbox };

/** What was written, if it is what `put` writes: another build's, or a cut one, is none. */
function readSaved(text: string | null): Saved | undefined {
	try {
		const saved: unknown = JSON.parse(text ?? "null");
		const whole =
			typeof saved === "object" && saved !== null && "generation" in saved && "held" in saved;
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- written by `put` under this name; the server checks every command it is sent
		return whole && Array.isArray(saved.held) ? (saved as Saved) : undefined;
	} catch {
		return undefined;
	}
}

export function keptEdits(viewerKey: string | undefined, dashboardId: string): Kept {
	const store = viewerKey === undefined || viewerKey === "" ? undefined : storage();
	if (store === undefined) return NOTHING;
	const prefix = `dd-edits:${JSON.stringify([viewerKey, dashboardId])}:`;
	const mine = `${prefix}${crypto.randomUUID()}`;
	return {
		take: (generation) => {
			const names = Object.keys(store).filter((name) => name.startsWith(prefix));
			const left = names.map((name) => readSaved(store.getItem(name)));
			for (const name of names) if (name !== mine) store.removeItem(name);
			return left.flatMap((saved) => (saved?.generation === generation ? saved.held : []));
		},
		put: (generation, held) => {
			try {
				if (held.length === 0) store.removeItem(mine);
				else store.setItem(mine, JSON.stringify({ generation, held } satisfies Saved));
			} catch {
				// A full store keeps them in the page alone.
			}
		},
	};
}

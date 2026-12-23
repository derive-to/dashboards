import type { DESKS } from "./kinds.ts";

// The newsroom's own server: it knows nothing of dashboards.

type Story = { id: string; desk: string; title: string; readers: number; edited: string };

const TITLES = [
	"Bridge reopens after winter repairs",
	"Night buses to run until three",
	"Harbour pool gets a roof",
	"Market moves to the old station",
	"School kitchens go electric",
	"Council backs the river path",
];

const ALL: readonly Story[] = TITLES.flatMap((title, i) =>
	["city", "sport", "culture"].map((desk, j) => ({
		id: `${desk}-${i}`,
		desk,
		title: j === 0 ? title : `${title} (${desk})`,
		readers: 100 + ((i * 37 + j * 11) % 60) * 25,
		edited: new Date(Date.UTC(2026, 11, 20 - i, 9)).toISOString(),
	})),
);

export type Asked = { desk: (typeof DESKS)[number]; by?: string; down?: boolean; most?: number };

/** A desk's stories in an order, the first of them, and how many there are. */
export function storiesOf({ desk, by = "edited", down = true, most = 4 }: Asked) {
	const key = by === "readers" || by === "title" ? by : "edited";
	const way = down ? -1 : 1;
	const all = ALL.filter((story) => story.desk === desk).toSorted((a, b) =>
		a[key] === b[key] ? 0 : (a[key] < b[key] ? -1 : 1) * way,
	);
	return { stories: all.slice(0, most), count: all.length };
}

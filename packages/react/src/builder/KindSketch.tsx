import type { ReactNode } from "react";

// A small drawing of each chart kind, for the builder's first screen: before a measure is
// picked there is nothing to draw, so the place of the chart shows what the picked kind will
// look like. Shapes only, in the theme's quiet ink: it is for the eye, and says nothing a
// screen reader needs (the kind's own line says it in words).

const BARS = [22, 34, 28, 46, 40, 58];
const ROWS = [10, 24, 38, 52];
const SHADES = [0.25, 0.45, 0.35, 0.7, 0.3, 0.55, 0.8, 0.5, 0.4, 0.65, 0.9, 0.6];
const TREND = "6,54 24,44 42,48 60,30 78,34 96,18 114,22";

/** Columns standing on a baseline. */
const columns = BARS.map((tall, at) => (
	<rect key={tall} x={8 + at * 18} y={64 - tall} width={12} height={tall} rx={2} />
));

/** A line through a few points, drawn and not filled. */
const line = (points: string, key = "line") => (
	<polyline key={key} points={points} fill="none" stroke="currentColor" strokeWidth={2.5} />
);

/** Rows of a table: a heading and three columns of figures. */
const table = ROWS.flatMap((y, row) =>
	[8, 56, 88].map((x, column) => (
		<rect
			key={`${String(y)}-${String(x)}`}
			x={x}
			y={y}
			width={column === 0 ? 36 : 24}
			height={6}
			rx={2}
			opacity={row === 0 ? 0.45 : 1}
		/>
	)),
);

/** Rows of a list: who, what under it, and a figure at the end. */
const list = ROWS.map((y) => (
	<g key={y}>
		<circle cx={13} cy={y + 5} r={5} />
		<rect x={24} y={y} width={52} height={4} rx={2} />
		<rect x={24} y={y + 7} width={34} height={3} rx={1.5} opacity={0.5} />
		<rect x={98} y={y + 2} width={14} height={5} rx={2} opacity={0.5} />
	</g>
));

/** A grid of cells, each shaded by its value. */
const grid = SHADES.map((shade, at) => (
	<rect
		key={String(at)}
		x={8 + (at % 4) * 27}
		y={8 + Math.floor(at / 4) * 20}
		width={24}
		height={17}
		rx={3}
		opacity={shade}
	/>
));

/** Steps in order, each shorter than the one before. */
const steps = [104, 78, 52, 30].map((wide, at) => (
	<rect key={wide} x={8} y={8 + at * 15} width={wide} height={10} rx={2} opacity={1 - at * 0.18} />
));

/** One bar cut into parts, largest first, each named over its own part. */
const parts = [
	[6, 46],
	[54, 30],
	[86, 18],
	[106, 8],
].map(([x = 0, wide = 0], at) => (
	<g key={x} opacity={1 - at * 0.2}>
		<rect x={x} y={20} width={Math.min(wide, 18)} height={5} rx={2} opacity={0.5} />
		<rect x={x} y={32} width={wide} height={18} rx={2} />
	</g>
));

/** Four small charts, side by side. */
const panels = [0, 1, 2, 3].map((at) => {
	const [x, y] = [6 + (at % 2) * 58, 4 + Math.floor(at / 2) * 34];
	const points = [
		[0, 22],
		[14, 12 + (at % 3) * 3],
		[28, 16],
		[44, 4 + at * 2],
	]
		.map(([dx, dy]) => `${String(x + (dx ?? 0))},${String(y + (dy ?? 0))}`)
		.join(" ");
	return line(points, `panel${String(at)}`);
});

const SKETCHES: Readonly<Record<string, ReactNode>> = {
	number: (
		<>
			<rect x={8} y={18} width={72} height={22} rx={4} />
			<rect x={8} y={48} width={44} height={6} rx={3} opacity={0.5} />
		</>
	),
	line: line(TREND),
	bar: columns,
	table,
	list,
	area: (
		<>
			<polygon points={`6,64 ${TREND} 114,64`} opacity={0.35} />
			{line(TREND)}
		</>
	),
	multiples: panels,
	heatmap: grid,
	funnel: steps,
	parts,
};

/** The drawing of a kind; columns for a kind of the host's own, which may draw anything. */
export function KindSketch({ kind }: { kind: string }) {
	return (
		<svg
			className="dd-kind-sketch"
			data-kind={kind}
			viewBox="0 0 120 72"
			aria-hidden="true"
			focusable="false"
		>
			{SKETCHES[kind] ?? columns}
		</svg>
	);
}

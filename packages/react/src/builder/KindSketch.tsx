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

/** Two curves over one foot, each a group's spread, the one behind paler. */
const density = (
	<>
		<path d="M6,64 C30,64 34,18 52,18 C70,18 76,64 100,64 Z" opacity={0.3} />
		<path d="M26,64 C50,64 58,34 74,34 C90,34 96,64 114,64 Z" opacity={0.6} />
		<rect x={6} y={64} width={108} height={2} rx={1} />
	</>
);

/** Dots scattered up and to the right, a few larger. */
const scatter = [
	[14, 56, 3],
	[24, 48, 4],
	[34, 52, 3],
	[44, 38, 5],
	[56, 42, 3],
	[64, 30, 4],
	[76, 34, 3],
	[86, 20, 6],
	[98, 24, 3],
	[108, 12, 4],
].map(([cx = 0, cy = 0, r = 0]) => (
	<circle key={`${String(cx)}-${String(cy)}`} cx={cx} cy={cy} r={r} />
));

/** Two lists side by side, a straight line each row from its place then to its place now. */
const slope = [
	[12, 36],
	[26, 12],
	[40, 54],
	[54, 26],
].map(([from = 0, to = 0]) => (
	<g key={from}>
		<rect x={8} y={from - 2} width={20} height={4} rx={2} opacity={0.5} />
		<line x1={36} y1={from} x2={84} y2={to} stroke="currentColor" strokeWidth={2} />
		<circle cx={36} cy={from} r={3} />
		<circle cx={84} cy={to} r={3} />
		<rect x={92} y={to - 2} width={20} height={4} rx={2} opacity={0.5} />
	</g>
));

/** Rows lying down, each a dot on a pale band, and an upright line to judge them by. */
const interval = (
	<>
		<rect x={58} y={6} width={2} height={60} rx={1} opacity={0.5} />
		{[
			[14, 66, 102, 86],
			[30, 30, 78, 52],
			[46, 16, 52, 34],
			[62, 70, 94, 82],
		].map(([y = 0, low = 0, high = 0, value = 0]) => (
			<g key={y}>
				<rect x={low} y={y - 3} width={high - low} height={6} rx={3} opacity={0.35} />
				<circle cx={value} cy={y} r={4} />
			</g>
		))}
	</>
);

/** Weeks of days, a column a week, each day a small square shaded by its value. */
const calendar = Array.from({ length: 12 * 7 }, (_v, at) => at)
	.filter((at) => at >= 3 && at < 80)
	.map((at) => {
		const [column, row] = [Math.floor(at / 7), at % 7];
		return (
			<rect
				key={String(at)}
				x={9 + column * 8.5}
				y={6 + row * 8.5}
				width={7}
				height={7}
				rx={1.5}
				opacity={0.2 + ((column * 5 + row * 3) % 7) * 0.13}
			/>
		);
	});

/** A point on a circle round (cx, cy) of radius r, at a turn in degrees from the top, clockwise. */
function onCircle(centre: readonly [number, number], r: number, degrees: number) {
	const turn = (degrees * Math.PI) / 180;
	const [cx, cy] = centre;
	return `${(cx + r * Math.sin(turn)).toFixed(1)},${(cy - r * Math.cos(turn)).toFixed(1)}`;
}

/** A piece of a ring: its arc from one turn to another, clockwise, drawn thick and not filled. */
const piece = (centre: readonly [number, number], [from, to]: readonly [number, number]) => (
	<path
		key={`${String(centre[0])}-${String(from)}`}
		d={`M${onCircle(centre, 30, from)} A30,30 0 0 1 ${onCircle(centre, 30, to)}`}
		fill="none"
		stroke="currentColor"
		strokeWidth={6}
	/>
);

/** A ribbon from a stretch of one ring's inside to a stretch of another's, bowed through the middle. */
const ribbon = (
	ends: readonly [readonly [number, number], readonly [number, number]],
	[a, b]: readonly [number, number],
	[c, d]: readonly [number, number],
) => {
	const [one, other] = ends;
	const bend = "Q60,36";
	return (
		<path
			key={`${String(a)}-${String(c)}`}
			d={`M${onCircle(one, 26, a)} A26,26 0 0 1 ${onCircle(one, 26, b)} ${bend} ${onCircle(other, 26, c)} A26,26 0 0 1 ${onCircle(other, 26, d)} ${bend} ${onCircle(one, 26, a)}Z`}
			opacity={0.4}
		/>
	);
};

/** A ring cut in four pieces, a ribbon across it from each stretch of its edge to another. */
const RING = [60, 36] as const;
const chord = [
	...(
		[
			[5, 95],
			[105, 165],
			[175, 265],
			[275, 355],
		] as const
	).map((at) => piece(RING, at)),
	ribbon([RING, RING], [10, 40], [180, 210]),
	ribbon([RING, RING], [50, 85], [110, 130]),
	ribbon([RING, RING], [135, 160], [280, 310]),
	ribbon([RING, RING], [220, 255], [320, 350]),
];

/** A ring cut down its middle and its halves pulled apart, ribbons from the left half to the right. */
const [LEFT, RIGHT] = [[42, 36] as const, [78, 36] as const];
const loom = [
	...(
		[
			[198, 236],
			[244, 296],
			[304, 344],
		] as const
	).map((at) => piece(LEFT, at)),
	...(
		[
			[16, 58],
			[66, 112],
			[120, 162],
		] as const
	).map((at) => piece(RIGHT, at)),
	ribbon([LEFT, RIGHT], [200, 216], [70, 86]),
	ribbon([LEFT, RIGHT], [220, 234], [124, 138]),
	ribbon([LEFT, RIGHT], [248, 294], [18, 56]),
	ribbon([LEFT, RIGHT], [306, 342], [140, 160]),
];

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
	density,
	scatter,
	slope,
	interval,
	calendar,
	chord,
	loom,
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

import { nearestQuotient } from "derive-dashboards/core";
import { fitted, kindView, type Ready, type TileProps } from "derive-dashboards/react";
import { integer, population, splitOf } from "./counts.ts";
import { breakdown, comparison } from "./kinds.ts";

const metrics = [
	["Players", "players"],
	["Plays", "plays"],
	["New to mode", "newcomers"],
	["Played 2+ times", "repeaters", "players"],
	["Restarted in 30s", "replayed", "observed"],
	["Next day · same mode", "returned", "eligible"],
	["Next day · either mode", "either", "eligible"],
] as const;

// Look up each measure in the query that produced this answer. Editor order and
// translated labels are not reliable identifiers. The cells are read as they came, so a count
// past what a number holds stays exact.
function read({ answer, columns, query }: Ready) {
	if (
		query === undefined ||
		answer.status !== "complete" ||
		answer.receipt.coverage.dropped.length > 0
	)
		return [];
	const at = (id: string | undefined) => columns.findIndex((column) => column.id === id);
	const measure = (field: string) =>
		at(query.measures.find((m) => m.measure === `plays.${field}`)?.id);
	const dim = (name: string) => at(query.dimensions?.find((d) => d.member === name)?.id);
	return answer.rows.map((row) => ({
		mode: row[dim("plays.mode")],
		period: row[dim("plays.slot")] ?? row[dim("plays.day")],
		get: (field: string) => integer(row[measure(field)]),
	}));
}
type Row = ReturnType<typeof read>[number];
const count = (n: bigint) => n.toLocaleString("en-US");
function rate(n: bigint, d: bigint) {
	if (d === 0n) return "—";
	const tenths = (1000n * n + d / 2n) / d;
	return `${tenths / 10n}.${tenths % 10n}%`;
}

function Value({ row, metric }: { row: Row; metric: (typeof metrics)[number] }) {
	const [, field, base] = metric;
	const n = row.get(field);
	if (n === undefined) return "—";
	if (base === undefined) return <b>{count(n)}</b>;
	const d = row.get(base);
	if (d === undefined || n > d) return "—";
	if (d === 0n) return base === "eligible" && (row.get("newcomers") ?? 0n) > 0n ? "Pending" : "—";
	return (
		<>
			<b>{rate(n, d)}</b>
			<small>
				{count(n)} of {count(d)}
			</small>
		</>
	);
}
function Reach({ daily, free, players }: { daily: bigint; free: bigint; players: bigint }) {
	const split = splitOf(daily, free, players);
	return (
		<div className="cb-reach">
			<strong>{count(players)}</strong> distinct players
			{players > 0n && (
				<div className="cb-split" aria-hidden="true">
					{split.map(([key, , n]) => (
						<i
							key={key}
							data-mode={key}
							style={{ width: `${nearestQuotient(100n * n, players)}%` }}
						/>
					))}
				</div>
			)}
			{split.map(([key, label, n]) => (
				<div key={key} className="cb-part" data-mode={key}>
					<span>{label}</span>
					<b>{count(n)}</b>
					<span>{rate(n, players)}</span>
				</div>
			))}
			<p className="panel-caption">
				Each browser counts once. A Daily drive counts as one play across all four downs.
			</p>
		</div>
	);
}
function Summary({ daily, free }: { daily: Row; free: Row }) {
	return (
		<table aria-label="Mode comparison">
			<thead>
				<tr>
					<th>Per mode</th>
					<th data-mode="daily">Daily</th>
					<th data-mode="free">Free Play</th>
				</tr>
			</thead>
			<tbody>
				{metrics.map((metric) => (
					<tr key={metric[1]}>
						<th>{metric[0]}</th>
						<td>
							<Value row={daily} metric={metric} />
						</td>
						<td>
							<Value row={free} metric={metric} />
						</td>
					</tr>
				))}
			</tbody>
		</table>
	);
}

function reachOf(daily: Row, free: Row, total: Row | undefined) {
	const players = total?.get("players");
	const d = daily.get("players");
	const f = free.get("players");
	if (players === undefined || d === undefined || f === undefined) return;
	if (players < d || players < f || players > d + f) return;
	return { players, daily: d, free: f };
}

function Comparison({ data, fit }: TileProps<typeof comparison>) {
	const group = population(data.main.query, data.main.answer.receipt);
	const total = population(data.audience.query, data.audience.answer.receipt);
	if (group === undefined || group !== total)
		return <p>Use the same filters and dates for both player counts.</p>;
	const rows = read(data.main);
	const audience = read(data.audience);
	const daily = rows.find((r) => r.mode === "Daily");
	const free = rows.find((r) => r.mode === "Free Play");
	if (rows.length !== 2 || daily === undefined || free === undefined || audience.length !== 1)
		return <p>Use one row per mode and one total for all players.</p>;
	const reach = reachOf(daily, free, audience.at(0));
	if (reach === undefined)
		return <p>Check that both queries count distinct players for the same period.</p>;
	return (
		<div {...fitted(fit)} className="cb-modes">
			<div className="cb-mode-grid">
				<Reach {...reach} />
				<Summary daily={daily} free={free} />
			</div>
			<p className="panel-caption">
				Restart rate uses each player’s first finish with 30 seconds of follow-up. The next play
				must be in the same mode. Next-day rates use first-time players in each mode once the
				following Eastern day is complete.
			</p>
		</div>
	);
}

function Breakdown({ data, fit }: TileProps<typeof breakdown>) {
	const rows = read(data.main).toSorted((a, b) =>
		JSON.stringify([a.period, a.mode]).localeCompare(JSON.stringify([b.period, b.mode])),
	);
	if (rows.length === 0) return <p>Breakdown unavailable</p>;
	return (
		<div {...fitted(fit)} className="cb-modes table-scroll">
			<table>
				<thead>
					<tr>
						<th>Mode</th>
						{metrics.map(([label]) => (
							<th key={label}>{label}</th>
						))}
					</tr>
				</thead>
				<tbody>
					{rows.map((row) => (
						<tr
							key={JSON.stringify([row.period, row.mode])}
							data-mode={row.mode === "Daily" ? "daily" : "free"}
						>
							<th>
								<b>{typeof row.mode === "string" ? row.mode : "—"}</b>
								<small>{typeof row.period === "string" ? row.period : "—"}</small>
							</th>
							{metrics.map((metric) => (
								<td key={metric[1]}>
									<Value row={row} metric={metric} />
								</td>
							))}
						</tr>
					))}
				</tbody>
			</table>
		</div>
	);
}

export const views = [
	kindView(comparison, { Tile: Comparison }),
	kindView(breakdown, { Tile: Breakdown }),
];

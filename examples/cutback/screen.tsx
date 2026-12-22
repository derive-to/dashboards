import type { Picks } from "derive-dashboards/core";
import {
	createDashboardsClient,
	Dashboard,
	DashboardsProvider,
	DashboardTile,
} from "derive-dashboards/react";
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { Breakdown, Comparison } from "./comparison";
import "derive-dashboards/react/theme.css";
import "./style.css";

const client = createDashboardsClient({ baseURL: "/api" });
const renderers = { "mode-comparison": Comparison, "mode-detail": Breakdown };
const dashboardId = "default:cutback";
function Detail({ picks }: { picks: Picks }) {
	const [open, setOpen] = useState(false);
	const [hourly, setHourly] = useState(false);
	const widgetId = hourly ? "hours" : "days";
	return (
		<details
			onToggle={(event) => {
				setOpen(event.currentTarget.open);
			}}
		>
			<summary>Compare by day or hour</summary>
			<fieldset aria-label="Mode comparison interval">
				<button
					type="button"
					aria-pressed={!hourly}
					onClick={() => {
						setHourly(false);
					}}
				>
					Day
				</button>
				<button
					type="button"
					aria-pressed={hourly}
					onClick={() => {
						setHourly(true);
					}}
				>
					Hour
				</button>
			</fieldset>
			{open && (
				<DashboardTile key={widgetId} dashboardId={dashboardId} widgetId={widgetId} picks={picks} />
			)}
		</details>
	);
}

function Cutback() {
	const [device, choose] = useState("All devices");
	const picks: Picks =
		device === "All devices" ? {} : { device: { op: "equals", values: [device] } };
	return (
		<main className="cb">
			<header>
				<div>
					<h1>Cutback</h1>
					<span>Sample data · Dec 21–22 · Eastern time</span>
				</div>
				<fieldset aria-label="Device">
					{["All devices", "Mobile", "Desktop"].map((name) => (
						<button
							type="button"
							key={name}
							aria-pressed={device === name}
							onClick={() => {
								choose(name);
							}}
						>
							{name}
						</button>
					))}
				</fieldset>
			</header>
			<h2 className="dd-sr-only">Player activity · {device}</h2>
			<DashboardTile dashboardId={dashboardId} widgetId="comparison" picks={picks} />
			<Detail picks={picks} />
		</main>
	);
}
const wholeBoard = new URLSearchParams(window.location.search).has("dashboard");
const root = document.querySelector("#root");
if (root !== null)
	createRoot(root).render(
		<DashboardsProvider client={client} viewerKey="sample" renderers={renderers}>
			{wholeBoard ? (
				<main className="cb">
					<h1 className="dd-sr-only">Derive Dashboards example</h1>
					<p className="panel-caption">Sample data · Dec 21–22 · Eastern time</p>
					<Dashboard id={dashboardId} />
				</main>
			) : (
				<Cutback />
			)}
		</DashboardsProvider>,
	);

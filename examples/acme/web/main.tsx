import "./ui.css";
import "derive-dashboards/react/theme.css";
import "derive-dashboards/charts-react/chart.css";
import "./app.css";
import { encodeView, type ViewState } from "derive-dashboards/core";
import { decodeView } from "derive-dashboards/core/schema";
import {
	createDashboardsClient,
	Dashboard,
	DashboardList,
	DashboardsProvider,
} from "derive-dashboards/react";
import { lazy, StrictMode, Suspense, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import type { acmeDashboards } from "../src/app.ts";
import { AcmeFilterBar } from "./acme-filter-bar";
import { ExploreLink, ExplorePage, useExploring } from "./explore";
import { renderers } from "./renderers.ts";

type Person = { id: string; name: string; about: string; viewerId: string };

/** Typed from Acme's server: `client.call` knows every endpoint's body and answer. */
const client = createDashboardsClient<ReturnType<typeof acmeDashboards>>();

function isSession(value: unknown): value is { person: string | null; people?: Person[] } {
	return typeof value === "object" && value !== null && "person" in value;
}

async function session(person?: string): Promise<{ person: string | null; people?: Person[] }> {
	const response = await fetch(
		"/api/session",
		person === undefined
			? {}
			: {
					method: "POST",
					headers: { "content-type": "application/json" },
					body: JSON.stringify({ person }),
				},
	);
	const body: unknown = await response.json();
	return isSession(body) ? body : { person: null };
}

function Switcher({
	people,
	current,
	onPick,
}: {
	people: Person[];
	current: string | null;
	onPick: (id: string) => void;
}) {
	return (
		<nav className="acme-people" aria-label="Signed in as">
			{people.map((p) => (
				<button
					key={p.id}
					type="button"
					aria-pressed={p.id === current}
					onClick={() => {
						onPick(p.id);
					}}
				>
					<strong>{p.name}</strong>
					<span>{p.about}</span>
				</button>
			))}
		</nav>
	);
}

const HOME = "default:overview";
const Suggestions = lazy(async () => ({
	default: (await import("./suggestions.tsx")).Suggestions,
}));

/**
 * The built-in filter bar by default; `?bar=shadcn` swaps in the copy `derive-dashboards add
 * filter-bar` put in web/components, to compare the two.
 */
const COMPONENTS =
	new URLSearchParams(globalThis.location.search).get("bar") === "shadcn"
		? { FilterBar: AcmeFilterBar }
		: {};

/** The page's address: which dashboard is open (`d`), and its tab and filters (`dd.*`). */
function readAddress(): { open: string; view: ViewState; dropped: string[] } {
	const params = new URLSearchParams(globalThis.location.search);
	return { open: params.get("d") ?? HOME, ...decodeView(params) };
}

/**
 * Writes the open dashboard and its view into the address, so Share and reload keep them. A
 * drill step is a new entry (`push`), so the browser's Back walks up the drill.
 */
function writeAddress(open: string, view: ViewState, history: "push" | "replace" = "replace") {
	const current = new URLSearchParams(globalThis.location.search);
	const bar = current.get("bar");
	const params = new URLSearchParams([
		["d", open],
		...(bar === null ? [] : [["bar", bar]]),
		...(current.get("suggest") === "1" ? [["suggest", "1"]] : []),
		...encodeView(view),
	]);
	if (history === "push") globalThis.history.pushState(null, "", `?${params.toString()}`);
	else globalThis.history.replaceState(null, "", `?${params.toString()}`);
}

/**
 * The dashboards beside the one open. Admins edit: Edit opens their own draft, + Add widget
 * opens the widget builder, a tile's grip and corner move and resize it, and Review and
 * publish shows every change before it goes live. + New dashboard makes one only its maker
 * sees until published. The address keeps the dashboard, tab and filters, so a copied link
 * opens the same view for anyone who may see it.
 */
function Workspace({ viewer }: { viewer: string }) {
	const [start] = useState(readAddress);
	const [open, setOpen] = useState(start.open);
	const [view, setView] = useState<ViewState>(start.view);
	// Back and Forward show the view the address holds.
	useEffect(() => {
		const onPop = () => {
			setView(readAddress().view);
		};
		globalThis.addEventListener("popstate", onPop);
		return () => {
			globalThis.removeEventListener("popstate", onPop);
		};
	}, []);
	const exploring = useExploring();
	const go = (id: string, at?: { widgetId: string }) => {
		const history = exploring.leave(at);
		setOpen(id);
		setView({ picks: {} });
		writeAddress(id, { picks: {} }, history);
	};
	return (
		<div className="acme-workspace">
			<div className="acme-dashboards">
				<ExploreLink
					current={exploring.explore !== undefined}
					onPress={() => {
						exploring.open();
					}}
				/>
				<DashboardList
					current={exploring.explore === undefined ? open : ""}
					onOpen={(id) => {
						go(id);
					}}
					linkFor={(id) => `${globalThis.location.origin}/?d=${encodeURIComponent(id)}`}
				/>
				{new URLSearchParams(globalThis.location.search).get("suggest") === "1" ? (
					<Suspense fallback={null}>
						<Suggestions
							key={open}
							viewer={viewer}
							dashboardId={open}
							onSaved={(id) => {
								writeAddress(id, { picks: {} });
								globalThis.location.reload();
							}}
						/>
					</Suspense>
				) : null}
			</div>
			{exploring.explore === undefined ? (
				<Dashboard
					key={`${open}:${exploring.landedKey}`}
					id={open}
					{...exploring.landing}
					onExplore={exploring.open}
					view={view}
					{...(open === start.open ? { linkDropped: start.dropped } : {})}
					onViewChange={(next, { history }) => {
						setView(next);
						writeAddress(open, next, history);
					}}
					onRemoved={() => {
						go(HOME);
					}}
					onCopied={go}
				/>
			) : (
				<ExplorePage
					key={exploring.explore.from?.widgetId ?? ""}
					from={exploring.explore.from}
					onOpenDashboard={go}
				/>
			)}
		</div>
	);
}

/** Acme's own control above the dashboards: which plan's invoices every tile reads (the context). */
function PlanPicker(props: { plan: string; onPick: (plan: string) => void }) {
	return (
		<select
			aria-label="Plan"
			className="acme-plan"
			value={props.plan}
			onChange={(event) => {
				props.onPick(event.target.value);
			}}
		>
			<option value="">All plans</option>
			<option value="starter">Starter</option>
			<option value="team">Team</option>
			<option value="business">Business</option>
		</select>
	);
}

function App() {
	const [people, setPeople] = useState<Person[]>([]);
	const [person, setPerson] = useState<string | null>(null);
	const [plan, setPlan] = useState("");
	useEffect(() => {
		const load = async () => {
			const s = await session();
			setPeople(s.people ?? []);
			setPerson(s.person);
		};
		void load();
	}, []);
	const pick = async (id: string) => {
		setPerson((await session(id)).person);
	};
	return (
		<div className="acme">
			<header className="acme-bar">
				<span className="acme-logo">Acme Tasks</span>
				<PlanPicker plan={plan} onPick={setPlan} />
				<Switcher
					people={people}
					current={person}
					onPick={(id) => {
						void pick(id);
					}}
				/>
			</header>
			<main className="acme-main">
				{person === null ? (
					<p className="acme-hint">Pick a person to sign in as.</p>
				) : (
					<DashboardsProvider
						client={client}
						context={plan === "" ? undefined : { plan }}
						renderers={renderers}
						components={COMPONENTS}
						locale="en-US"
						viewerKey={person}
						authorName={(author) => people.find((p) => p.viewerId === author.id)?.name}
					>
						<Workspace viewer={people.find((p) => p.id === person)?.viewerId ?? person} />
					</DashboardsProvider>
				)}
			</main>
		</div>
	);
}

const root = document.querySelector("#root");
if (root !== null)
	createRoot(root).render(
		<StrictMode>
			<App />
		</StrictMode>,
	);

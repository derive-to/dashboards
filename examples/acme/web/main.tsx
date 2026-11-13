import "@derive-dashboards/react/theme.css";
import "./app.css";
import {
	createDashboardsClient,
	Dashboard,
	DashboardList,
	DashboardsProvider,
} from "@derive-dashboards/react";
import { RECHARTS_RENDERERS } from "@derive-dashboards/recharts";
import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import type { acmeDashboards } from "../src/app.ts";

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

/**
 * The dashboards beside the one open. Admins edit: Edit opens their own draft, + Add widget
 * opens the widget builder, a tile's grip and corner move and resize it, and Publish makes the
 * draft what everyone sees. + New dashboard makes one only its maker sees until published.
 */
function Workspace() {
	const [open, setOpen] = useState(HOME);
	return (
		<div className="acme-workspace">
			<DashboardList current={open} onOpen={setOpen} />
			<Dashboard
				key={open}
				id={open}
				onRemoved={() => {
					setOpen(HOME);
				}}
			/>
		</div>
	);
}

function App() {
	const [people, setPeople] = useState<Person[]>([]);
	const [person, setPerson] = useState<string | null>(null);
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
						renderers={RECHARTS_RENDERERS}
						locale="en-US"
						viewerKey={person}
						authorName={(author) => people.find((p) => p.viewerId === author.id)?.name}
					>
						<Workspace />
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

import "@derive-dashboards/react/theme.css";
import "./app.css";
import type { Control, Widget } from "@derive-dashboards/core";
import {
	createDashboardsClient,
	Dashboard,
	DashboardsProvider,
	WidgetBuilder,
	WidgetPreview,
} from "@derive-dashboards/react";
import { RECHARTS_RENDERERS } from "@derive-dashboards/recharts";
import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";

type Person = { id: string; name: string; about: string };

const client = createDashboardsClient();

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

/** Widgets built here, drawn from their own queries, each with Edit. */
function Built({ built, onEdit }: { built: readonly Widget[]; onEdit: (index: number) => void }) {
	if (built.length === 0) return null;
	return (
		<section className="acme-built">
			<h2>Your widgets</h2>
			<p className="acme-hint">
				Built here and kept until you reload; adding them to a dashboard comes next.
			</p>
			<div className="acme-built-grid">
				{built.map((widget, index) => (
					<div key={`${widget.title}-${String(index)}`}>
						<WidgetPreview widget={widget} />
						<button
							type="button"
							className="acme-edit"
							onClick={() => {
								onEdit(index);
							}}
						>
							Edit
						</button>
					</div>
				))}
			</div>
		</section>
	);
}

/** The overview's controls, so the builder can say which of its filters a widget follows. */
function useControls(): readonly Control[] | undefined {
	const [controls, setControls] = useState<readonly Control[]>();
	useEffect(() => {
		const load = async () => {
			setControls((await client.dashboard("default:overview")).document.controls);
		};
		void load();
	}, []);
	return controls;
}

/**
 * The overview, and the widget builder on its own page. Until dashboards can be edited, a
 * saved widget is kept here, in memory, and drawn from its own query.
 */
function Workspace() {
	const [building, setBuilding] = useState<{ widget?: Widget; index?: number }>();
	const [built, setBuilt] = useState<Widget[]>([]);
	const controls = useControls();
	const save = (widget: Widget) => {
		const at = building?.index;
		setBuilt((all) => (at === undefined ? [...all, widget] : all.with(at, widget)));
		setBuilding(undefined);
	};
	if (building !== undefined)
		return (
			<WidgetBuilder
				{...(building.widget === undefined ? {} : { initial: building.widget })}
				backLabel="Team overview"
				{...(controls === undefined ? {} : { controls })}
				saveLabel={building.index === undefined ? "Add widget" : "Save"}
				onCancel={() => {
					setBuilding(undefined);
				}}
				onSave={save}
			/>
		);
	return (
		<>
			<div className="acme-actions">
				<button
					type="button"
					onClick={() => {
						setBuilding({});
					}}
				>
					+ New widget
				</button>
			</div>
			<Dashboard id="default:overview" />
			<Built
				built={built}
				onEdit={(index) => {
					const widget = built[index];
					if (widget !== undefined) setBuilding({ widget, index });
				}}
			/>
		</>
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

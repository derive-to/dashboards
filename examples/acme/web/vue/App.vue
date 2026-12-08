<script setup lang="ts">
import { encodeExplore, encodeView, type ViewState, type Widget } from "derive-dashboards/core";
import { decodeExplore, decodeView } from "derive-dashboards/core/schema";
import {
	createDashboardsClient,
	Dashboard,
	DashboardList,
	DashboardsProvider,
	Explore,
	type ExploredFrom,
	type ViewChange,
} from "derive-dashboards/vue";
import { computed, onBeforeUnmount, onMounted, ref, shallowRef } from "vue";
import type { acmeDashboards } from "../../src/app.ts";
import { fromEntry } from "../explore-entry.ts";
import { STARTS } from "../explore-starts";

type Person = { id: string; name: string; about: string; viewerId: string };
type Session = { person: string | null; people?: Person[] };

/** Typed from Acme's server: `client.call` knows every endpoint's body and answer. */
const client = createDashboardsClient<ReturnType<typeof acmeDashboards>>();

const isSession = (value: unknown): value is Session =>
	typeof value === "object" && value !== null && "person" in value;

async function session(person?: string): Promise<Session> {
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

const HOME = "default:overview";

/** The page's address: which dashboard is open (`d`), and its tab, filters and drill (`dd.*`). */
function readAddress() {
	const params = new URLSearchParams(globalThis.location.search);
	return { open: params.get("d") ?? HOME, ...decodeView(params) };
}

/** Writes the open dashboard and its view into the address; a drill step is a new entry. */
function writeAddress(id: string, next: ViewState, step: ViewChange["history"] = "replace") {
	const url = `?${new URLSearchParams([["d", id], ...encodeView(next)]).toString()}`;
	if (step === "push") globalThis.history.pushState(null, "", url);
	else globalThis.history.replaceState(null, "", url);
}

const people = ref<Person[]>([]);
/** Acme's own control above the dashboards: which plan's invoices every tile reads (the context). */
const plan = ref("");
const person = ref<string | null>(null);
const start = readAddress();
const open = ref(start.open);
// Set whole, never changed in place: the dashboard draws a view again when it is another object.
const view = shallowRef<ViewState>(start.view);

async function pick(id: string) {
	person.value = (await session(id)).person;
}

// Explore (`?explore`, the chart in the fragment): from the nav, a link, or a tile's Explore.
// Add to dashboard and Save to tile come back to the dashboard in edit mode, the tile in view.
// The tile it was opened from is kept in the history entry's own state (`fromEntry`), so Back,
// Forward and a reload show Save to tile where their entry had it.
const explore = shallowRef<{ from?: ExploredFrom } | undefined>(
	new URLSearchParams(globalThis.location.search).has("explore") ? fromEntry() : undefined,
);
const linked = shallowRef(decodeExplore(globalThis.location.hash.slice(1)));
// Each entry of the history is a page of its own (its key), so Explore pressed again, Back and
// Forward each show the chart their address has.
const entry = ref(0);
const landed = ref<string>();
const exploreAddress = (chart: Widget | undefined) =>
	`?explore${chart === undefined ? "" : `#${encodeExplore(chart)}`}`;

function go(id: string, at?: { widgetId: string }) {
	explore.value = undefined;
	landed.value = at?.widgetId;
	open.value = id;
	view.value = { picks: {} };
	writeAddress(id, view.value, at === undefined ? "replace" : "push");
}

function toExplore(chart?: Widget, from?: ExploredFrom) {
	linked.value = chart;
	entry.value += 1;
	explore.value = from === undefined ? {} : { from };
	globalThis.history.pushState(from === undefined ? null : { from }, "", exploreAddress(chart));
}

/** What Explore opens with: the link's chart, and the tile it came from. */
const exploreWith = computed(() => ({
	starts: STARTS,
	...(linked.value === undefined ? {} : { chart: linked.value }),
	...(explore.value?.from === undefined ? {} : { from: explore.value.from }),
}));
/** A dashboard opened from Explore opens in edit mode, the new tile in view. */
const landing = computed(() =>
	landed.value === undefined ? {} : { startEditing: true, inView: landed.value },
);

function onExploreChange(_: unknown, made: Widget | undefined) {
	globalThis.history.replaceState(globalThis.history.state, "", exploreAddress(made));
}

function onViewChange(next: ViewState, change: ViewChange) {
	view.value = next;
	writeAddress(open.value, next, change.history);
}

/** Back and Forward show what the address holds: Explore on its chart, or the dashboard's view. */
function onPop() {
	const exploring = new URLSearchParams(globalThis.location.search).has("explore");
	explore.value = exploring ? fromEntry() : undefined;
	linked.value = decodeExplore(globalThis.location.hash.slice(1));
	entry.value += 1;
	view.value = readAddress().view;
}

const authorName = (author: { id: string }) =>
	people.value.find((p) => p.viewerId === author.id)?.name;
const listLink = (id: string) => `${globalThis.location.origin}/vue/?d=${encodeURIComponent(id)}`;

onMounted(async () => {
	globalThis.addEventListener("popstate", onPop);
	const signedIn = await session();
	people.value = signedIn.people ?? [];
	person.value = signedIn.person;
});
onBeforeUnmount(() => {
	globalThis.removeEventListener("popstate", onPop);
});
</script>

<template>
	<div class="acme">
		<header class="acme-bar">
			<span class="acme-logo">Acme Tasks, in Vue</span>
			<select v-model="plan" aria-label="Plan" class="acme-plan">
				<option value="">All plans</option>
				<option value="starter">Starter</option>
				<option value="team">Team</option>
				<option value="business">Business</option>
			</select>
			<nav class="acme-people" aria-label="Signed in as">
				<button
					v-for="p in people"
					:key="p.id"
					type="button"
					:aria-pressed="p.id === person"
					@click="pick(p.id)"
				>
					<strong>{{ p.name }}</strong>
					<span>{{ p.about }}</span>
				</button>
			</nav>
		</header>
		<main class="acme-main">
			<p v-if="person === null" class="acme-hint">Pick a person to sign in as.</p>
			<DashboardsProvider
				v-else
				:client="client"
				locale="en-US"
				:context="plan === '' ? undefined : { plan }"
				:viewer-key="person"
				:author-name="authorName"
			>
				<div class="acme-workspace">
					<div class="acme-list">
						<button
							type="button"
							class="dd-button acme-explore"
							:aria-current="explore === undefined ? undefined : 'page'"
							@click="toExplore()"
						>
							Explore
						</button>
						<DashboardList
							:current="explore === undefined ? open : ''"
							:link-for="listLink"
							@open="(id: string) => go(id)"
						/>
					</div>
					<Explore
						v-if="explore !== undefined"
						:key="entry"
						v-bind="exploreWith"
						@state-change="onExploreChange"
						@open-dashboard="go"
					/>
					<Dashboard
						v-else
						:key="`${open}:${landed ?? ''}`"
						:id="open"
						v-bind="landing"
						:view="view"
						:link-dropped="open === start.open ? start.dropped : []"
						@view-change="onViewChange"
						@removed="go(HOME)"
						@copied="go"
						@explore="toExplore"
					/>
				</div>
			</DashboardsProvider>
		</main>
	</div>
</template>

<style>
/* Each component is one element of the page's own, with what React draws inside it: the list
   is placed by its element, where the React sample places `.dd-list` itself. */
.acme-list {
	position: sticky;
	top: 24px;
}
@media (max-width: 760px) {
	.acme-list {
		position: static;
	}
}
</style>

<script setup lang="ts">
import { encodeView, type ViewState } from "derive-dashboards/core";
import { decodeView } from "derive-dashboards/core/schema";
import {
	createDashboardsClient,
	Dashboard,
	DashboardList,
	DashboardsProvider,
	type ViewChange,
} from "derive-dashboards/vue";
import { onBeforeUnmount, onMounted, ref, shallowRef } from "vue";
import type { acmeDashboards } from "../../src/app.ts";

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

function go(id: string) {
	open.value = id;
	view.value = { picks: {} };
	writeAddress(id, view.value);
}

function onViewChange(next: ViewState, change: ViewChange) {
	view.value = next;
	writeAddress(open.value, next, change.history);
}

/** Back and Forward show the view the address holds. */
function onPop() {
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
					<DashboardList class="acme-list" :current="open" :link-for="listLink" @open="go" />
					<Dashboard
						:id="open"
						:view="view"
						:link-dropped="open === start.open ? start.dropped : []"
						@view-change="onViewChange"
						@removed="go(HOME)"
						@copied="go"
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

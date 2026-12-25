# Vue

`derive-dashboards/vue` puts the dashboards in a Vue 3 app. The dashboards themselves are the
React ones: each Vue component owns one element of your page, has React draw into it, and
passes on what you give it. Your page, its header, its tabs and its router stay Vue. You write
no React and import none.

React is loaded when the first dashboard is shown, never with the page. In a Vite build the
components add about 5 kB gzipped to the page; React, React DOM, the dashboards and the charts
(about 190 kB gzipped together) arrive when a dashboard or the list is first on screen, and
the panels only an editor or a drill opens after that.

## The whole thing

```bash
npm install derive-dashboards react react-dom
```

`react` and `react-dom` (18.2 or later) are installed, and loaded only by the dashboards. Vue
is 3.5 or later. With TypeScript, add `@types/react` as a dev dependency for the full types of
a few props (`renderItem`, `link`).

```vue
<script setup lang="ts">
import "derive-dashboards/react/theme.css";
import "derive-dashboards/charts-react/chart.css";
import { createDashboardsClient, Dashboard, DashboardsProvider } from "derive-dashboards/vue";
import type { dashboards } from "../server/dashboards"; // the type only, never the server's code

const client = createDashboardsClient<typeof dashboards>();
</script>

<template>
	<DashboardsProvider :client="client" :viewer-key="user.id">
		<Dashboard id="default:overview" @publish="log" />
	</DashboardsProvider>
</template>
```

The server is the same for every front end: [Quick start](quick-start.md) mounts the handler.
`createDashboardsClient` takes the options [React](react.md#the-whole-thing) lists (`baseURL`,
`headers`, `onSignedOut`, ...), and is plain TypeScript: calling it loads no React.

Editors get everything the React `<Dashboard>` gives them: Edit, dragging and resizing tiles,
the widget builder, undo and redo, review before publish, History, Share. A click on a bar, a
point, a row or a number opens what is behind it.

The chart tiles are the package's own (`CHARTS_RENDERERS` from `derive-dashboards/charts-react`),
there with nothing to pass. `renderers` on the provider adds to them, or replaces one by kind.

## Props and listeners

Each component takes the props of the React component of the same name, checked by the
compiler against it, so [React](react.md) is the reference for what each does. A template
writes them in kebab case, and a callback as a listener:

| React | Vue |
| --- | --- |
| `<DashboardsProvider client context viewerKey locale percentPlaces messages motion authorName csv renderers components dashboards tiles local>` | `<DashboardsProvider :client :context viewer-key locale :percent-places :messages :motion :author-name :csv :local ...>` |
| `<Dashboard id editable leadWidget refreshKey tiles filterBar view linkDropped linkFor itemLinks itemHref drill startEditing inView>` | `<Dashboard id :editable lead-widget :refresh-key tiles :filter-bar :view :link-dropped :link-for :item-links :item-href :drill :start-editing :in-view>` |
| `onViewChange`, `onPublish`, `onRestore`, `onRemoved`, `onCopied`, `onDrill`, `onItem`, `onExplore` | `@view-change`, `@publish`, `@restore`, `@removed`, `@copied`, `@drill`, `@item`, `@explore` |
| `<DashboardList current linkFor onOpen>` | `<DashboardList current :link-for @open>` |
| `<Explore state chart from link onStateChange onOpenDashboard>` | `<Explore :state :chart :from :link @state-change @open-dashboard>` |

To refresh tile data, pass a string or number to `:refresh-key`. For example, use
`const refresh = ref(0)` in setup, `<button @click="refresh++">Refresh data</button>`,
and `<Dashboard id="default:overview" :refresh-key="refresh" />` inside your provider.
The [React refresh contract](react.md#refresh-tile-data) describes the cache behavior.

Bind drill motion to your app setting just like any other provider prop.

```vue
<script setup lang="ts">
import { ref } from "vue";
import { createDashboardsClient, Dashboard, DashboardsProvider, type MotionMode } from "derive-dashboards/vue";

const client = createDashboardsClient();
const motion = ref<MotionMode>("fast");
</script>

<template>
	<label>
		Animation speed
		<select v-model="motion">
			<option value="off">Off</option>
			<option value="fast">Fast</option>
			<option value="normal">Normal</option>
		</select>
	</label>
	<DashboardsProvider :client="client" :motion="motion">
		<Dashboard id="default:overview" />
	</DashboardsProvider>
</template>
```

Use `:motion="{ mode: 'fast', openMs: 150, closeMs: 100, easing: 'ease-out' }"` for custom
timing. The operating system's reduced-motion preference takes precedence.
See [Set drill motion](react.md#set-drill-motion) for the preset durations and defaults.

Three things differ from a component written in Vue:

- **Replace the view object to update it.** Keep the view in a `shallowRef` and assign
  `view.value = next`. For motion, you can also update individual fields of a reactive object.
- **A listener you leave out is left out for React too.** With `@item`, a plain click on a
  drill item calls you in place of following its link; without it, the link is followed.
- **`editable`, `csv` and `drill` left out are left out**, not `false` as a Vue boolean
  usually is: a viewer who may edit gets Edit unless you say `:editable="false"`.

A change of `id` starts another dashboard, so `:key` is not needed.

A list and a dashboard under one provider share one cache, as they do in a React app: a
dashboard published, renamed or removed is fresh in the list beside it. Put one provider
around the page that holds them, not one around each.

## Keep the view in your URL

A link carries the tab, the filters and the drill open. `@view-change` gives the view and how
to write it: `push` for a step Back should undo (a drill step), `replace` for the rest. The
library never writes history itself. With vue-router:

```vue
<script setup lang="ts">
import { type ViewState, withView } from "derive-dashboards/core";
import { decodeView } from "derive-dashboards/core/schema";
import { Dashboard, type ViewChange } from "derive-dashboards/vue";
import { shallowRef, watch } from "vue";
import { useRoute, useRouter } from "vue-router";

const route = useRoute();
const router = useRouter();
// The query as the address spells it; `route.query` holds it by key, decoded.
const query = () => new URL(route.fullPath, "http://app").searchParams;
const start = decodeView(query()); // { view, dropped }
const view = shallowRef<ViewState>(start.view);
let written = query().toString();

// Back, Forward or a link changed the address: show the view it holds.
watch(
	() => route.fullPath,
	() => {
		const now = query().toString();
		if (now === written) return;
		written = now;
		view.value = decodeView(query()).view;
	},
);

function onViewChange(next: ViewState, change: ViewChange) {
	view.value = next;
	written = withView(query(), next).toString(); // your own parameters stay
	const to = `${route.path}?${written}`;
	void (change.history === "push" ? router.push(to) : router.replace(to));
}
</script>

<template>
	<Dashboard
		id="default:sales"
		:view="view"
		:link-dropped="start.dropped"
		@view-change="onViewChange"
	/>
</template>
```

Keep the view in your own state, as above, and read it from the address only when the address
changed under you. A drill the server has not answered yet is not in the address, so a view
read back after every change would close the drill the click just opened. `written` is what
tells your own write from Back; it is compared as `URLSearchParams` spell it, since the router
writes some characters its own way. `packages/vue/test/router.test.ts` runs this recipe on
vue-router, and `examples/acme/web/vue/App.vue` is the same with the browser's own history.
[React](react.md#keep-the-view-in-your-url) has the rest: what a link carries, drill links and
how long they get.

## Links through your router

The library draws a few links into your app: a drill item's page (`item-links`, `item-href`)
and a list tile's rows. Give the provider `navigate` and a plain click on one goes through
your router in place of a page load:

```vue
<DashboardsProvider :client="client" :navigate="(href) => router.push(href)">
```

A click with Cmd, Ctrl, Shift or Alt, and a link to another origin, are left to the browser.

## Explore

`<Explore>` is a page to ask a new question on and keep the chart: the question is one
sentence over its answer ("Show **[Tasks]** **[by week]** over the **[last 90 days]** split by
**[status]**"), each part a menu, with Add to dashboard, Copy link, Start over and, for a chart
opened from a tile, Save to tile. `:starts` takes charts to offer before a question. The order
of the sentence's parts is fixed in this version: `messages` translates its words, not their
order. [React](react.md#explore) says what each part does. Keep the chart in the address's
fragment, and open a dashboard in edit mode with the new tile in view when Explore asks:

```vue
<script setup lang="ts">
import { encodeExplore, type Widget } from "derive-dashboards/core";
import { decodeExplore } from "derive-dashboards/core/schema";
import { Dashboard, Explore, type ExploredFrom } from "derive-dashboards/vue";
import { computed, ref, shallowRef } from "vue";

const exploring = ref(true);
const chart = shallowRef(decodeExplore(location.hash.slice(1))); // a link's, or none
const from = shallowRef<ExploredFrom>(); // the tile it came from
const opened = ref<{ id: string; widgetId: string }>();

// Left out where there is none: a Vue prop given `undefined` is still given.
const starts: Widget[] = []; // charts to start from, before a question
const exploreWith = computed(() => ({
	starts,
	...(chart.value === undefined ? {} : { chart: chart.value }),
	...(from.value === undefined ? {} : { from: from.value }),
}));

function onStateChange(_: unknown, made: Widget | undefined) {
	history.replaceState(null, "", made === undefined ? location.pathname : `#${encodeExplore(made)}`);
}
function onExplore(tile: Widget, at: ExploredFrom) {
	chart.value = tile;
	from.value = at;
	exploring.value = true;
}
function onOpenDashboard(id: string, at: { widgetId: string }) {
	opened.value = { id, widgetId: at.widgetId };
	exploring.value = false;
}
</script>

<template>
	<Explore v-if="exploring" v-bind="exploreWith" @state-change="onStateChange" @open-dashboard="onOpenDashboard" />
	<Dashboard
		v-else-if="opened"
		:key="`${opened.id}:${opened.widgetId}`"
		:id="opened.id"
		start-editing
		:in-view="opened.widgetId"
		@explore="onExplore"
	/>
</template>
```

`@state-change` gives the builder's state and the chart it makes; Explore opens `chart`
again only when it is another chart than the one it gave you; no chart, after one, starts the
page afresh (Explore pressed again in your nav). `:builder` takes the builder's own options
(`startRange`, `copyJson`, `keptLocked`, `favorites`, `onResult`); its `filters` (drawn on the
filter line) and `extras` (drawn in Options) are React nodes, for a host that draws them in
React. `examples/acme/web/vue/App.vue`
is this with a nav and the browser's own history.

## While it loads, and when it cannot

Until React has drawn, a `<Dashboard>` shows the loading skeleton the React one shows until its
document is read: the same markup, so nothing moves when React takes over. On a server (Nuxt,
or any Vue server render) that skeleton is what is rendered, and no React is loaded there. Its
word is `messages.loading`.

If React cannot be loaded, each component says so in its place, "This dashboard could not be
loaded.", with Try again, and the provider's `@error` hears of it. Try again asks for it
again, which loads it when the network had dropped. A page left open across a deploy asks for
a file that is gone, and no asking again brings it back: reload the page. Vite says so for
this as it does for a lazy route of your own, so one line covers both:

```ts
addEventListener("vite:preloadError", () => location.reload());
```

`@error` also hears of what throws while React draws. A tile whose renderer throws says so in
the tile, in the error state a refused query shows, and the rest of the dashboard stays; it
tries again when its answer, its widget or the renderers change. `@error` is called with what
was thrown and, for a tile, a second argument naming it (`TileAt`: `widgetId`, `kind` and
React's `componentStack`, as React's `onError` gets them); for a load that failed or another
part, the second argument is left out:
`@error="(error, tile) => log.error(error, tile)"`. Any other part that throws
says so in its own place, and the parts beside it stay. A provider that cannot be drawn at all (a `client` that
is not there yet) leaves every part under it saying so, and they are drawn when it can be.
Both slots are yours to draw:

```vue
<Dashboard id="default:overview">
	<template #loading><MySkeleton /></template>
	<template #error="{ error, retry }">
		<MyNotice :error="error" @retry="retry" />
	</template>
</Dashboard>
```

A dashboard that React has drawn says its own failures (signed out, refused, the server
unreachable) as the React one does: [React](react.md#when-the-dashboard-cannot-be-loaded).

## Look

The stylesheets are the React ones, and everything in [React](react.md#words-and-look) about
`--dd-*` variables, dark mode, `tiles="cards"` and Tailwind's layer order holds as written.
Import `theme-unlayered.css` in place of `theme.css` under Tailwind 3 or a bare reset, as it
says.

Each component is one `<div>` of your page, with what React draws inside it. `class` and
`style` on the component land on that element, so place a dashboard or the list by its own
class: a rule written for a React page as `.workspace > .dd-list` is `.workspace > .my-list`
here. The element carries `data-dd-island` (`loading`, `drawn` or `failed`).

## What still takes React

Parts of the dashboard a host draws itself are React components, because they are drawn inside
React's tree:

- a tile renderer of your own (`renderers`),
- a filter bar of your own (`components.FilterBar`),
- `link` (use `navigate` for a router) and `renderItem`.

Each is passed as it would be in a React app, from a `.tsx` file of yours. Everything else is
props, listeners and CSS. The hooks (`useDrill`, `useDraft`, `useBuilder`, ...) and the parts
they place (`DrillPanel`, `WidgetBuilder`, `EditBar`) are for a React page; a Vue page gets
them through `<Dashboard>`.

To type drill items by source, register your server on the React entry, where the type lives:

```ts
declare module "derive-dashboards/react" {
	interface Register {
		server: typeof dashboards;
	}
}
```

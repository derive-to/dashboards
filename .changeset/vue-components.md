---
"derive-dashboards": minor
---

Vue 3 apps get the dashboards as Vue components: `derive-dashboards/vue`.

- `DashboardsProvider`, `Dashboard` and `DashboardList` are Vue components with the props of the React components of the same names, held to them by the compiler. A template writes them in kebab case and a callback as a listener: `@view-change`, `@publish`, `@removed`, `@copied`, `@drill`, `@item`, `@open`. The client, `createDashboardsClient`, comes from the same entry.
- They draw the React dashboards in an element of the Vue page, so everything is there: editing with drag and resize, the widget builder, review and publish, history, filters, drill-in, the package's charts. What React draws is the React page's markup unchanged, inside one element per component that is the Vue page's own (a rule written `.workspace > .dd-list` for a React page names that element here).
- React is loaded when the first dashboard or list is shown, never with the page: the components add about 5 kB gzipped to a Vite build's first load. `react` and `react-dom` are installed as peers; `vue` is a new optional peer (3.5 or later).
- A list and a dashboard under one provider share one cache, as in a React app: a dashboard published is fresh in the list beside it.
- `navigate` on the provider sends the links the library draws through your router (`(href) => router.push(href)`).
- Until React has drawn, a dashboard shows the same loading skeleton the React one shows, on a server too (Nuxt). If React cannot be loaded, or the provider or a part throws while it is drawn, each component it leaves undrawn says so with Try again, `#loading` and `#error` slots replace either, and the provider's `@error` hears of it. A page left open across a deploy needs a reload, which `@error` is the place for.
- A tile renderer, a filter bar of your own, `link` and `renderItem` are still React components.

`docs/vue.md` has the vue-router recipe for keeping the view in the address. The Acme sample has its page in Vue at `/vue/`.

Also: `DashboardListProps` is exported from `derive-dashboards/react`.

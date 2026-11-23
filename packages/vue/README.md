# @derive-to/dashboards-vue

Vue 3 components for Derive Dashboards. Published as `derive-dashboards/vue`; how a host uses
them is in [docs/vue.md](../../docs/vue.md).

| Export | What it is |
| --- | --- |
| `DashboardsProvider` | The client, the words and the settings every dashboard under it shares, as the React provider takes them, with `navigate` for the links the library draws and `@error`. It draws nothing of its own. |
| `Dashboard`, `DashboardList` | Vue components with the props of the React components of the same names. Each is one element of the Vue page, which React draws into. `#loading` and `#error` slots stand in until React has drawn, or when it could not. |
| `createDashboardsClient`, `DashboardsError` | The client, which is plain TypeScript: calling it loads no React. |

The dashboards are the React ones (`@derive-to/dashboards-react`), and nothing here draws a
dashboard itself. How the two sides meet:

- `src/react/stage.tsx` is the React side, and the only file that imports React. It opens one
  React root per provider and draws each Vue component's part through a portal into that
  component's element, so the parts share one React provider and its cache.
- `src/island.ts` is what a Vue provider keeps: the parts shown under it, and the stage once it
  has arrived. It asks for the stage with a dynamic import when the first part is shown, so
  React, the dashboards and the charts are in a chunk a page loads only when it shows a
  dashboard. `test/bundle.laws.test.ts` holds that.
- `src/props.ts` declares each Vue prop from the React component's own prop type. A prop
  missing, added or of another type does not compile.
- `src/components.ts` shows, until React has drawn, the loading skeleton the React
  `<Dashboard>` shows; `test/loading.laws.test.tsx` holds the two to the same markup.

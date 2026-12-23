# Daily vs Free Play

A custom React comparison using only public imports from the local build. Run these commands from the repository root with Node 22.18 or later.

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm --filter example-cutback start
```

Open [the sample](http://127.0.0.1:47329). The server listens on loopback and keeps a synthetic dataset in memory. Restart it after changing the example. Rebuild first if you change the library.

Open [the full dashboard](http://127.0.0.1:47329/?dashboard) to use the same renderer with Derive’s own filter bar and tabs.

## What to try

Choose a device and check the overlap. A browser can play both modes. In the full sample, adding 130 to 175 counts 65 people twice. The second query counts each browser once across both modes.

| Device | Daily only | Both | Free Play only | Distinct players |
| --- | ---: | ---: | ---: | ---: |
| All devices | 65 | 65 | 110 | 240 |
| Mobile | 44 | 43 | 73 | 160 |
| Desktop | 21 | 22 | 37 | 80 |

In the browser's Network panel, look for `/dashboards/tiles`. Each selection sends one request with two query references. Expand **Compare by day or hour**. This mounts a separate saved tile for the selected interval. Switching to **Hour** only requests that tile. On Dec 22, first-time players are still waiting for a full next day. Their return rates say **Pending**.

## How it works

- [kinds.ts](kinds.ts) says what the two widgets are: the comparison needs two queries, `main` and `audience`. The server and the page are given the same two.
- [model.ts](model.ts) defines one distinct-player measure. The widget uses it grouped by mode in `main` and ungrouped in `audience`. Both use the same device filter.
- [comparison.tsx](comparison.tsx) draws each kind of widget from the answers it names. The comparison checks the saved filters and the filters and dates on both answers before computing overlap. If you edit just the main query to exclude an hour, the comparison asks for matching filters. It also refuses measure-specific filters in this example. The summary and breakdown share the same denominators.
- [screen.tsx](screen.tsx) owns the page layout and uses `DashboardTile` for each view. A full dashboard can use the same widget and renderer.
- [server.ts](server.ts) serves the example and the standard dashboard handler. Its fixed viewer and generated values are for local testing only.

This fixture assigns each browser's activity in a mode to a single hour. That makes the sample flags valid at each grain. For real events, compute repeat and return flags at the requested grain and deduplicate browsers across the whole selected period. Adding distinct hourly counts overstates reach. The sample does not connect to Cutback's analytics service.

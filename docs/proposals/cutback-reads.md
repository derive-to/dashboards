# Cutback fixture · two reads of one saved widget

Part of the [custom analytics proposal](custom-analytics.md). This is a standalone
experiment with the **published 0.46.0 API**. It uses synthetic starts, an in-memory
document store and a local handler. It makes no requests to the game. No changes to the
library are needed. This exercises the client and server below React, including the
wire format. It does not demonstrate editor or renderer behavior.

In an empty directory using Node 24, install the packages below. Save the JavaScript
block as `example.mjs` and run `node example.mjs`. Success prints one line. The fixed
viewer and permissive access function belong only in this isolated fixture.

```sh
npm install derive-dashboards@0.46.0 @duckdb/node-api@2.0.1-r.2 @electric-sql/pglite@0.5.11 react@19.3.1 react-dom@19.3.1
```

Start at `client.getDashboard` to see the app code. The first part just sets up the
model and a saved widget. Counts here are small additive numbers. A production renderer
must use the answer's column metadata and preserve exact cells.

```js
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { DuckDBInstance } from '@duckdb/node-api';
import { PGlite } from '@electric-sql/pglite';
import { createTables, deriveDashboards, duckdbConnection, postgresStore } from 'derive-dashboards';
import { defineDashboard, defineModel } from 'derive-dashboards/core';
import { createDashboardsClient } from 'derive-dashboards/react';

const db = await DuckDBInstance.create(':memory:');
const pg = new PGlite();
const run = tx => async (sql, args) => (await tx.query(sql, [...args])).rows;
const database = postgresStore({
  run: run(pg),
  transaction: fn => pg.transaction(tx => fn(run(tx))),
});
await createTables(database);

const count = of => ({ kind: 'sum', of, numeric: 'float', merge: 'sum', drill: false });
const model = defineModel({ version: 1, sources: {
  plays: {
    in: 'main', key: ['mode', 'day'],
    sql: `SELECT * FROM (VALUES ('daily','Mon',3), ('daily','Tue',5),
          ('free','Mon',13), ('free','Tue',2)) t(mode,day,starts)`,
    dimensions: {
      mode: { kind: 'string', column: 'mode', collation: 'binary' },
      day: { kind: 'string', column: 'day', collation: 'binary' },
    },
    measures: { starts: count('starts') },
  },
}});
const main = {
  kind: 'aggregate', source: 'plays',
  measures: [{ id: 'm1', measure: 'plays.starts' }],
};
const detail = { ...main, dimensions: [{ id: 'd1', member: 'plays.day' }] };
const kinds = { widgetKinds: ['run-history'] };
const document = defineDashboard(model, {
  meta: { title: 'Practice' },
  controls: [{ id: 'mode', label: 'Mode', member: 'plays.mode',
    kind: 'filter', ops: ['equals'], multi: false }],
  widgets: { history: {
    title: 'Starts', kind: 'run-history', queries: { main, detail },
  } },
  tabs: [{ id: 'overview', title: 'Overview',
    layout: [{ widget: 'history', x: 0, y: 0, w: 12, h: 5 }] }],
}, kinds);
const server = deriveDashboards({
  ...kinds, basePath: '/workspace', model, database, dashboards: [{key: 'demo', document}],
  connections: { main: duckdbConnection(db) }, secret: randomBytes(48).toString('hex'),
  viewer: () => ({ id: 'fixture', roles: ['reader'], tenant: {} }),
  access: { can: () => true }, trustedOrigins: ['https://example.test'],
});
const client = createDashboardsClient({
  baseURL: 'https://example.test/workspace',
  fetch: (url, init) => server.handler(new Request(url, init)),
});
const dashboardId = 'default:demo';
const { version } = await client.getDashboard(dashboardId);
const picks = { mode: { op: 'equals', values: ['daily'] } };
const tiles = ['main', 'detail'].map(query => ({ widgetId: 'history', query }));
// The same widget ID appears twice. An answer line identifies its request by index.
const answers = new Map();
for await (const line of client.tiles({ dashboardId, version, picks, tiles })) {
  if ('done' in line) break;
  if (!line.ok) throw Error(line.error.code);
  assert.equal(line.result.status, 'complete');
  assert.ok(!line.result.unreadable);
  answers.set(tiles[line.i].query, line.result.rows);
}
assert.deepEqual(answers.get('main'), [[8]]);
assert.deepEqual(answers.get('detail').toSorted(), [['Mon', 3], ['Tue', 5]]);
assert.deepEqual((await client.queryRun(main)).rows, [[23]]);
// A misspelled query fails independently. Stream order is immaterial.
const mixed = [tiles[0], { widgetId: 'history', query: 'absent' }];
const results = new Map();
for await (const line of client.tiles({ dashboardId, version, picks, tiles: mixed })) {
  if ('done' in line) break;
  results.set(line.i, line.ok ? line.result.rows : line.error.code);
}
assert.deepEqual(results.get(0), [[8]]);
assert.equal(results.get(1), 'TILE_UNKNOWN');

// A conflicting document version can fail the entire request.
async function conflictingRead() {
  const wrong = { dashboardId, picks, tiles, version: version + 1 };
  for await (const line of client.tiles(wrong)) {
    assert.fail('Unexpected line ' + JSON.stringify(line));
  }
}
await assert.rejects(conflictingRead, { code: 'VERSION_CONFLICT' });
await pg.close();
db.closeSync();
console.log('Daily 8, detail 3 + 5, all modes 23. Both failure checks passed.');
```

## What this settles

- A single public request can ask for two queries of one widget. Both inherit the
  same mode pick. A map keyed only by widget ID would lose one answer.
- A standalone read has the same measure definition and no dashboard pick.
  Try removing `picks` from the first stream. The total becomes 23 and the day
  totals become 16 and 7. The assertions deliberately fail.
- A failed query and a conflicting document need different recovery paths.
  A companion read can fail while main succeeds. A version conflict warrants
  refreshing the document before retrying the group.

The remaining question is how much of that coordination a host should own in an
editable dashboard. See the [pilot and failure cases](cutback.md).

## The same widget on a product page

The server fixture is sufficient to check the data. For a React host using the same
document, here is the complete client-side registration for a minimal headline. It
intentionally consumes only main. The same `Starts` body can accept a formatted value
from the app's own loader. Pass a stable viewer key that changes with the session
and the context-bound provider settings used by the host.

```tsx
import {
  DashboardTile, DashboardsProvider, fitted, formatCell,
  type DashboardsClient, type TileRendererProps,
} from 'derive-dashboards/react';
import { CHARTS_RENDERERS } from 'derive-dashboards/charts-react';

function Starts({ value }: { value: string }) {
  return <p><strong>{value}</strong> starts</p>;
}

function RunHistory(props: TileRendererProps) {
  const { answer, widget } = props;
  const main = widget.queries.main;
  const column = answer.columns[0];
  const cell = answer.rows[0]?.[0];
  if (answer.unreadable || answer.status !== 'complete') return <p>Starts unavailable</p>;
  if (main?.measures[0]?.measure !== 'plays.starts' || column?.role !== 'measure'
    || answer.columns.length !== 1 || answer.rows.length > 1) {
    return <p>Choose Starts with no grouping.</p>;
  }
  if (cell == null) return <p>No observation</p>;
  return <div {...fitted(props.fit)}><Starts value={formatCell(cell, column, props)} /></div>;
}

const renderers = { ...CHARTS_RENDERERS, 'run-history': RunHistory };

export function DailyStarts({ client, viewerKey }: {
  client: DashboardsClient;
  viewerKey: string;
}) {
  return (
    <DashboardsProvider client={client} viewerKey={viewerKey} renderers={renderers}>
      <DashboardTile dashboardId="default:demo" widgetId="history"
        picks={{ mode: { op: 'equals', values: ['daily'] } }} />
    </DashboardsProvider>
  );
}
```

Load the [usual styles](../react.md#the-whole-thing) once. Inside an existing provider,
register the renderer there and use just the inner tile. Replacing that tile with
`<Dashboard id="default:demo" />` renders the saved board with its own controls. Its
initial unfiltered total should be 23. The standalone tile above explicitly selects
Daily and should show 8. The example deliberately keeps the two scopes visible in code.

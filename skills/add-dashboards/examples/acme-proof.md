# Example: the proof, on Acme

The library's sample app (`examples/acme`, MIT) proves its dashboard the way `references/proof.md`
asks. Its tests are the model for your throwaway proof script: `examples/acme/test/numbers.test.ts`
(every tile equals the app's answer) and `examples/acme/test/tenancy.test.ts` (no row crosses a
customer). In a real app, the right side of each comparison is the app's own data function, not
SQL; Acme has none, so it spells its access rules out in SQL.

## 1. Fix the moment, and each tile's window

Pin "now" so the library and the app read the same window, and write the window down the way the
tile means it. Acme's dashboard is in New York; "last 30 days" with today is:

```ts
const NOW = new Date(Date.UTC(2026, 10, 11, 12));
const FROM = "(timestamp '2026-10-13 00:00' AT TIME ZONE 'America/New_York')";
const TO = "timestamptz '2026-11-11T12:00:00Z'";
const dashboards = acmeDashboards(db, () => NOW); // the server, with `now` pinned
```

## 2. Ask as each person, the way the app signs them in

The request carries the same session the app gives that person (in Acme a cookie), so the real
`viewer(request)` runs, not a stand-in:

```ts
async function tile(person: string, widgetId: string) {
	const response = await dashboards.handler(
		new Request("http://acme.test/api/dashboards/dashboards/tile", {
			method: "POST",
			headers: { cookie: `acme_person=${person}`, "content-type": "application/json" },
			body: JSON.stringify({ dashboardId: "default:overview", widgetId }),
		}),
	);
	return response.json();
}
```

If a session cannot be made in a script, call `dashboards.api.tile({ viewer, body })` with the
viewer your `viewer` function returns for that person, and say so in the PR.

## 3. Every tile, every row, strict equality

Each tile against the app's answer to the same question, for the same window and the same
person's reach. Exact values compare as text; nothing is rounded or defaulted:

```ts
const [open] = await one(`SELECT count(*) FROM task t JOIN project p ON p.id = t.project_id
	WHERE p.org_id = 'acme' AND ${IN_RANGE} AND t.status <> 'done'`);
expect((await tile("ada", "open")).rows).toEqual([[{ t: "int", v: String(open) }]]);

// Grace sees only her team's projects: the app's rule, spelled out.
const expected = await sql(`SELECT t.status, count(*) FROM task t JOIN project p ON p.id = t.project_id
	WHERE p.org_id = 'acme' AND p.team = 'design' AND ${IN_RANGE} GROUP BY 1 ORDER BY 1`);
expect((await tile("grace", "byStatus")).rows).toEqual(expected.map(([s, n]) => [s, { t: "int", v: String(n) }]));
```

Print a table, one line per person and tile, `equal` or the two values, and paste it in the PR
(numbers here are illustrative):

```
person  tile        library            app                result
ada     open        int 41             41                 equal
grace   byStatus    3 rows             3 rows             equal
hal     open        int 38             38                 equal
nobody  open        int 0              0                  equal
```

## 4. Nothing crosses a customer

Acme's strongest check changes, in a second database, every row a person must not see (another
workspace's rows; for Grace, other teams' projects too) and shows every tile, the rows behind it
and the filter values come out the same. A script can do the simpler half: ask as Hal (Globex)
for Acme's data by every route the app offers, and show each refused or empty:

```
hal → tile of an Acme-only dashboard id           404
hal → /query/run over task, header x-tenant=acme  rows from Globex only
signed out → any tile                             401
```

## 5. Stored dashboards

As Ada, customize the dashboard and save it; as Hal, list dashboards (Ada's copy is absent), open
it by id (refused), and try to apply a change to it (refused).

## 6. See it

Start the app, sign in as Ada and as Hal, open the dashboard, close any browser prompt, and take a
screenshot of each. The numbers on screen are the ones in the table above.

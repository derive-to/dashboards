# Concepts

How Derive Dashboards thinks about your data, who sees what, and where you can plug in.
Read the [quick start](quick-start.md) first.

## The model

A model describes your tables as **sources**. A **measure** computes a value for each group,
such as a count, sum, percentile or ratio. A **dimension** is a field you group or filter by,
such as plan, offer date or discount percentage. Ids are written
`source.name`, or `source.join.name` for a dimension one join away, such as
`job.agent.name`.

### What one row represents

Consider a chart of weekly offer acceptance by plan over the last 90 days.

| Term | Meaning in this example |
| --- | --- |
| Source grain | One row per offer shown in the source table. |
| Time range | The last 90 days of offers. |
| Time grain | Choose **Week** under **Group dates by** (`time.grain: "week"`). |
| Time bucket | One particular week, such as the week beginning November 2 on a Monday-start calendar. |
| Result grain | One detail row per week and plan. |
| Measure | Acceptance rate for that week and plan, calculated as offers accepted divided by offers shown. |
| Series | One line per plan, showing its acceptance rate across weeks. |

Choosing **Whole period** under **Group dates by** keeps the 90-day range and the plan
grouping. Each detail row now gives one plan’s rate across the whole period.

Within a week, accepted-offer counts are **additive across plans** if each offer belongs to
exactly one plan. To get the weekly acceptance rate across those plans, divide the total
accepted by the total shown. The counts use `merge: "sum"`. The rate uses `kind: "ratio"`
and `merge: "none"`. See [Measures](#measures) for the model syntax.

### A source of your own SQL

A source reads a `table`, or, when the data takes a join, a CTE or a function to shape,
your own `sql`:

```ts
openOrders: {
	in: "main",
	sql: `
		SELECT o.id, o.org_id, o.total_cents, o.created_at, c.region
		FROM orders o JOIN customers c ON c.id = o.customer_id
		WHERE o.status <> 'cancelled'`,
	key: ["id"],
	tenant: { columns: { org: "org_id" } },
	policy: { rules: [{ allow: "all" }] },
	measures: { revenue: { kind: "sum", of: "total_cents", numeric: { scale: 2, stored: "minor_units" }, merge: "sum" } },
	dimensions: { region: { kind: "string", column: "region", collation: "binary" } },
}
```

- The SQL is one `SELECT` (or `WITH ... SELECT`), with no parameters and no semicolon inside.
  It is model code, written by you, never built from a request.
- It is read as a subquery. Everything the source declares still applies on top: the tenant
  filter, the row policy, locks, required filters, the query's filters, joins and members.
  So the SQL never needs to filter by tenant or viewer, and should not try to.
- Its key is taken on your word, as an unproven view's is: a query holds no constraint. So is
  an exact measure's scale when the column is `numeric`: Postgres describes a query's result
  without its precision and scale, so cast it in the SQL (`CAST(amount AS numeric(18, 2))`)
  and declare the same scale.
- `derive-dashboards check` describes the query without reading a row, checks every column the
  source reads is in its result with the type its members expect, and names a query that does
  not run (`SQL_NOT_RUNNABLE`, with Postgres's message).
- An index on the tables underneath is what makes it fast; Postgres plans through the subquery.

For a data layer that is entirely your own (another database, an API, your own SQL for every
read), see [Your own data layer](custom-data-layer.md).

### Measures

```ts
measures: {
	count: { kind: "count", merge: "sum" },
	users: { kind: "count", distinct: "user_id", merge: "none" },
	revenue: { kind: "sum", of: "amount_cents", numeric: { scale: 2, stored: "minor_units" }, merge: "sum" },
	avgPrice: { kind: "avg", of: "price", numeric: "float", merge: "none" },
	p90: { kind: "percentile", of: "duration_ms", p: 90, merge: "none" },
	conversion: { kind: "ratio", numerator: "orders", denominator: "visits", merge: "none" },
}
```

- `merge` says how partial results combine: `sum`, `min`, `max`, or `none` when they cannot
  be combined (distinct counts, averages, percentiles, ratios). It must be true of the kind,
  since an answer tells a chart from it whether a split's parts add up: a count and a sum take
  `sum`, a min takes `min`, a max takes `max`, and every kind takes `none`. The model check
  refuses any other pair, such as an average with `merge: "sum"` (`MEASURE_MERGE`; for a
  percentile or a ratio, which take only `none`, `PERCENTILE_MERGE` and `RATIO_MERGE`).
- A measure can carry its own `where` filter, for example "failed jobs".
- A measure over a column can carry a `unit` (`unit: "USD"`): a sum, a min, a max, an average
  and a percentile. Every tile then writes its values as amounts ("$347.01") when the unit is
  an ISO 4217 currency code; any other unit ("RPM") writes no money. A count and a ratio have
  none.
- A measure can say which way is better, `better: "higher"` or `better: "lower"`, on any kind.
  A change of it against the period before is then drawn for the better or the worse: green
  and red, and said in words. More churn is worse, so a count of cancellations takes
  `churned: { kind: "count", where: ..., merge: "sum", better: "lower" }`. A chart tile reads it
  too: a funnel's drop is set in the colour of worse, a heatmap outlines its lowest cell where
  lower is better, and a bar's gap from its goal, the sides of a level, a line against its
  period before and an interval clear of its line are drawn as better or worse
  ([Levels and goals](#levels-and-goals)). Without it nothing
  is coloured: the library never guesses, since more revenue is good and more churn is not. A
  ratio's `better` is its own, never its numerator's. A query's calc takes the same `better`,
  read from the calc alone, since a formula can turn the sign around; a query's measure entry
  does not, its measure's is the model's. Any other value is refused (`MODEL_SHAPE`).
- **Statistics of one thing** say so with `quantity`. An average, a median and a P90 of one
  column each take `quantity: { label: "First response time", statistic: "Median" }`, with the
  same `label`. The builder lists the quantity once and adds its first statistic. A search that
  names a statistic adds that one, and a menu on the measure changes it in place. A quantity
  with one statistic is listed as that measure.

### Exact numbers

Money and other exact values are declared with `numeric: { scale, stored }`:

- `stored: "minor_units"`: the column holds whole numbers of 10^-scale (cents at scale 2).
- `stored: "decimal"`: the column is a Postgres `numeric(p, s)` with the same scale.

Exact values are summed without rounding and returned as **text** in a cell like
`{ t: "decimal", v: "1234.56" }`, so they never pass through a floating-point number. An
exact measure's `of` may be a column, a sum or difference of columns, or a column times a
whole number. Anything else, such as price times quantity, must be declared `"float"`.
A stored value must be below 10^38 minor units, the bound under which no sum can overflow;
a larger one, like a value with more places than the scale, is left out and counted in the
answer's `unread`.

The SQL engine, custom sources, and the oracle count unread values once per column.
Within one query, exact measures that share a column must use the same `stored` form.
For `decimal`, they must also use the same scale. This includes columns in expressions
and ratio operands. A conflict returns `QUERY_INVALID`. You can query the measures
separately. For `minor_units`, different scales are allowed because each measure
reads the same whole numbers.

### Dimensions

```ts
dimensions: {
	status: { kind: "string", column: "status", collation: "binary" },
	email: { kind: "string", column: "email", collation: "ci" },
	createdAt: { kind: "time", column: "created_at", storage: "timestamptz" },
	team: { kind: "ref", join: "team", label: "name" },
	size: { kind: "bucket", of: "amount", edges: [10, 100], labels: ["small", "medium", "large"] },
}
```

- Every string dimension declares its collation: `binary` (exact code points) or `ci`
  (case-insensitive, using Unicode simple case folding).
- Every time dimension declares its storage: `timestamptz`, `date`, `epoch_ms`, `epoch_s`,
  `text_parseable` (ISO text), and others. The engine never guesses.

### Time zones

The standard view is one zone for everyone who opens a dashboard: its own, otherwise the
host's (`time.timezone`), otherwise UTC, so two people never read different numbers for
"today". A host that sets `time.viewerZone: true` lets a viewer switch to their own zone, for
themselves: their requests carry it in the `x-dashboards-zone` header (`ZONE_HEADER`), an
unknown zone is ignored, and nobody else's view changes. A zone changes how time is grouped
and shown, never which rows anyone can see.

- **Day, week, month, quarter, year** buckets are local dates, labelled `2026-11-01`. A day
  is 23 or 25 hours on a clock-change day.
- **Hour** buckets are real hours, labelled by the instant they start,
  `2026-11-01T05:00:00.000000Z`. The repeated 1 AM in autumn is two buckets; the skipped 2 AM
  in spring is none.
- **Ranges** are `[from, to)`. "Last 7 days" starts at local midnight. An explicit end may be
  a date (`2026-03-01`, meaning that day's first instant in the zone) or a time with its offset.
- **A `date` column never shifts**: 1 March is 1 March in every zone. It cannot be grouped by hour.
- **A `timestamp` column with no zone** must name the zone it was written in, and what to do
  with a wall-clock time that happened twice (`earlier`, `later`, `exclude`) or never
  (`shift_forward`, as Postgres does, or `exclude`):

```ts
loggedAt: {
	kind: "time",
	column: "logged_at",
	storage: { timestamp: { zone: "America/New_York", ambiguous: "earlier", nonexistent: "shift_forward" } },
},
```

Instants are exact to the microsecond from year 1 to 9999 (they are held as `bigint`
microseconds). Text time is RFC 3339 (section 5.6: `T` or `t`, `Z` or `z`, a fraction of any
length) or a space for the `T`, and Postgres's own form (`2026-11-20 10:00:00+00`) reads too.
A fraction past six digits is cut, never rounded, to the microsecond the instant falls in, so
a stored time is in a range exactly when its instant is; a range's end written that finely is
the first microsecond at or after it, for the same reason. Rows from your own data layer may
also hold a `Date` (node-postgres gives one for `timestamptz`) and, for an epoch column or an
exact amount, a `bigint`.

A value that does not read for its storage is left out and counted, never guessed: the
answer's `status` is `partial` and a `VALUE_UNREAD` warning names the column and the count.
When omitting even one value would mislead a reader, set `query.rejectUnread: true`.
The server then refuses that aggregate with `VALUE_UNREAD` (HTTP 422), even when
the row cap also applied. Other queries in the same batch can still succeed.
That holds for text that is not a time, a naive time its rule excludes, an instant outside
years 1 to 9999, an invalid `Date` (mysql2 gives one for a zero date), a NaN, an infinity or
any other value that is not one of its storage (an object, a boolean), and an amount that is
not a number of its storage (`"abc"`): every row is read, stored null, or counted. A NaN
amount is refused (`NUMERIC_STORAGE`). A `timestamptz` or `date` column is read by the database's own
type, so the SQL engine counts none there. An unknown zone name is refused.

### Joins

```ts
joins: {
	agent: { to: "agent", on: [["agent_id", "id"]], relationship: "many_to_one" },
}
```

For a SQL source, give a chain of direct joins a name to group and filter by a distant
parent. For example, suppose a ticket joins an agent, and the agent joins a team. Add
this to the ticket source alongside its `joins`.

```ts
paths: { assignedTeam: { to: "team", via: ["agent", "team"] } }
```

Ask for `ticket.assignedTeam.name`. Each step names a direct `many_to_one` or `one_to_one`
join on the preceding source. A path needs at least two steps and may visit each source
once. The final source must match `to`. Each step applies its own row access rules. A
missing or hidden parent gives a null dimension and keeps the ticket. A viewer needs
access to every source on the path.

Paths name dimensions for the SQL reader. Use direct joins for tenant and policy bindings,
locks through a join, and the custom reader. The SQL reader supplies `sql.sources` to
`ReadSession.run` with the model sources referenced by the statement, including access
checks. A host writing its own source SQL still tracks the tables inside that SQL.

## Tenancy and row policies

Both are opt-in. A model with no `tenant` is an app of one tenant: its viewers carry no
tenant, and every source is shared. A source with no `policy` lets every signed-in person read
every row (`"all"`). Once a model has tenant keys, every source must say **how it is tied to a
tenant**; one that does not is a model error, so adding tenancy never leaves a source open.

### Tenant

```ts
tenant: { keys: ["org"] },                         // on the model
tenant: { columns: { org: "org_id" } },            // on a source with its own column
tenant: { via: "artifact" },                       // through a parent row
tenant: { shared: true },                          // reference data, no tenant
```

`via` names a join declared on the same source, which must reach exactly one parent row:

```ts
comment: {
	table: "comment",
	in: "main",
	key: ["id"],
	tenant: { via: "artifact" },
	policy: { via: "artifact" },
	joins: { artifact: { to: "artifact", on: [["artifact_id", "id"]], relationship: "many_to_one" } },
	measures: { count: { kind: "count", merge: "sum" } },
	dimensions: {},
},
```

A comment is then visible only when its artifact is: same tenant, and allowed by the
artifact's row policy.

In a model with tenant keys, a request whose principal lacks a tenant value is refused
(`TENANT_MISSING`).

A tenant column of any type (text, uuid, integer) matches the principal's value when its text
form is that value, code point for code point: `O1` never reads `o1`'s rows, nor `007` the rows
of 7. The value is also compared in the column's own type, so a plain index on the tenant
column answers the test. A value the column's type cannot read (`acme` for an integer column)
is refused by the database rather than read as no rows.

### Row policies

```ts
policies: {
	admins: { rules: [{ when: { roles: ["admin"] }, allow: "all" }] },
	own: { rules: [{ allow: { column: "owner_id", op: "equals", viewer: "id" } }] },
},
```

- A source names a policy (`policy: "admins"`), writes one inline, says `policy: "all"`
  (every row, for signed-in users only), or follows its parent with `policy: { via: "artifact" }`.
- Rules match by **channel** first (`user`, `public_link`, `server`; a rule with no channel
  is for signed-in users only), then roles and attributes, and the first match wins.
- **No rule matches means no rows.** "Every row" only comes from a rule that applies and
  says `"all"`.
- A rule that needs a viewer value the viewer does not have allows no rows.
- A source with `policy: "all"` that joins a restricted source must set
  `acknowledgeOpenPolicy: true`, so an open source is never open by accident.

## Access

Your `access.can(viewer, verb, resource)` decides every action; it must answer, and there is
no default. The library asks each verb on its own, so answer them nested: whoever may
`manage` may also `edit`, and whoever may `edit` may also `view`.

| Resource | `view` | `edit` | `manage` |
| --- | --- | --- | --- |
| `{ kind: "dashboard", id, owner? }` | See it, run its tiles, see its history | Open a draft, change it, publish or discard it, run tiles against the draft; restore an old version | Change its lock |
| `{ kind: "tenant" }` (the viewer's tenant; in an app of one tenant, the whole app) | | Create a new dashboard | |
| `{ kind: "source", id }` | Read the source in a free query (the builder, an agent), in a widget or a filter someone adds, and through a field of it a drill adds to a tile of another source; with [`everyRead`](#the-readers-own-access), on every read | | |
| `{ kind: "member", id }` | Read that field in a free query, a new widget or filter, or as a field a drill adds; with [`everyRead`](#the-readers-own-access), on every read. Always a field you declared, by its own source's id (`team.name`, also when read as `task.team.name`) | | |

A dashboard's own tiles run under `view` on the dashboard; a widget someone adds or changes
needs `view` on every source and field each of its queries reads, so nobody builds a widget
over data they cannot see ([Edits and what they commit](#edits-and-what-they-commit)). Row
policies still apply to every answer.

A list of a field's values (a filter's list, `/meta/values`) needs the field and its source,
and nothing else. The library counts the list's groups by its own row count, never by a
measure of yours, so whoever may read a field lists its values whatever measures they may read.

That default suits a product whose customers each see their own data: whoever may open a
dashboard sees all of it, and `can` on a field decides only who may build with it. Two more
rules decide who may *read* a field, for an app where people in different roles open the same
dashboards: [the reader's own access](#the-readers-own-access) and
[sensitive columns](#sensitive-columns).

A stored dashboard comes with its `owner` (`{ id, kind }`, who made it), so a rule such as
"people edit what they made" reads it directly: `resource.owner?.id === viewer.id`. A built-in
has no owner, customized or not: its stored copy was made by whoever first pressed Edit, which
says nothing about who should change it.

A typical `can`: everyone signed in views; editors edit; admins manage.

```ts
access: {
	can: (viewer, verb, resource) => {
		if (resource.kind === "member" || resource.kind === "source") return verb === "view";
		if (verb === "view") return true;
		if (verb === "edit") return viewer.roles?.includes("editor") === true || viewer.roles?.includes("admin") === true;
		return viewer.roles?.includes("admin") === true;
	},
},
```

### The reader's own access

Set `access.everyRead: true` and `can` is asked about each source and field for the person
*reading*, on every read, as it always is for a free query:

```ts
access: {
	can: (viewer, verb, resource) => {
		// Staff see every customer's bookings; only finance reads what a guest paid.
		if (resource.kind === "member" && PAID.has(resource.id))
			return viewer.roles?.includes("finance") === true;
		return verb === "view" || viewer.roles?.includes("editor") === true;
	},
	everyRead: true,
},
```

With it, `view` on each source and field is needed to read them through:

- a dashboard's tiles, stored, in code or hosted, with or without picks;
- the rows behind a tile (`/dashboards/records`): its columns, the fields it is ordered by, and
  the fields on the source's key, since rows are paged in key order;
- a filter's list of values, its own or read from the rows, and a tile narrowed by a pick;
- a drill, the fields its tile already shows included;
- every agent tool, `open` among them, which calls the same endpoints.

Two kinds of field read another source, and are asked about as what they read:

- A **`ref`** shows a label of the source it joins. Its reader needs `view` on the ref itself,
  on the joined source, and on each field you declared on the label's column there: a ref to
  the owner's `name` needs `person` and `person.name`, as `task.owner.name` does.
- A field **shown as** another (`shownAs`) needs `view` on the field that names it and on that
  field's source. It needs nothing else of that source: where the names are read from their
  own table by its id field, a reader who may not read that field still gets the names, read
  through the rows that hold the ids.

A tile that reads a field its reader may not read is refused with `FORBIDDEN`, naming the
field; the other tiles of the page still answer. The host is asked about each source and field
once in a request, however many tiles read it. A tile's answer and a drill's summary say
whether the rows behind them open *for this reader* (`can.items`), and a drill offers only the
fields it will then answer, so nobody is offered rows or a field and then refused them. An
editor who sets a lock needs `view` on what its filter reads, since a
lock is a filter they could test rows with; a person who only reads a locked dashboard is not
asked about its lock.

Left out, nothing changes: a dashboard's own tiles run under `view` on the dashboard alone, and
a `ref` is asked about by its own id, in a free query too.

`can` names fields, so it guards exactly the fields it names. A field added later is as open
as your `can` makes it: write it as a list of what a role may read, not of what it may not.
To guard a *column*, whichever fields read it, mark it sensitive.

### Sensitive columns

Mark a field `sensitive: true` and decide who reads it in `access.sensitive(viewer, member)`.
With no `sensitive` function, nobody does.

```ts
// A booking app's staff: customer success sees every booking, never a guest's email.
dimensions: {
	guestEmail: { kind: "string", column: "guest_email", collation: "ci", sensitive: true },
},
// ...
access: {
	can,
	sensitive: (viewer, member) => viewer.roles?.includes("finance") === true,
},
```

**The rule follows the column, not the name.** A column is sensitive when a field or measure
marked `sensitive` reads it on its own source, and every other field that can show that
column's values is sensitive with it, with nothing more to write:

| A field of the same source that | Is sensitive too |
| --- | --- |
| is another dimension on the column | yes |
| reads it in an `expr` (`coalesce`, `length`, a `case`), or buckets it | yes |
| is a `ref` to it through a join, or is `shownAs` it | yes |
| is a `min`, `max`, `sum`, `avg` or `percentile` over it, or a ratio of one | yes: each returns its values, or gives them away over few rows |
| is a count, or a count of its different values | no: it answers how many, and stays open to everyone |

The host is asked about the field it marked, never about one the rule found: a viewer reads a
field only when `access.sensitive` allows them every marked field whose column it shows. So a
`sensitive` function that names one field keeps working, and one that allows a role allows it
everything derived from that field.

**What a mark covers.** A mark makes columns of the marked member's *own source* sensitive, and
only those:

- a field marks its column; an `expr` marks every column in it, and a bucket its column;
- a measure marks the column it reads, whatever its kind: a marked sum over `amount` makes
  `amount` sensitive, and so does a marked count of its different values, though a count shows
  none of them. A measure over an expression marks each column in it, and a ratio its parts';
- a `ref`, which reads no column of its own source, marks the columns of its source its join
  matches rows by; a field `shownAs` another marks its own column.

**A mark never crosses to another source.** Marking `task.ownerId` (shown as the owner's name),
or a `ref` to that name, keeps that field from viewers the host does not allow. It does not
make `person.name` sensitive, so `person`'s own tiles, records and model check are untouched.
To guard the name wherever it shows, mark `person.name`: every `ref` to it and every field
shown as it is then sensitive with it, as the table says.

A viewer who is refused cannot group by the field, list its values, filter or search by it,
order by it or measure it: in a free query, a dashboard's tile, the rows behind one, a filter's
list, a drill, or an edit to a draft (a widget, a filter or a lock that reads it). `/meta` does
not list it for them. Three things follow for everyone, whoever is allowed:

- **Records never show or are ordered by a sensitive field**, since the rows behind a tile are
  shown to everyone who sees it. The model check refuses one named in `records.columns`,
  `records.order` or `records.title`, or by itself in `drill.prefer`
  (`RECORD_COLUMN_SENSITIVE`, `HINT_INVALID`, `DRILL_PREFER_SENSITIVE`), and the default columns
  leave it out, for viewers the host allows too. A source's `time` is not refused when it is
  sensitive, since it does more than order rows: its rows are then read in key order, not
  newest first, for everyone alike, so the rows behind a tile that shows nothing sensitive stay
  open.
- **A source's key is guarded with its column.** Rows are paged in key order, so where a key
  column is sensitive, however it was marked (a field on it, an expression over it, or a
  measure that only counts it), the rows are listed only to viewers the host allows every
  marked member of that column (`RECORDS_DENIED`, and a 403 on `/dashboards/records` and
  `/query/records`, for the rest). An item's key then leaves as an opaque id, with no link.
- **A drill never lists a sensitive column's values.** A count of different emails opens on
  its number, its Breakdown and its trend; its Records answer `DISTINCT_HIDDEN`.

### Edits and what they commit

Nobody builds on what they may not read, and nobody commits it either:

- **An edit** (a widget, a filter, a lock) needs `view` on every source and field it reads, and
  reads nothing sensitive for its editor. A filter is asked about as a free query grouped by
  its field would be: the field's source, the field by the id its own source declares
  (`person` and `person.name` for `task.owner.name`), and the name it is shown as, which its
  list would show.
- **A whole document** brought back (a restore, a copy) is checked as if its editor had made
  each part of it: its queries, its filters, its own filter for each source
  (`scope.bySource`), and its lock when that differs from the current one.
- **A publish, and a draft moved onto a newer version,** are checked again as their author's
  access stands *then*: whatever the draft changes from the published dashboard must read
  nothing sensitive for them and, with [`everyRead`](#the-readers-own-access), nothing `can`
  refuses them. What it changes is each query that is new or different (query by query: a
  widget's other queries are not read again), a filter that is new or different in more than
  its label, and a lock entry that is new or different. What it leaves as published is not
  theirs to answer for, and neither is a title, a display, a place on the page, or anything
  the draft only takes out: nobody is kept from removing what they may no longer read. So a
  draft made before its author lost access, or before a field was marked, is not a way around
  the rule: the publish is refused with `FORBIDDEN`, naming the field, and the draft stays as
  it is. Dropping the change (an undo, or `drop` in a rebase) lets the rest through.
- **A draft's own lock** is its author's filter, not yet anybody else's. What it changes from
  the published lock is checked for its author each time they read the draft. A published lock
  is not: a reader is not asked about a dashboard's lock.

### What the rules do not follow

Each of these is the model author's to cover, by marking every field that shows the column:

- **A source's own `sql`.** The library reads the columns the query returns. A column the SQL
  computes from a guarded one (`lower(email) AS email_key`) is another column to it.
- **Two sources over one table, or a copy of the column in another.** Each source's columns
  are its own: `sensitive` on `booking.guestEmail` says nothing of `refund.guestEmail`, though
  both read `guest_email` of one table, nor of a `guest_email` column another table keeps a
  copy in. A `ref` through a declared join *is* followed.
- **The model's own structure.** A source's `where`, a measure's `where`, a segment and a row
  policy test a column the same way for everyone and never return its values, so they are not
  reads: "bookings with a company email" stays a count anyone may read. The columns a join
  matches rows by are structure too. A sensitive `person.id` does not make every field read
  through a join on it sensitive: a public field reached through the join (`task.owner.team`)
  shows that a match exists, and which rows share one, never the key.
- **Counts.** A count answers to everyone, in three forms: how many rows, how many rows have a
  value (what a sum or an average over a column counts, and the row count a drill shows beside
  it), and how many different values. None returns a value of the column. Over few rows a count
  can still say something of one (one booking, and whether its email is set), which is the
  price of a count staying open. A count you mark `sensitive` yourself answers to its own mark.
- **Filters the host adds.** A required filter (`compose.required`) is yours, bound for each
  viewer, and is part of what decided an answer: it is in the answer's receipt
  (`receipt.filter`) with its values, beside the query's own filters and the lock's. Put no
  value in a required filter that its viewer must not see.
- **The host's context.** One JSON value the host's provider sends (`context`), checked and resolved
  on its server, and given to `compose.required` and every other callback as `context`. It is the
  viewer's choices, never identity: it narrows, and locks, tenant scope and row policy apply
  whatever it says.
- **A dashboard's own words.** Its titles, the values written into a filter's own list or a
  widget's filter, and its lock travel with the document to whoever may view the dashboard; a
  lock's filter is also in each answer's receipt. A filter's own list is not *served* to a
  viewer refused its field, but the document holds it.
- **`hidden`** keeps a field out of lists: `/meta`, the fields a drill offers, the default
  Records columns. It is not access: named by its id, a hidden field answers. As it always
  has, a hidden field also keeps its own column out of what a drill lists row by row (a
  measure's values, an item's key and link); a hidden expression or measure over a column
  keeps nothing back.
- **Masking.** A tile that reads a refused field is refused whole; its other columns are not
  shown without it.

## Locks and required filters

A **lock** is a filter an editor puts on a dashboard or a public link. It is `{ on, through?,
filter }`: `on` is the source the filter is about, and `through` names the fact's join to it
when there are several. A lock restricts every reference to its source and, through the join,
the facts themselves. A lock that cannot reach a widget's fact refuses that widget
(`LOCK_NOT_APPLICABLE`). Viewers cannot remove a lock; changing one needs `manage`.

For example, to show a dashboard only for the Support team's tickets, where `ticket` joins
`team` through `team`:

```ts
{ on: "team", filter: { member: "team.name", op: "equals", values: ["Support"] } }
```

## Filters

Every filter is one tree: leaves joined by `all`, `any` and `not`.

```ts
{ member: "ticket.status", op: "equals", values: ["open"] }
{ all: [leaf, leaf] }
{ any: [leaf, leaf] }
{ not: leaf }
{ some: { join: "comments", where: leaf } }   // at least one child row matches
{ none: { join: "comments", where: leaf } }   // no child row matches
```

Operators: `equals`, `in`, `contains`, `startsWith`, `gt`, `gte`, `lt`, `lte`, `between`, and
the negatives `notEquals`, `notIn`, `notContains`, plus `set` and `notSet`. A positive operator
never matches null; a negative one always does, because it is exactly NOT of its positive.
`set` and `notSet` are the only null tests, and read no values: `{ member, op: "set" }` is
enough (`values` may be left out).

**Required** filters come from the host's composition policy and apply to every query the
same way. They are part of what decided an answer, so each is in the answer's receipt
(`receipt.filter`) with its values, as the lock's and the query's own are: write one with
values its viewer may see.

The filter that runs is always:

```
tenant AND policy AND every lock AND every required filter AND the query AND plugin additions
```

## Drafts, review and history

A dashboard is a document, and every change to it is a **command** (`widget.add`,
`widget.move`, `tab.add`, `control.add`, `lock.set` and the rest; [the full list](endpoints.md#draft-commands)).
Nobody edits the live dashboard:

- **A draft per person.** Edit opens the caller's own draft, which only they see. It keeps
  the document it started from and the commands applied to it, in order, so each answer can
  list what changed (`changes`) and **undo** steps back one edit at a time by replaying the
  rest. Commands carry their own ids, so a retried edit applies once.
- **Review, then publish.** A **preview** shows what publishing would do on the current
  version. If someone published since the draft started, the draft's commands replay on
  their version: most apply as they are, and each that no longer applies (its widget was
  removed) is named, to **drop** or to **put its widget back** (`rebase`). Publish sends the
  version and the draft revision the review showed, so nothing goes live that was not seen;
  another publish in between is `HEAD_MOVED`, and the person reviews again.
- **History never loses anything.** Every publish is a new version. An earlier version can be
  previewed in place (its tiles run on its own document), copied into a new dashboard, or
  **restored**, which publishes it again as the next version.
- **A dashboard answers to one id.** A built-in is `default:<key>`, and so is its tenant's
  stored copy once customized; anything else is a stored dashboard's own id. The host's `can`
  is always asked about the dashboard that is served.

### Agents

An agent is a viewer the host marks with `agent: { for: "<person's id>" }`. It does what a
person does through the same endpoints, with whatever `can` grants it: it drafts, reviews and
publishes, and history records it as the author with `kind: "agent"`. It keeps one draft per
dashboard for each person it acts for. `/meta/schemas` gives the JSON Schemas of every command,
query and endpoint body, for its tool definitions; a host hears what it did through `after`
hooks, which receive each answer as `ctx.result`.

### Links

A link carries a view: the tab open, the filters set and the drill open, as URL parameters
under `dd.` (`encodeView`, and `decodeView` from `derive-dashboards/core/schema` to read them
back). It never carries who is looking or what they may see: the person who opens it gets their
own access. A tab or filter the dashboard does not have, a pick its filter does not take, or a
drill into a widget it no longer has, is left out and named (`viewFor`, using `pickProblem`,
the rule the tiles apply).

## Drill-in

A drill opens what is behind one mark of an answer: the rows that make it up, broken down by
another field, over time, or as a list of items. It is more `where` on the tile's own query,
composed by the same rules, so a drill can only narrow what its tile reads.

**An answer is sealed once.** Every answer a viewer may drill (a tile's, a free query's, a
drill's own Breakdown) carries `drill: { execution, answer, closed?, previous?, reason? }`.
`execution` is what it ran under (its resolved range, calendar and version); `answer` is its
rows as drawn (their exact group values, nulls kept, a case-insensitive group by its fold; a time
point's exact window from the engine's calendar, cut to the tile's range; for Other, the exact
groups its limit kept), sealed once for the whole answer, not once per row. `closed` lists the
rows that do not open, each with a code and why; every other row opens. A comparison's rows have
their own (`previous`), so a click on one drills the period before.

A click sends the sealed answer and the row's place (`drillFrom` writes it). The server reads the
row's selection from it and answers with the path normalized: one sealed selection per step.
Until that answer comes back, `encodeView` leaves the drill out of a link. Everything is sealed
with AES-GCM under the server's [`secret`](#secret) and bound to the viewer's access, the
execution and the steps before it. A client never sends a value, a window or a filter, so a
tampered selection does not open.

**Large answers.** Only the first 1,000 rows of an answer open. Past that the answer says why
(`drill.reason`, code `ROW_CAP`), and the React tile shows it under the chart.

**A drill opened is pinned.** It reads the range, calendar and version the answer was drawn
under, so a "last 30 days" drill opened at 23:59 does not move at midnight. Rows are read live;
the summary returns the current value beside the clicked one, and a dashboard published since is
`DRILL_STALE`.

**The request.** `POST /dashboards/drill` and `/query/drill` take
`{ state, page?, summary?: false }`. `summary: false` says the client already has this path's
summary (Show more, another view of the same step), so the server does not read it again and
the answer has no `summary`.

**The population.** One core function (`population`) decides the rows behind a line: the
drill's filters, the line's own filter, its measure's `where` (a ratio's denominator's), and,
for a measure of a field, that the field is set. Breakdown, Over time and Records (`items` in the API) all read it,
and the drill law checks it against the oracle for every row of a generated answer.

**What each kind of line shows.**

| Line | Records | Semantics |
| --- | --- | --- |
| Count (with or without its own `where`) | Its rows | `rows` |
| Sum | Its rows, with the summed field; the field adds up to the value exactly | `rows` |
| Average, min, max, percentile | Its rows with a value, highest first | `non-null` |
| Distinct count | Its distinct values, each with its row count; never "not set" | `distinct` |
| Ratio of row counts | Its denominator's rows, each flagged when it is in the numerator, with "Only <numerator>" | `ratio` |
| Other ratio (of sums, of distinct counts, a numerator not inside its denominator) | None, with the reason (`RATIO_NOT_ROWS`) | `ratio` |
| Formula (a calc) | None: an Explanation lists each measure it reads, with its value | `expression` |
| Snapshot (`partitionBy`) | Refused by the model check until snapshots are computed (`PARTITION_UNSUPPORTED`) | |

A distinct count's values are paged most rows first, then by value: on unchanged data the pages
never overlap. Rows arriving between pages can move a value across a page edge, as any list
ranked by a live count would; Refresh starts from the first page again.

**The summary.** It keeps three numbers apart: the line's value (`value`, and `clicked`, the
value when the chart was drawn), the item count (`itemCount`, the population's rows, counted by
the drill itself for any measure, so a source needs no count measure), and the list. For a line
that counts only rows whose field is set it also gives `rows` and `operand`, so the panel says
"396 tasks with hours (57 without)". `share` is the value's share of the whole tile
(`of: "tile"`) for a first step, and of the step before (`of: "parent"`) deeper; a sum's share is
given only when no row can be negative. For a first step, `share.total` carries the chart's measured total in its original numeric type. `offered` lists the fields Breakdown may group by, the
one it opens on first. `range` is the window read, and `previous` marks a drill of the period
before. `foreign` and `omitted` describe a link opened by someone else (below).

`can` says whether each view can show: `{ ok: true }`, or `{ ok: false, code, reason }` with a
code from `DRILL_REASONS` (`NO_FIELD`, `RECORDS_DENIED`, `OTHER_TOO_LARGE` and the rest, listed in
[errors](errors.md)). The React panel shows `messages.drillReasons[code]`, so a host translates
them.

**Fields a drill adds itself.** A drill reads a widened copy of the model (`drillModel`, on the
engine entry). Per source it adds hidden `dd_` fields: a row count; for a sum, average or
percentile of a column that no field names, an exact text field of that column (shown as a
decimal, formatted like the measure, minor units shifted by their scale); whether a measure's
field is set; for a ratio, a flag of its numerator's `where`; for a sum, its least value; and
for a number field with a `buckets` hint, its buckets. A member's own name never starts with
`dd_` (`NAME_INVALID`), so a name tells whose a field is.

Each `dd_` field shows only what a member you declared already shows, and that member answers
for it: your `can` and `sensitive` are asked about the measure or the dimension it stands for,
never about a `dd_` name. A measure's column is shown row by row only when the column is not
sensitive and no hidden field is on it. A count of different values shows none of them, so its values are
listed only by a dimension the model declares on that column (not hidden, not sensitive), to a
viewer who may read that dimension; with no such dimension, nobody lists them
(`DISTINCT_HIDDEN`). A `dd_` field is never a default column or a field a viewer can pick.
[A custom data layer](custom-data-layer.md#drill-on-your-layer) lists them as a layer sees them.

**Who may see what.** A drill on a tile needs `view` on the dashboard, as the tile does; a drill
on a free query needs what the free query needs. Whoever may not read the tile itself (a
[sensitive](#sensitive-columns) field it reads, or, with
[`access.everyRead`](#the-readers-own-access), a field `can` refuses them) does not drill it.
Whatever a drill adds to what its tile showed needs what a free query grouped by it would
need, for both, with or without `everyRead`: a step on a field the tile does not group by, a
Breakdown or Over time field, and each Records column. That is `view` on the field, by its own
source's id (`team.name` for `task.team.name`); on that source when it is not the one the tile
reads from (`team`), since the tile's own source is read under `view` on the dashboard and
another is not; and on the name a field is shown as, with that name's source. One reading of
what a field reads decides what a drill offers, lists and then reads: a field the viewer may
not read is not offered, a Records column of it is left out, and a step on it in a link
somebody else drew is left out too. The Records view needs
`can(viewer, "view", { kind: "records", source })`; answer yes for anyone who may view the
source to keep them on. Rows are paged in key order, so Records also need the source's key to
be one the viewer may read; a count's different values need the field they are listed by; and
with `everyRead`, Records need the fields the rows are ordered by, each with what it reads on
another source (`RECORDS_DENIED` otherwise). `can.items` says which it is for the person
asking, so a small group whose rows they may not list opens on its Breakdown, not on a
refusal; with `everyRead` the tile's own answer says the same (`drill.withoutItems`). Every page
of a list passes what its first page passed: a ratio's rows are marked by its numerator's
condition on each page, so a reader refused what that condition reads after their first page is
refused the next. Hidden and sensitive fields (marked so, or reading a sensitive field's column)
are never offered or shown, for anyone, so a model that names one as a Records column, as what
Records are ordered by, or by itself in `drill.prefer` does not pass `validateModel`
(`RECORD_COLUMN_SENSITIVE`, `DRILL_PREFER_SENSITIVE`). A source with `drill: false` is refused
on the server (`DRILL_DENIED`), and so is a public link. Every request re-runs every check for
the person asking: a selection is never a grant.

**Links opened by someone else.** A sealed path is bound to an access fingerprint (the tenant,
the viewer's id, roles and attributes, and the agent, if any), to its execution and to the steps
before it. A link from another tenant never opens: its seals do not open there, so nothing of the
sender's tenant is read, and the refusal (`SELECTION_INVALID`) says the link was made in another
tenant, by a server with another secret, or changed. A link opened by another viewer in the same
tenant opens without what its issuer saw: no clicked value,
and counts of the rows this viewer can see (`summary.foreign`). It cuts back to the deepest step
this viewer may open and says "Part of this link was left out" (`summary.omitted`), never how
many rows. An Other step keeps the sender's cut: it is the rows outside the groups the sender's
tile kept, so an opener who sees part of a kept group learns that it ranked among the sender's
top. The kept names never reach them: not in a receipt (each carries a fixed list of fields,
and a query is named by a hash keyed with the server's `secret`), and not in a token's length
(sealed tokens are padded).

**Breakdown.** A Breakdown shows the top values and Other. It offers `drill.prefer` first, then
the fields with a known, small set of values: declared `values`, refs, booleans and numbers with
`buckets`. Free text, ids, numbers and times are offered only when preferred. Under Other, the
field Other was cut on is offered first. A field the line's own measure `where` fixes to one
value (`stage` for "won deals") is not offered: every row has the same value. When a field has
more values than it shows and is text, it takes a search (`view.search`, matched with
`contains`). A number field with `buckets: [10, 100]` breaks down by "< 10", "10 to 100" and
"100 or more". On a tile with a comparison, a Breakdown shows each value now, before and its
change, sorted by the size of its change, so the values that moved the number most come first.

**Formulas.** A formula's Explanation lists each measure it reads, each in its own scope (the
row, the total, the bucket or the period before). Each one opens its own drill (`openEntry`).

**Which view opens first.** A group of 20 rows or fewer opens on Records; otherwise Breakdown by
the first field offered; with none, Over time; with no time field, Records. A path is at most 8
steps; a click on a field the path already fixes replaces that step and drops the ones after it
(under Other, the same field narrows). Each step keeps the view it had (`state.views`), so a
breadcrumb or Back returns to it as it was.

**Records with no setup.** A source with no `records` lists up to 12 safe fields: its text fields,
then its time field, then numbers and booleans, newest first, less the fields the path fixes,
with the line's value field. A list row's title is `records.title` (read even when it is not
one of `records.columns`), else a field named like a name, else the first text field; its badge
is a field with declared `values` (with `tones`); its noun is the source's `noun`.

**Item keys and links.** The key is never a column. `item.key` carries it for links unless it is
hidden: by `records.key: "hide"`, because a key column is sensitive (however it was marked: a
field on it, an expression or a measure over it), or because a hidden field is on a key
column. A
hidden key leaves as an opaque id (an HMAC under the server's secret, bound to the tenant) and
never builds a link. `itemLinks` (`{ order: "/orders/{id}" }`) turns items into links, for the
React UI and for agents; given to the server, each item carries its `link`, so a browser client
needs no copy of the templates. `{id}` and `{key.<column>}` are in
[React](react.md#item-links). `itemLinks` is checked when the server starts: a source the model
lacks, a template that is neither a path starting with one `/` nor an `http(s)` URL with its host
written out (so `//host/{id}`, `javascript:`, `data:` and any space or control character are refused), a part other than `{id}` or `{key.<column>}`, or a `{key.<column>}` not in that source's key
stops it.

### `secret`

`deriveDashboards({ secret })` is the key the server seals with: drill executions, sealed
answers and selections, Records and records cursors, and hidden item ids. Set it to one long
random value, the same on every instance, and keep it out of the client.

Without it, each process makes its own key when it starts. A drill link, a Back entry or a
cursor sealed by one process then does not open on another: across instances, serverless
invocations, deploys and dev-server restarts. In production (`NODE_ENV=production`) the server
warns when it starts; elsewhere, once, the first time it issues a drill. It is required in
production. Changing it ends every drill link and cursor already
handed out; dashboards and filters in links are not sealed and keep working.

### Model hints

All optional, all data: nothing here changes which rows anyone reads or what a number is. A
drill and its Records use them, and Explore the description. `validateModel` checks each one resolves.

| Hint | On | What it does |
| --- | --- | --- |
| `noun: { one, other }` | Source | What one row is called: "14 deals", "Showing 50 of 212 deals". |
| `description` | Source | What the source holds, in a sentence: "Deals the sales team opened." Explore shows it under the source's name, where a person picks a number. `/meta` lists it to every viewer who may read the source, so write nothing a viewer should not read. |
| `records.columns` | Source | The fields Records show, in order. Without `records`, up to 12 safe fields. |
| `records.order` | Source | How Records sort: `[["closedAt", "desc"]]`. Then the key, ascending. |
| `records.title` | Source | The field that names an item in a list. Never hidden, sensitive, or one that reads a sensitive field's column (`HINT_INVALID`). |
| `records.key` | Source | `"expose"` (default): `item.key` carries the key, for links. `"hide"`: no key, no link. |
| `drill.prefer` | Source | Breakdown's fields, first to last: a dimension, `join.dimension`, or a join. Never a hidden or sensitive field by itself, nor one that reads a sensitive field's column (`DRILL_PREFER_SENSITIVE`); a join stands for the fields of it a drill may offer. |
| `drill: false` | Source | Never drill into this source (`DRILL_DENIED`). |
| `drill: false` | Dimension | Never offered in Breakdown or in the builder's Group by, never a default Records column. It still filters. |
| `drill: false` | Measure | Its rows cannot be read beside it (a figure summed from rollups): its tiles offer no Rows and no drill. |
| `total: false` | Dimension | Its values have no total that adds up: the builder asks no Total row when grouping by it. |
| `format: { unit, minor }` | Number dimension | Its unit (`"USD"`) and whether it is stored in minor units (cents). |
| `buckets: [10, 100]` | Number dimension | Breakdown offers it by these edges, ascending. |
| `values: [...]` | String dimension | Its known values: offered in Breakdown, shown as a badge in Records. |
| `tones: { value: tone }` | String dimension | A badge's tone (`positive`, `negative`, `warning`, `neutral`), always beside its text. Each value must be one of `values`. |

`records` takes only `order`, `columns`, `title` and `key`: anything else is `MODEL_SHAPE`
(`records.link` was removed; routes live in `itemLinks`).

```ts
deal: {
	table: "deals",
	in: "main",
	key: ["id"],
	time: "closedAt",
	noun: { one: "deal", other: "deals" },
	drill: { prefer: ["owner", "stage", "account"] },
	records: {
		title: "name",
		columns: ["stage", "owner", "amountCents", "closedAt"],
		order: [["closedAt", "desc"]],
		key: "expose",
	},
	joins: { account: { to: "account", on: [["account_id", "id"]], relationship: "many_to_one" } },
	measures: {
		count: { kind: "count", merge: "sum" },
		amount: { kind: "sum", of: "amount_cents", numeric: { scale: 2, stored: "minor_units" }, unit: "USD", merge: "sum" },
	},
	dimensions: {
		name: { kind: "string", column: "name", collation: "ci" },
		owner: { kind: "string", column: "owner_name", collation: "binary" },
		stage: {
			kind: "string",
			column: "stage",
			collation: "binary",
			values: ["Lead", "Proposal", "Closed Won", "Closed Lost"],
			tones: { "Closed Won": "positive", "Closed Lost": "negative" },
		},
		amountCents: { kind: "number", column: "amount_cents", format: { unit: "USD", minor: true }, buckets: [1_000_000, 10_000_000] },
		body: { kind: "string", column: "body", collation: "binary", drill: false },
		closedAt: { kind: "time", column: "closed_at", storage: "timestamptz" },
	},
},
```

### Indexes for drill-in

A drill reads the tile's own rows, so the indexes a tile uses serve it. A few reads are its own:

- **Tenant and range.** Every summary reads the tenant and the time range: `(tenant, time)`.
- **Steps.** Each step adds `field = value` on the field clicked. For the fields people click
  most, `(tenant, field, time)`. A case-insensitive field needs the expression index on its fold
  (see [How the engine runs a query](#how-the-engine-runs-a-query)).
- **Records, newest first.** `ORDER BY time DESC NULLS LAST, key ASC` with a keyset:
  `(tenant, time DESC NULLS LAST, id)`, or with the most-clicked field leading.
- **Ranked Records** (an average, min, max or percentile) sort by the value column, highest first:
  `(tenant, value DESC NULLS LAST, id)`. Without it, each page sorts the whole population.
- **Other** reads the rows in none of the kept groups (`NOT (...)`), which no index narrows: it
  reads what the tenant and range indexes leave.

## Plugins

A plugin is a plain object. It can add endpoints, hooks, a slice of the dashboard document
under `ext.<key>`, and error codes. It adds no filter and can **never** remove one: it does not
hold the lock, the required filters or the row policy. The spec `specs/Access.tla` checks this,
and the code is compared with it case by case.

```ts
import { createDashEndpoint, type DashPlugin } from "derive-dashboards/core";

export const myPlugin = {
	id: "my-plugin",
	version: "1.0.0",
	endpoints: {
		ping: createDashEndpoint("/my-plugin/ping", {
			method: "POST",
			access: { kind: "signed_in" },
			parse: (input) => input as { message: string },
			handler: ({ body }) => ({ echo: body.message }),
		}),
	},
} as const satisfies DashPlugin;
```

Every endpoint must declare `access` (`public`, `signed_in`, or a verb on a resource); an
endpoint without it does not compile. Two plugins with the same id do not compile either.

## Engines, connections and the store

- A **connection** (`QueryConnection`, from `nodePostgres(pool)`, `postgresConnection` or [`duckdbConnection`](duckdb.md)) is a physical database connection, given in `connections` by the name sources use in `in`: it opens read-only sessions,
  introspects tables, and runs SQL built by its **dialect**.
- A **custom source** (`customSource({ answer, records })`) is a connection that is your own
  data layer: the library asks it grouped reads with every access rule bound into their
  filters, and composes everything else. See [A custom data layer](custom-data-layer.md).
- A **dialect** (`Dialect`) is everything engine-specific about SQL: casts, case folding,
  the text-time grammar, naive timestamps, date parts and percentiles. The built-in query dialects are `postgres` and `duckdb`, exported by `derive-dashboards/core/engine`.
- The **dashboard store** (`DashboardStore`) keeps dashboards, versions and drafts. Every
  write is one transaction.

### How the engine runs a query

`runQuery(input, session)` from `derive-dashboards/core/engine` answers a query on a
database with exactly the oracle's answer:

- Every source is read through one relation that carries its tenant, its row policy as
  bound for the principal, its `where`, and every lock and required filter on it. No
  statement names a table any other way, so a join, a `some` or a `via` parent cannot skip them.
- A lock or required filter on another source than the fact is checked on each fact row: the
  row it reaches through its join exists, is visible, and passes the filter.
- Before each statement runs, `assertPlan` binds tenant and policy again with its own code and
  refuses the plan (`PLAN_ASSERTION`) if any term is missing or changed.
- Totals, Other and the top N are each computed by the database from rows. Ranking, calcs,
  exact division and zero fill run afterwards in the same code the oracle uses.
- Time buckets use the zone's offsets from the runtime's zone data, so Postgres and the oracle
  agree on every clock change.
- `case`-insensitive members need the fold function: `foldFunctionSql()` returns its DDL.
  `equals` and `in` on such a member also compare `derive_dashboards_fold(column)` with the
  folded literal, so an index on that expression answers them:
  `CREATE INDEX ON task (derive_dashboards_fold(team))`. Without one, each row folds only the
  code points that fold onto the literal's, and the whole fold runs only on rows that match.
  A limited dimension's kept values (its top N) keep most rows, which no index answers, so
  that test leaves the whole fold out.

A query on a source the viewer has no access to (no rule applies, the rule says `"none"`, or it
reads a viewer value the viewer does not have) returns no rows and `unreadable: true`, not
zeros, and runs no SQL. A rule that applies but reads a list the viewer holds empty (a person
with no websites yet, `attributes.sites: []`) is access to nothing yet: the query runs, reads
no rows, and answers as an empty customer would (zeros, empty tables), not as a refusal.

A Postgres `numeric` column can hold NaN, which is not an exact number. Every statement that
aggregates rows checks the decimal columns across groups before applying a limit. A comparison
with a limit on a dimension also checks both periods together, since a prior group may be
absent from the current ranking. A NaN anywhere in this population refuses the query with
`NUMERIC_STORAGE`. Rows the viewer cannot reach are never checked.

A filter on a time dimension compares its text form. For a `date`, `timestamptz` or naive
`timestamp` column, equality with a literal in the form Postgres writes that type (`2026-11-05`,
`2026-11-05 10:00:00+00`) is also asked of the column in its own type, so a plain index on the
column answers it.

By default, number dimensions compare as `double precision`. For an integer literal below 2^53
in magnitude, the filter also bounds the stored column against a `bigint` so an index can answer.
For example, `n = 7` adds `n > 6 AND n < 8`, and `n >= 7` adds `n > 6`. These bounds preserve
the double comparison on integer, numeric and float columns.

For a Postgres `numeric`, `bigint` or integer column, declare
`{ kind: "number", column: "price", storage: "decimal" }` to compare and group the stored
values exactly. A filter for `1` then includes `1.00` and excludes `1.000000000000000001`.
Pass digits as text when a number would lose precision, for example
`{ member: "orders.price", op: "equals", values: ["1.000000000000000001"] }`.
Unsafe integer literals sent as numbers, malformed numbers and reversed ranges return
`QUERY_INVALID`. A number already rounded by the caller cannot recover its digits.

Records keep the original digits as text when a number would lose them. A group key has
to round-trip as a number, including when a cut or a control ranks its values. If a key
cannot, the server returns `QUERY_INVALID`. Filter before grouping or read records instead.
Numeric row-policy literals, bucket edges and conditions directly on the same column also
use the stored values. Text viewer identifiers keep their text comparison. Decimal controls
run on the server. Keep the driver's exact decimal and bigint values as text or bigints.
Float expressions and measures retain their own arithmetic.

Each test an index answers that is not exact by itself (the tenant column in its own type, text
under the column's collation, a number's bounds) is followed by the exact test as a recheck,
`(nullif(test, FALSE) IS NOT NULL)`: true exactly where the test is, and estimated by the planner
to keep 99.5% of rows, so the estimate is the indexed test's alone and not its square. Written
plainly, both were counted: a tenant of 11,111 rows in 100,000 was estimated at 1,196, `n = 7`
at 1 row of 222; with the recheck, 10,965 and 223.

Records ordered by a `timestamptz` or `date` column are ordered by the column itself (an
instant's order); text, epoch and wall-clock storage order by the instant they are read as. A
page is `ORDER BY column DESC NULLS LAST, key ASC` (or `ASC NULLS LAST`), and Postgres serves
it from an index only when the index matches it exactly, nulls placement included, even for a
`NOT NULL` column: create `(created_at DESC NULLS LAST, id)` for newest first, and
`(created_at, id)` for oldest first. A page after another starts after its last row, by
keyset, not offset: the answer's `next` is an opaque cursor holding that row's place (its
order values and key), and the next page reads `created_at <= last AND (created_at < last OR
id > last_id)`, an index range that starts at that row, then, once the instants run out, the
rows whose `created_at` is null. A deep page reads what the first does (on PGlite, the page
after row 20,000 of 200,000 in 0.4 ms, where an offset took 7.6 ms).

A key that compares without case is folded once per distinct raw value, not once per row:
when every measure merges over groups (counts, sums, averages, min, max and ratios of them),
the statement groups by raw value first and folds and merges in an outer step, reading the
fact once; a distinct count or a percentile joins the folds of the distinct values instead. A
query that returns its total or reads it (a share), with no grain, reads the total beside the
groups, as windows over them, in the same statement; so does a query with a limit and Other
whose measures all add up (counts and exact sums), whose Other is that total less the kept
groups: a top 5 + Other bar is one statement.

A time series with dimensions reads its groups with its rows by bucket, in one statement, when
every measure merges over groups: each row also carries its group's measures over every bucket
(windows partitioned by the keys), and the groups are ranked by `dense_rank()` over those, so
with a limit only the rows of the kept groups (and one more) leave the database. A weekly top 3
+ Other is two statements, the series and Other's rows by bucket; a per-dimension top N + Other
is two, the ranking and the kept rows and Other's together. With a distinct count or a
percentile the groups are read in a statement of their own first. The row's instant, computed
once in a lateral subquery, is joined only to the levels that read the bucket when the range
compares the column itself (`timestamptz`, `date`).

A custom source has no windows, so Other of a limit without a grain, when every measure adds up,
is the total less the kept groups, the total asked at the same time as the groups: an exact sum
then also asks the count of its values, so Other of only null values is null, not zero.

With a limit, groups ordered by a count, sum, min or max (or a dimension) are ranked in the
database, so only the kept groups leave it. An avg, ratio, percentile or calc ranks from its
operands after every group is read. Past the row cap (`query.maxRows`, default 5,000) an
answer is `truncated` with a `ROW_CAP` warning: cut in rank order when the database ranked,
and empty when ranking needed every group, so a cut never shows the wrong top.

A formula reference can read another row than the group's own. `{ ref: "m1", of: "total" }`
is m1 over every row of the range, with or without a grain. `{ ref: "m1", of: "bucket" }` is
m1 over every row of the group's time bucket (the whole range without a grain), for a 100%
stacked chart. Neither depends on the limit, so a top 3 still shows each group's share of all
of them.
`{ ref: "m1", of: "previous" }` is the group's m1 in the comparison period (`time.compare`,
over the whole range, no grain). A group with no rows there reads null. Without a grouping,
use the previous period's own aggregate. A count of no records is zero. Its difference in
units is defined, but its percentage growth is undefined because the divisor is zero. These rows are
totalled by the database, so a share of a distinct count is of the true distinct total, and
every group is valued before the limit, so "top 10 by growth" is right. Only measures and calcs
of a row's own values have a total or previous value. Share and change are not special to
the engine: `shareOf` and `changeOf` write them as ordinary formulas (`ref / total × 100`,
`shareOf(ref, "bucket")` for a bucket's share, and `(ref − previous) / |previous| × 100`), and a change in points or a difference in units
is a formula too.

A calc can have a `label` (its column's name; "Calc 2" without one) and a `format`:
`percent` reads its value in percent points (42.5 is 42.5%), `duration` in seconds, and
`currency` in the one unit its measures share. `number` is the default.

A calc that is one reference and nothing else (`{ ref: "m1", of: "previous" }`, `of: "total"`,
`of: "bucket"`, or `{ ref: "m1" }` itself) is that entry's value in the row it reads. With no
`format` of its own it reads exactly as the entry does: in its unit, as a percent where the
entry is a ratio read as one (0.33 is 33%), as a duration where it is one. And it is a value,
not a change: an answer marks a column `signed`, to be written with its sign (+3.2%), only for
a calc that sets the period before against something, as `changeOf` and a difference do. A
`format` of its own is read as on any calc.

A dimension can have a limit of its own (`dimensions[i].limit`): a chart's segments. Its
values are ranked alone over the whole range by its `rankBy` (default: the first measure,
descending), apart from the rows' order, and the query keeps only those. With `other: true`
(on one dimension at most) the values it left out come back as one more row per group of the
other dimensions. Like the query's own limit, it changes which groups show, never their values: totals
and `total` refs are over every row, the values it left out included. Both are defined as plain queries (`query/segments.ts`), so every engine
and the oracle answer them the same way, exactly, for every kind of measure. A ranking reads
the period asked only, unless a formula reads the earlier one. On Postgres, the dimensions
ranked by a measure are ranked in one statement (grouping sets), and the kept rows and
Other's are read together, one statement per level in each period: a segmented bar that
compares periods runs three statements, the rankings and then one per period.

The comparison period of a grouped query keeps only the groups the period asked has. Where no
decimal column is checked for NaN (so a narrower read hides nothing), it reads only those
groups, after the period asked; otherwise it reads every group and the rest are dropped.

Each period is its own statement; a session that may run statements at once
(`ReadSession.concurrent`) runs the two together. That is a connection with no `transaction`
(statement consistency): `nodePostgres(pool)` reads each request in one transaction for one
snapshot, so its statements run one after another, and the snapshot is the trade. Reading both in one statement, grouped first
by a period mark, was measured and not taken: one statement where there were two, but grouping
by the period costs a hash per row, so on PGlite (200,000 rows, an index on the time column)
it was slower by a tenth to a fifth (a weekly total 36 ms against 33, an overview tile 40
against 35, a top 5 of a decimal sum 49 against 41), and only as fast without the index (49
against 50), while concurrent sessions already hide the second round trip.

An answer is one list of rows in one layout, `[bucket?, ...dimensions, ...values]`. A row
that stands for many values of a dimension says so in that cell with a mark, never a null
(a null is a real empty value): `{ mark: "other" }` for the values a limit left out, and
`{ mark: "all" }` for every value, which makes the row a total. Groups come first in the
query's order, then a dimension's Other, then the query's Other, then totals. A chart or table
reads one list and draws a mark as "Other" or "Total"; `compare` holds the comparison
period's rows in the same layout.

Each column says what it is (`role`: `time`, `dimension`, `measure` or `calc`), and a
dimension whose model declares its values carries them (`values`), in the model's order. With a
time grain the answer also names its buckets as instants (`time.buckets`: `label`, `from`,
`to`), by the request's calendar, and marks one the range covers only part of (`partial`:
`"start"`, `"end"` or `"both"`), so a chart draws time and the week still running without
working either out; `compare.time` is the same for the period before.

A query with a grain can also ask for its whole (`time.whole: true`): the answer of the same
query without its grain, over the same range, read in the same session as its rows. It comes
back as `whole.rows`, in the layout of the answer's columns without the time column (read it
with `wholeAnswer(answer)`): each group over the whole range, then a dimension's Other, then
Other, then totals, as `rows` orders them. This is how a number shows its headline beside its
weeks: a rate or a distinct count over the range cannot be worked out from its buckets, so the
database answers both, from one snapshot. With a comparison, `compare.whole.rows` is the whole
of the comparison period, beside the groups the whole has; the comparison still reads its rows
by bucket. For a measure that adds up, each group's buckets add up to its whole row, the
partial first and last buckets included, and a group's whole is the same whatever the grain,
week start or zone. The whole stays complete when the row cap cuts the rows by bucket (the
answer is then `truncated`), unless it has more groups than the cap itself. `time.whole`
without a grain is refused (`QUERY_INVALID`). Known gap: the whole is one more statement per
period, read after the rows, even where the engine already read each group over the range to
rank it or the whole itself for a calc that reads the total; reusing those reads is a later
change under the same laws.

Every answer carries a receipt: the sources read, the resolved range and calendar, the
filters that decided it, the consistency of its read, how long it took, and a hash of the
bound query.

### How a tile is composed

`composeTile` turns a dashboard widget into the query that runs, by written rules: the
dashboard's filter for the tile's source is ANDed in (one the source cannot read is refused,
`SCOPE_UNFIT`); each viewer pick is checked against the dashboard's controls
(`PICK_INVALID`) and applies to the tiles that can read its member, and is reported as
dropped on the others; the date range is the first of the widget keeping its own, the
viewer's pick, the dashboard's, and the query's; the lock travels apart from the query.

### Empty periods

A query with a time grain answers only the buckets that have rows: a day on which nothing
happened has no row at all. `fill: "zero"` answers every bucket of the range for every group
the query keeps. A bucket with no rows then holds 0 for a count or a sum, and no value for
anything else (an average, a ratio, a percentile, a calc that reads one of them). Without it
(`fill: "none"`, the default) a line runs straight across an empty week, and a calendar draws an
empty day as a day with no value, a dashed square, where a day of nothing closed should be a
pale one. Set it on a count or a sum over time:

```ts
{ kind: "aggregate", source: "task", measures: [{ id: "n", measure: "task.done" }],
	time: { dimension: "task.closedAt", grain: "day", range: { last: 90, unit: "day" } },
	fill: "zero" }
```

`fill` does nothing without a grain.

### Levels and goals

Some tiles read their values against a level or a goal: a number's `target`, a bar's `against`
and `around`, a line's `around`, a scatter's `across` and `up`, and an interval's `reference`.
Each names an entry of the tile's own query, as every display option names one. The entry is
most often a calc of a constant, or of the total:

```ts
calc: [
	{ id: "goal", formula: { lit: 500 }, label: "Goal" },
	{ id: "everyone", formula: { ref: "hours", of: "total" }, label: "Everyone" },
],
```

- **Its label names it** in the picture and the words: "72% of Goal 500", a line marked
  "Everyone".
- **It is one value in every row**, Other and the total included; a row with no value says
  nothing against it. A constant is, and so is any `of: "total"`. An entry whose value differs
  from row to row is no level: the tile draws without it and says why under the chart.
- **It is not drawn** as a bar, a line or a dot of its own. `around`, `target`, `across`, `up`
  and `reference` take it out of the answer before anything is drawn. `against` leaves it in,
  and the bars are what the query draws besides it: a query with calcs draws its calcs, so
  where the goal is a calc, make the bars a calc too (`{ id: "closed", formula: { ref: "n" } }`).
- **It is read in the unit of what it is read around.** A calc that says no unit of its own (a
  constant with no `format`) takes theirs: 40000 beside dollars is $40,000, and 0.5 beside a
  ratio measure, whose values are fractions of one, is 50%. A calc that says another reading is
  refused, and the tile says so: `format: "percent"` is in percent points, so beside a ratio
  measure it would mean 0.5%. Beside a percent calc (in points) write 50, with or without
  `format: "percent"`. A measure of time between two dates (an `elapsed` in the model) is
  counted in microseconds, so a constant beside it is too: 5 days is `{ lit: 432000000000 }`.
  `{ ref: "m1", of: "total" }` with no `format` is always read as `m1` is.
- **Which way is better** is the measure's own `better` (or the calc's, for a calc that is
  drawn), never the level's: it decides whether a bar past its goal, a side of a level or an
  interval clear of its line is drawn as better or worse.


## The oracle

The oracle (`derive-dashboards/core/oracle`) answers any query over plain rows in memory. It
is the reference: every engine must give exactly its answers on the conformance set. Use it
to check what a model returns without a database:

```ts
import { evaluate } from "derive-dashboards/core/oracle";
```

It never runs in production.

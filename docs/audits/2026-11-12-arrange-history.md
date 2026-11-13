# Audit: arranging tiles, new dashboards, history

Scope: commits 982a86a to this report: one schema with no migrations; move and resize tiles;
new dashboards and the list; version history and restore; and the fixes below. Five reviews:
engineering (this skill), an independent hostile code review, and the developer experience,
editing UX and M2 direction reviewers, who regraded from the code and screenshots and credited
nothing planned.

## Scores

| Review | Last audit | Now |
| --- | --- | --- |
| Engineering | 97 | **97 (A), pass** |
| Developer experience against better-auth | 76 | **76** (its three stale docs fixed since) |
| Editing UX | 69 | **83** |
| M2 direction and data model | 80 | **85** |

DX held: the new features gained 7, and removing migrations (a decision for now: one clean
schema before the first release) cost 3.

## Found and fixed

- **A new-dashboard request id was shared across people** (security): another person's same id
  reached their dashboard. It now belongs to its maker, in the lookup and the unique key. Tested.
- **Restore skipped the checks an edit gets** (security): it could bring back a looser lock or
  queries the editor cannot read. Restore now checks every query and needs `manage` for a
  different lock, and refuses if the dashboard moved on since that check. Tested.
- **Dragging a tile down did nothing** once layouts compact: a tile it lands on that starts
  above now moves up, so they swap; one arrow press steps to the next change.
- **Compaction** settles in one step, and a move or removal re-flows only the tabs it touched.
- **A retried empty publish** answered "draft closed"; the draft records the publish that
  closed it.
- **Discarding a built-in's unpublished copy** sent the user away; the built-in stays.
- **Versions showed who published to every viewer**; only editors see authors now.
- **Older tables** failed on the first write; `createTables` reads every column and refuses
  them by name, with a bold warning in the store docs.
- **UI**: the grip sits inside the tile; History beside Edit; the open dashboard stays marked
  after a built-in is customized; renaming refreshes the list; a fade under hovered buttons.

## Engineering card

| Category | Score | Gap |
| --- | --- | --- |
| Checked | 24/25 | Pointer dragging is checked in the browser (Aside), not by a component test; one unreproduced time-law failure from the last audit |
| Untangled | 20/20 | Layout has one owner in core (`placeItem`, `compact`, `freeSpot`); the drag preview and the server use it |
| Safe by construction | 19/20 | Two access gaps (request ids, restore) shipped in a3afdec before reviews caught them |
| Standard and lean | 15/15 | |
| Legible contract | 19/20 | The React client is hand-typed, not inferred from the server |
| **Total** | **97 (A), pass** | Blockers: none. Gates: check, typecheck, typed lint, knip, build, smoke, workers, package lints |

## Open, ranked

1. **A replayed publish goes live unseen**: show the merged dashboard first.
2. **Archive** dashboards, and **copy link** (URL state).
3. **Agents edit as agents**: read the kind from the principal.
4. **Layout**: tiles float up but not sideways; warn about a gap before Publish.
5. **The bar**: a change count with a review list; preview a version before Restore.
6. **Client typed from the server**; `owner` on the dashboard resource; `editable`, `onPublish`.
7. **Naming**: `sources` to `connections`; one key for measures.
8. **An upgrade path before the first release** (decided: none yet; one schema).
9. **Not on npm.**

## Developer experience round

Regraded by the same independent reviewer at fd3dab7: **76 → 89**.

- A client typed from the server: `createDashboardsClient<typeof dashboards>()` types
  `call(path, body)` from every endpoint, plugins included; checked by a type test.
- One meaning per word: the options' `connections` (was `sources`), `postgresConnection`,
  `QueryConnection`; query entries keyed `id` everywhere (the wire used `as`); the draft start
  path is `/dashboards/draft/start`.
- `can` gets a stored dashboard's `owner`; a built-in's copy has none (it is made by whoever
  first presses Edit). `<Dashboard editable={false} onPublish>`.
- An upgrade path within one schema: `createTables` adds missing tables, nullable columns and
  indexes, keeping rows; a missing required column is refused by name.

Still costing points: the named client methods are declared beside `call`, not derived from
it; plugin endpoints under `api` are definitions, not server-side calls; not on npm.

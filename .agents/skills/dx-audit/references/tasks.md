# Host tasks

Each task starts from the fresh app in `.audit/dx/fresh/` with only the tarballs installed.
Use the docs, not the source. Record minutes, source files opened, and the result (screenshot
or output path). The best comparables do each of these in under 10 minutes from their docs.

| # | Task | Done when | Comparable to hold it to |
| --- | --- | --- | --- |
| T1 | Install | `pnpm add` of the documented packages succeeds with no peer warnings and no `workspace:` versions | better-auth, Tremor |
| T2 | Draw from your own rows | An array of plain objects (as a driver returns them, numbers as strings included) becomes a chart or tile with the documented API | Observable Plot, Tremor |
| T3 | Render on the server | `react-dom/server` (and the plain SVG path, if one exists) returns markup that matches the client's first paint, with no `window` access and no empty box | nivo, visx |
| T4 | Plug into `<Dashboard>` | The new part draws inside a real `<Dashboard>` (renderers, tiles, drill) next to the existing ones | Metabase embedding, drizzle-cube |
| T5 | Theme it, dark too | Brand colours through the documented tokens; `data-theme="dark"` and `prefers-color-scheme` both switch it; nothing is invisible with only the documented CSS imported | shadcn/ui |
| T6 | Own the code | If a registry item exists, `npx shadcn add` (or `npx derive-dashboards add`) copies it in and it still builds | shadcn/ui, bazza/ui |
| T7 | Build your own UI on the parts | Write a custom tile or filter control from the documented hooks and headless pieces (not by forking a component), keeping keyboard, focus and labels intact | React Aria |
| T8 | Use it from an agent | `llms.txt` and the skill (`skills/derive-dashboards`) are enough for an agent to do T2 to T4 | Vercel AI SDK |

## Wrong input

Feed each to the public API and record: typed error naming the fix (credit), raw crash from
inside (deduct), silently wrong output (deduct more).

- A misspelt option value (a grain of `"daily"`, an unknown kind or renderer name).
- The wrong shape for the call (a table where rows are expected, a category axis on a time chart).
- A required field missing (no measure, no key, no id).
- Numbers as strings, `bigint`, `Date` objects and ISO strings where instants are expected.
- Arrays of mismatched length; unsorted and duplicate keys; an unknown focus or series key.
- Sizes of `0`, negative, `NaN`; an empty array; a single row.
- A model or config with a typo in a member id; a viewer with no tenant key.

## Checks that are not tasks

- **Package names** match the import table in `README.md` and the subpaths in
  `packages/derive-dashboards/package.json` (`exports` and `publishConfig.exports`).
- **Peer deps** are the smallest real range (`react` `^18.3 || ^19`), optional ones marked
  `peerDependenciesMeta.optional`.
- **Changesets**: one per public change, the right bump, written for a host.
- **`pnpm lint:package` and `pnpm lint:types-package`** pass (publint, are-the-types-wrong).

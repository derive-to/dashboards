# Cutback as a test of custom analytics

> **Implementation update.** The [React helper](../react.md#several-saved-answers-in-one-react-widget) and [local example](../../examples/cutback/README.md) implement the required-query case. This proposal describes the earlier baseline. Optional detail still uses a separate tile.

[Decision and developer paths](custom-analytics.md) · [Executable fixture](cutback-reads.md)

Cutback is a running game. Free Play gives each run a fresh course. Daily gives everyone
the same course and up to four downs per drive. The operator wants to see whether players
try both, run it back, then return for tomorrow's field. The page also investigates
precise game interactions that have little value as general-purpose chart types.

**Success** means keeping the product's interactions while moving reads to Derive's
semantic model. No game code, private data, special chart type or game-specific branch
belongs in this package. A team must be able to stop after any one panel.

## What we know

- The host currently publishes aggregate snapshots every five minutes. The custom page
  reads a dedicated JSON report. Event sequencing and historic first-play data stay
  upstream. Existing dashboard sources already use the same read-only DuckDB service.
- In a fixed-snapshot trial, the published package rendered seven stock tiles and one
  custom overlap renderer. Twelve sets of query rows matched across 0.41 and 0.46.
  That trial exercised preloaded answers. It did not establish editing, live refresh,
  mobile parity or safe regrouping of the available aggregates.
- At 390 px the generic table stacked two modes into separate cards. The original kept
  each pair of rates on the same line with its denominators. Both fit, but only the
  latter let a reader compare one row at a glance.
- The [small fixture](cutback-reads.md) tests a different question. Can a custom page
  already request the same widget's total and detail under one saved filter? Yes.
- In a separate Chromium smoke test, the fixture's standalone `DashboardTile` rendered
  “8 starts” through the standard dashboard and tile endpoints. The product page supplied
  the Daily pick. This check covered the published read path only.

The sections below are **proposed pilot work**. The fixed-snapshot trial is not a migration.

## First vertical slice

Keep the original page as the reference. Develop against synthetic fixtures and, inside
the host's private environment, the same aggregate capture as the reference. Freeze the
clock and Eastern reporting day for comparisons.

1. **Model one answer.** Expose the exact selected-period mode comparison through the
   model. Start with the seven-day report. Give each mode its own measures on one
   aggregate row, plus the intersection and a capture ID. This avoids offering an
   invalid sum across modes. Return both modes together. Publish only fields this viewer
   may see. An absent capture is unavailable. A measured empty mode can be zero.
2. **Keep the familiar UI.** Extract the original comparison as a pure component.
   Replace its data adapter with a typed, explicit `queryRun` call. Use the existing
   host loader. Resolve statuses before converting cells into view props.
3. **Prove reuse.** Give a saved widget the same semantic question. Mount the same
   body through a registered renderer and render that tile on a separate page with
   `DashboardTile`. Verify the saved and standalone reads agree under the same
   effective filters, viewer, time scope and capture. Also test a deliberately different
   scope. The component must never need to know how the answer arrived.
4. **Add interaction.** Expand hourly detail on demand. Try one main answer first,
   then a separate saved tile, then a host stream with named queries. Record who
   owns the picks, errors, version and refresh in each version. Do not add a second
   detail read merely to demonstrate the protocol.
5. **Test the editor.** Open a draft, change a measure, reorder columns, preview and
   cancel. Copy and publish a compatible variant. Try a missing renderer on another
   host. If the builder cannot preserve the experience, record the exact step that
   failed before proposing any new renderer props.

The host keeps the old route until all panels reconcile. During comparison, alternate
readers against a pinned fixture. Avoid permanent dual requests. After parity, remove
the custom page's dependency on that route and keep the upstream computation.

## A model that can survive editing

| Input to the model | Valid question | What would go wrong |
| --- | --- | --- |
| Exact audience for a single period | People trying Daily, Free Play, both and either | Adding mode audiences counts shared players twice. |
| Additive play starts by interval | Total plays by hour or day | A Daily snap is one action within a drive. Counting snaps inflates usage. |
| Exact people by interval | Distinct browsers in that interval | Adding hourly or daily players counts frequent players repeatedly. |
| Cohort outcomes | Returned divided by the eligible first-time population | Including immature cohorts understates retention. |
| Formation visits, losses and yardage bands | Losses divided by visits for a selected band | Combining the all-yards row with individual bands doubles visits. |
| Invitation outcomes by placement and campaign | New players and five-minute outcomes for one audience | A browser may see several invitations. The campaign is a subset of all traffic. |

**Model boundaries.** Today, seven days and 28 days include the current Eastern date.
Use explicit sources or fixed projections for the three exact periods in the pilot.
Never expose mixed day, hour and whole-period rows as one freely summable measure.
If the user picks an unsupported range, offer the supported periods or state that this
metric is unavailable. Do not silently substitute a nearby window. A label alone,
`merge: "none"` or hiding a field in a picker cannot prove the SQL aggregate is valid.

Where permitted underlying rows support it, test distinct counts with `time.whole`.
Cutback's serving layer contains only aggregates. Keep all browser identifiers upstream.
For exact interval series that cannot safely be regrouped, use a constrained read such
as a host [custom source](../custom-data-layer.md) that refuses unsupported groupings,
or keep the existing panel until the model can express its limits. Verify the refusal
for direct query, saved tile, Explore, preview and export. If answering locally could
bypass that limit, leave local answers off for the pilot.

**Clocks.** Pin the capture when checking parity. Preserve the snapshot's Eastern dates
even when other dashboards use UTC. Use epoch instants for hours, retaining both 1 AMs
in autumn. End a live series at the earlier of the requested end and the capture time.
A complete response can still contain an incomplete hour. Consult bucket metadata.
A 23-minute count drawn as a complete hour looks like an abrupt decline.

## Which code should we actually write?

| Reader task | Host responsibility | Derive path to try first |
| --- | --- | --- |
| Compare modes on a phone | Compact side-by-side body, exact overlap and explanatory copy | One custom renderer with a saved answer |
| Switch from plays to restarts | Selected metric, pinned point and inspection footer | Read several measures once. Reuse a standard chart or the original body. |
| Inspect a particular minute | Last-day window, paging and missing intervals | Upstream minute rows with an explicit time label and custom chart. Native time grouping starts at hour. |
| Diagnose the first ten minutes | Eligible newcomers and step counts in SQL | Stock funnel. Separate starts in minutes 5–10 from the cumulative steps. |
| See who comes back | Supply eligible and returned counts for each horizon | Stock table first. Use a custom body if rate, denominator and pending state cannot be read together. |
| Inspect invitations | Attribute the first public start across modes, track campaign and placement separately | One semantic definition per question, exact total alongside the per-placement breakdown |
| Explore formations and near misses | Yardage bands, matching the same players before and after changes, sample caveats | Table bars and charts first. Keep special interactions and explanations in React. |

One reusable component is a stronger proof than a large collection of screenshots. A
second team should be able to apply the same recipe to a signup funnel or a comparison
of two subscription plans without learning anything about football.

## Acceptance cases

Use **synthetic, independent** fixtures. Each expected value can be computed by hand.

| Case | Expected |
| --- | --- |
| A plays both modes, B plays Daily twice, C plays Free Play | Three people, two per mode, one shared. Three Daily drives even if there are twelve snaps. |
| A plays Monday and Tuesday, B plays Monday | Day counts 2 and 1. Whole-period unique count 2 or an explicit refusal if unavailable. |
| One of two eligible players returns and three more have incomplete follow-up | 50% (1 of 2). Show pending for the three. Zero returns among two eligible players reads 0%. |
| Daily finish, then Free Play at +4s, Daily at +9s | A switch. No immediate Daily replay. A same-mode next start at +30s counts, +31s does not. |
| First finish at 10:59:58, next same-mode start at 11:00:05 | The 10 AM replay numerator gets one. The 11 AM starts get one. A finish with only 12 seconds of observation is not eligible yet. |
| First Daily player tries Free Play only tomorrow | Same-mode return 0 of 1, either-mode return 1 of 1 after the following Eastern day closes and data is available. |
| A sees two placements and starts through one | One unique viewer overall. Credit only the qualifying first-play origin. A mode switch is distinct from the 17-0 daily-board referral. |
| One player has 9 of 10 close calls and another has 0 of 1 | An equally weighted player rate is 45%. A per-encounter rate is 9 of 11. Display the intended unit. |
| Last interval in progress, one missing and one measured zero | Three distinct presentations. Hover, focus and touch report the same values. |

### Integration checks

- A viewer changing period rapidly cannot see a late answer overwrite the current
  selection. A refresh across midnight updates the label and comparable results together.
  A lost permission clears old values. A refusal never reads as zero.
- A failed optional detail leaves the headline usable. Two answers of the same widget
  may arrive in either order. Test missing query, truncated stream, partial result,
  version conflict and a draft with a different filter from the published dashboard.
- Confirm no detail request before expansion and no network calls when switching an
  already loaded measure or hovering. Compare first useful paint, total transferred bytes
  and query count to the current one-fetch page. Record regressions before broad rollout.
- At 320, 390 and 1280 px, compare two modes without memorizing a prior row. Each rate
  retains its denominator. The same actions must work with keyboard, touch and mouse.
- Have another engineer add an invitation comparison with the recipe alone. Record
  time to first correct result, imports from private paths, custom request code and
  places where they needed to guess. Any private import or copied authorization,
  date-composition or tile-retry rule is a candidate for a smaller public abstraction.

# Threat model

Derive Dashboards runs queries over a host's own data on behalf of people who should see only
part of it. This file lists what it defends against, how, and what it leaves to the host.

## Assets

- **Rows.** A person must see only rows in their tenant that their row policy allows, inside
  every lock of the dashboard or link they came through.
- **Dashboards.** Only people with the right verb may read, edit or manage one.
- **Public links.** A token grants exactly one stored dashboard at one stored version.

## Who might attack

- A signed-in person reaching rows outside their tenant, policy or a lock.
- An editor removing a lock without the right to manage the dashboard.
- Anyone holding a public link, trying to widen it.
- A plugin, by mistake or on purpose.

## Defences

| Threat | Defence | Checked by |
| --- | --- | --- |
| A row from another tenant | Every source must declare its tenant binding; the tenant filter is ANDed onto every reference | Lean: `visible_in_tenant`; conformance: another workspace |
| A row the policy forbids | No matching rule means no rows; "all" only from a rule that applies and says so | Lean: `no_match_no_rows`, `all_needs_a_rule` |
| A query or plugin widening the result | The filter that runs is tenant AND policy AND locks AND required AND query AND plugin additions | Lean: `any_query_stays_inside`, `plugins_only_narrow` |
| A lock escaped through a join | A lock on another source restricts facts through one named join; a hidden or missing target fails | Conformance: a lock on a joined source |
| An editor removing a lock | Only lock commands change the lock; a lock change needs `manage` | Lean: `lock_kept` |
| A viewer value on a public link | A rule that needs a viewer value never matches a principal without one | Lean: `viewer_filter_no_rows_on_link` |
| A wrong number | Exact numbers never pass through floats; every engine must equal the oracle | Lean: `aggregate_bound`; laws; conformance |

## Left to the host

- Authenticating people and building the viewer from its own session.
- Deciding the verbs (`access.can`), unless it uses the sharing plugin.
- Database credentials, network isolation and the database's own row security.
- Rate limits in front of the public endpoints.
- On a custom source (`customSource`), applying each request's filters exactly: the library
  binds tenant, policy, locks and required filters into them and checks its plan before each
  call, but the host's code reads the rows. `derive-dashboards check --conformance` proves it
  against the oracle, tenant isolation and row policy included.

## Not yet covered

The runtime, the store and public links are not built yet. Their defences are designed in
the engineering plan and will be added here, with their checks, as they land.

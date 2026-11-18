# The PR

Short enough to review, complete enough that the reviewer can check every claim without asking.

```md
## Dashboards for <customers>

<One line: what customers can now see, and where (the page and its nav entry).>

**Not done or not proven** (first, if anything): <each item and why>.
**Chosen without an answer**: <each choice, the options, and why this one>.

### Questions the dashboards answer
- <question> → <dashboard / tiles>

### Who sees what
| Rule | The app's code | The model |
| --- | --- | --- |
| <rule> | `file:line` | `<source>: tenant / policy` |

Left out: <tables and fields, and why>.

### Built the app's way
| Written | Copied from |
| --- | --- |
| <file> | `file:line` |

### Proof
- Comparison (<people>, <customers>): <N> tiles, <N> equal, 0 different (copied from the last
  line of the output, not from memory). Output: `<path>`.
  Tiles checked with a hand-written query: <which, and why the app has no function for them>.
- Empty viewer: every tile empty.
- Screenshots: <customer A person>, <customer B person> (`<paths>`).
- Crossing customers: <each attempt → result>. Stored dashboards: <attempt → result>.

### To ship
Run the migration, set `DASHBOARDS_SECRET`, <anything else>.
```

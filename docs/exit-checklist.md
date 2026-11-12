# M0 exit checklist

Ten questions a developer new to the project must be able to answer from the docs alone
(README, docs/, SECURITY.md, THREAT-MODEL.md, AGENTS.md). M0 is done when a fresh agent with
only these files answers at least 9 correctly.

1. How do you add a measure that sums the `amount_cents` column exactly, shown in dollars?
2. How do you make a source readable only by users with the role `admin`?
3. A `comment` table has no tenant column; each comment belongs to an `artifact`. How do you
   tie comments to the tenant and to the artifact's row policy?
4. What happens to a source that has no row policy?
5. How do you restrict a shared dashboard to one team's tickets, and can a viewer undo it?
6. What can a plugin add to a query, and what can it never do?
7. How do you declare an endpoint in a plugin, and what must every endpoint state?
8. Which interface does a new database engine implement, and what must it do when it cannot
   compute something exactly?
9. How do exact numbers reach the client, and why that way?
10. How can you check what a model returns without a database?

## Result

11 November 2026: a fresh agent (Claude Haiku) reading only these files answered **10 of 10**
correctly. It flagged two gaps, both fixed in [concepts](concepts.md): how `via` names a
declared join, and the filter syntax a lock uses.

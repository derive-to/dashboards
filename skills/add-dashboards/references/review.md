# How the PR is reviewed

A reviewer reads the app's own code to check every claim; nothing is taken from the notes on
trust. Each line below is a check with the evidence it needs. Grade yourself on it before you
write the PR, and fix what fails.

## No leaks (25)

- [ ] The tenant and every policy match how the app itself scopes the same data: each cites the
      app's query or check (`file:line`), and the reviewer can find it there.
- [ ] The viewer checks the person belongs to the customer the request names (the app's own
      membership check, or the sign-in service's), and has no tenant otherwise.
- [ ] Roles come from the column the app's own checks read.
- [ ] The app's always-on filters (soft deletes, archived rows) are in the model.
- [ ] Secrets and personal data are left out or hidden.
- [ ] Attempts to read another customer, by URL, header and free query, are shown refused or
      empty; a signed-out request is refused.
- [ ] Stored dashboards: one customer's saved dashboard is shown absent from another's list and
      refused when opened or edited by id.
- [ ] Shared and public links are shown to reveal nothing across customers, or sharing is off.

## Useful (20)

- [ ] Each dashboard answers questions a customer of this product has, written in the notes
      before the model.
- [ ] Tiles read in the app's words: labels, values (codes mapped to the app's labels), and
      every language the app ships.
- [ ] No tile about internal tables, ids, settings or placeholder data; no sums across units.
- [ ] Rates are rates and counts are counts, and each title says which it shows; each tile's window suits its question and is on the
      time its title names ("edited in the last 30 days" windows on the edit time, not creation).

## Fits the app (20)

- [ ] The neighbour map is in the notes, and each file written traces to a row of it.
- [ ] The viewer calls the app's own session and membership helpers; no re-implemented session.
- [ ] The route sits beside the app's other API routes and is covered by its middleware.
- [ ] The page is behind sign-in, in the navigation, full width, with dashboards switched by the
      app's own tabs; no second sidebar, no dropdown at the top.
- [ ] The dashboards match the app's light and dark modes and its colours (`--dd-*` variables;
      `class="dark"` or `data-theme` on `<html>`), checked on screen in both; the theme import
      suits the app's reset (layered, or `theme-unlayered.css` under Tailwind 3 or a bare
      `button {}` rule), and the filter bar's chips show their borders.
- [ ] Only `derive-dashboards` (and `recharts` if missing; `react` and `react-dom` for
      `derive-dashboards/vue` or an island in a non-React app, once asked; `pg` when the app's Prisma or other client cannot serve the
      query connection, with why) were added; no versions or package settings changed; commit hooks not skipped (a check the environment forbids is named in the PR); the lockfile changes only for what was added; the app's lint and types pass on touched files.
- [ ] The migration is added the way the app adds migrations.

## Proven (20)

- [ ] For two customers (and an ordinary member where roles differ), every tile's answer equals
      the app's own data function for the same question, window and filters, every row, no
      value defaulted. Tiles checked with a hand-written query instead say why.
- [ ] A person with no data sees every tile empty.
- [ ] Screenshots of every dashboard as a person of each customer, in light and dark, and of the
      person with nothing; nothing covering the page; their numbers equal the comparison's.
- [ ] The comparison output and screenshots are in the PR.

## Judgment (15)

- [ ] Questions the code could not answer were asked once, early, with options and a
      recommendation; none about things the code answers.
- [ ] Choices made without an answer are listed at the top of the PR.
- [ ] The PR says what was left out and why, and anything not done or not proven, plainly.

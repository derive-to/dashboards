# Proving no customer sees another's data

The proof is yours to build for this app, not a command to run. It has four parts; the PR
carries the evidence of each. `examples/acme-proof.md` walks through all of them on the
library's sample app.

## 1. Two real people in two customers

From the development database, pick two customers that both have rows in every table on the
shortlist, and one member of each (an ordinary member, not only an admin, if the app has
roles). If there is only one customer, make a second the app's own way first.

## 2. The dashboards agree with the app

Write a throwaway script (keep it out of the commit; paste its output in the PR):

- Build each person's viewer with the same function the server uses, from a real session if
  the app can make one in a script, or from the values your viewer would produce.
- Ask the dashboards each tile's question as that viewer, through the server API:
  `dashboards.api.tile({ viewer, body: { dashboardId, widgetId } })` or
  `dashboards.api.queryRun({ viewer, body: { query } })`. Every server call takes the viewer
  outright (`viewer`), or the incoming `request` (or its `headers`) to read it the way the route
  does; with `viewer` no session is needed in the script.
- Ask the app the same question: call its own data functions (the ones its list pages use,
  such as `getActivityLogs()`) as that person wherever they exist. If they read the request
  (Next's `cookies()`, a request-scoped session), call them where they run: with the app's dev
  server up, request the app's own API route or page data as that person with their session
  cookie, and read the numbers from that answer. Write your own query only where the app has
  no such path, copying its scoping exactly; say which tiles were checked which way. When the
  app's function answers a wider question than the tile (it also counts bookings where the
  person is a guest, say), narrow its answer to the tile's scope in the script, and write down
  how.
- Compare the same shape: a "top 10" tile against the app's top 10 by the same order, a
  windowed tile over the same window. A relative range's previous period ("last 30 days so
  far") is the same span one period back, ending at the same time of day: compare that.
- Ask both sides the same question: the tile's own date range (as of the run), its filters and
  its grouping, so the numbers in the screenshots are the ones checked. All-time totals prove
  nothing about a "last 30 days" tile.
- Print both side by side for every tile and every person: every row of the answer, not the
  top few, and no value rounded or defaulted (a missing value is not 0). They must match.
  Where a row policy narrows, the dashboard may show less than the customer's total, never more.
- Include a person who may see nothing (no websites, no team yet): every tile must be empty.

A difference is a finding: either the model does not follow the access map, or the access map
missed a rule. Fix the model, or ask the human; never adjust the check to pass.

## 3. See it

This step is required: a page that was never rendered is not done. Start the app, sign in as each person in a browser, open the dashboards page and take a
screenshot of every dashboard (each tab) for both, in the app's light and dark modes, plus the
person with nothing. Close any browser prompt (save password, cookies) and any dev toolbar
first, so the screenshot shows the whole page. Each must show only their own numbers, and the
numbers must match the script's. If you cannot start the app, stop and say so in the PR as
the first open item; do not call the proof complete.

## 4. Try to break it

As person A, ask for customer B: change the URL or the `x-tenant` header to B's id, or call
`/api/dashboards/query/run` with a query over B's data. Each must be refused or empty. Also
check a signed-out request is refused.

Then stored dashboards: as B, save a customized dashboard; as A, list dashboards, open B's by
its id, and try to edit it. A must not see it in the list, nor open or change it (unless the
access map says A may). As B's admin, also publish a change to a built-in dashboard, and show
A still sees the original. With no tenant (rows owned by a person or a team), a built-in has one
shared copy: show instead that only the people `access.can` lets publish can change it, and that
a person's saved dashboard stays out of everyone else's list. Afterwards remove what you saved, so the screenshots show the
built-ins.

Then links: if the page offers Share (a link to a view, or a public link), open what it copies as
a person of the other customer and signed out, and show it reveals nothing they could not
already see. If you leave sharing on and cannot prove it, turn it off through `access.can`
instead and say so.

Save every attempt and its answer to `dashboards-proof/crossing.txt`, one line each: by URL,
by header, by free query, signed out, stored dashboard (list, open, edit), built-in publish,
shared link.

## In the PR

- The comparison table from step 2.
- The two screenshots from step 3, labelled with who is signed in.
- One line per attempt in step 4 and what came back.

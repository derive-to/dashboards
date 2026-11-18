# Proving no customer sees another's data

The proof is yours to build for this app, not a command to run. It has four parts; the PR
carries the evidence of each.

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
  such as `getActivityLogs()`) as that person wherever they exist. Write your own query only
  where the app has none, and then copy its scoping exactly; say which tiles were checked
  which way.
- Print both side by side for every tile and every person. They must match. Where a row policy
  narrows, the dashboard may show less than the customer's total, never more.

A difference is a finding: either the model does not follow the access map, or the access map
missed a rule. Fix the model, or ask the human; never adjust the check to pass.

## 3. See it

This step is required: a page that was never rendered is not done. Start the app, sign in as each person in a browser, open the dashboards page and take a
screenshot of the same dashboard for both. Each must show only their own numbers, and the
numbers must match the script's. If you cannot start the app, stop and say so in the PR as
the first open item; do not call the proof complete.

## 4. Try to break it

As person A, ask for customer B: change the URL or the `x-tenant` header to B's id, or call
`/api/dashboards/query/run` with a query over B's data. Each must be refused or empty. Also
check a signed-out request is refused.

## In the PR

- The comparison table from step 2.
- The two screenshots from step 3, labelled with who is signed in.
- One line per attempt in step 4 and what came back.

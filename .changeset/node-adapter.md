---
"derive-dashboards": minor
---

Mount the server on Express or plain `node:http` with `nodeHandler` from `derive-dashboards/node`: `app.use("/api/dashboards", nodeHandler(dashboards))`, or `createServer(nodeHandler(dashboards))`. It builds the fetch `Request` from the Node request (the full URL, every header, and the body whether it is still a stream or `express.json()` has already parsed it onto `req.body`), writes the `Response` back with every header kept (each `set-cookie` its own), and streams the body as it is made, so the tiles endpoint arrives a tile at a time and a slow client is never buffered for. When the viewer leaves, the request's signal aborts and the queries stop. An error before anything is sent goes to Express's `next`, or answers 500 and reaches `onError` without one; a failure partway cuts the connection rather than send an answer that looks whole. `x-forwarded-proto` and `x-forwarded-host` are read only with `{ trustProxy: true }`, for a proxy you run.

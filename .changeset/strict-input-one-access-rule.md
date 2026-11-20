---
"derive-dashboards": minor
---

Every input is checked strictly at every depth, and access has one rule.

A document, a draft command, a request body, an agent's question, a view read from a URL and a drill are refused when any object in them has a key its shape does not have, with the key named and the key it most likely meant: `scope: Unknown key "locks". Did you mean "lock"?`. Before, only a body's top level was strict, so a `lock` written one level too high in a code dashboard was dropped and the dashboard served every row, and a misspelt key inside a widget, a query or a lock entry was stored. A code dashboard with such a key now stops the server at start. A stored document with one, which only a client sending stray keys could have written, is refused when read, naming the key. A widget's `display` options and a plugin's `ext` data keep keys of their own, as before; a custom widget's own settings belong in `display`. Every object is built by one helper, and a law walks every schema of input to hold it.

Only `true` from `access.can` grants, on every endpoint: `"yes"` or `1` was granted by a dashboard's tiles and refused by a free query. Every question the library asks of `access` goes through one function, and a law holds that each endpoint grants exactly on `true`. A server made without an `access.can` function, or with an `access.sensitive` that is not one, does not start: `deriveDashboards` throws `AccessOptionError`, naming the option, where every request used to fail with a 500.

`dashboards_query` takes a question whose measures, dimensions and calcs have no ids, as docs/mcp.md shows, or any ids, and renumbers them by position with every reference following. The documented calls were refused with `BODY_INVALID`.

An item link template is a path that starts with one `/`, or an `http(s)` URL whose host is written in the template. `//host/{id}`, `/\host`, `https://{id}` and other schemes (`mailto:`, `ftp:`) now stop the server at start.

A filter id in a link that JavaScript objects reserve (`__proto__`, `constructor`, `prototype`) is left out of the view and named in `dropped`; `dd.f.__proto__` used to become the prototype of the picks. Every map of input refuses those names as keys.

A drill link opened in another tenant is refused with a message that says it was made in another tenant, by a server with another secret, or changed, rather than "out of date". It shows nothing of the sender's tenant, as before.

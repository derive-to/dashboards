# Widgets of your own

Four small apps, each with a widget the library does not draw. All four use only what the package exports; [the docs](../../docs/react.md#a-widget-of-your-own) explain each part.

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm --filter example-widgets start
```

| App | Its widget | Shows |
| --- | --- | --- |
| [Ward map](http://127.0.0.1:47330/ward) ([code](ward)) | Free beds by ward | One query, a click that opens the beds, an option edited in the tile |
| [Sales goal](http://127.0.0.1:47330/goal) ([code](goal)) | A season against the last | Two queries, one of them optional, a page to edit it in, a start that reads the host's context |
| [Newsroom](http://127.0.0.1:47330/news) ([code](news)) | Words, and a desk's stories | Text written in place, an older shape read, rows from the newsroom's own server with its order, pages and file |
| [Billing](http://127.0.0.1:47330/billing) ([code](billing)) | The library's table, drawn as billing does | A formula column, the column menu with a step of its own, a currency kept in the document's `ext` |

Data is synthetic and in memory. The server listens on loopback only. [The tests](widgets.test.tsx) open each app's page against its own server.

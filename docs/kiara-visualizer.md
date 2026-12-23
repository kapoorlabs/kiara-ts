# Kiara Data Visualizer

A browser app that turns the index Kiara builds into an **interactive trie
explorer**. Every prepared store is a prefix tree over each row's field values
in schema order; the visualizer draws that structure so you can see how your
data is organized and watch filters reshape it in real time.

## Open your store

Install `@kapoorlabs/kiara-visualizer` alongside `@kapoorlabs/kiara-ts` in the
project that creates your store, then export its prepared state:

```js
import { writeFile } from "node:fs/promises";
import { exportSnapshot } from "@kapoorlabs/kiara-visualizer/adapter";

await writeFile("products.kiara.json", JSON.stringify(exportSnapshot(store, "Products")));
```

In a browser app, serialize `exportSnapshot(store, "Products")` to JSON and
download it as a file instead. See the
[browser export example](../README.md#visualize-a-store).

```bash
npx @kapoorlabs/kiara-visualizer products.kiara.json
```

Use `--no-open` to print the URL rather than opening a browser. Without a file,
the visualizer starts with samples and supports importing a snapshot. A separate
process cannot access your in-memory store: export again after data changes.
Node.js 22 or newer is required.

The server listens only on `127.0.0.1`. The snapshot is served from memory via
the token in the printed URL; don't share that URL. Snapshot files are
unencrypted and may contain sensitive data; stop the server with Ctrl+C and
manage those files accordingly.

## Run from the repository

```bash
npm install
npm run visualizer:dev        # dev server with hot reload
```

Or serve the production build:

```bash
npm run visualizer:build
npm run visualizer:preview    # http://localhost:4173
```

The app ships with three sample datasets ("Sci-Fi Library", "Mission Log",
"World Facts") so it works without any setup.

## The interface

| Region | What it does |
|---|---|
| Top row | App title, the loaded store's name and row count, the dataset picker, and **Import/Export snapshot** buttons |
| Canvas | Full-screen trie visualization with zoom (mouse wheel or the `+` / `−` / fit buttons), pan (drag), and scroll |
| Right pane | Collapsible filter panel driven by the store's schema |
| Canvas sections | Labeled horizontal guides show the schema field at each trie depth |
| Bottom-right chips | Total rows, matching rows, and visible node count |

### Exploring the trie

- Each **depth level** is one schema field, in schema order, identified by a
  labeled horizontal guide. The root is at the top and branches grow downward. The
  initial view prioritizes readable labels; pan to explore wider branches or
  use **Fit trie to view** to see the entire tree.
- A node's **count** is the number of rows in its subtree. With active filters
  it reads `matching/total`.
- **Hover** a node for a tooltip (field, value, row counts).
- **Click** a node to highlight its root path; **double-click** to collapse or
  expand its subtree.

### Filtering

The filter pane is generated from the store's schema: pick an **attribute**
(grouped by field kind), then an **operator** — only the operators Kiara
accepts for that field type are offered — then a **value**. Text fields accept
comma-separated multi-values (`CONTAINS_EITHER`); number fields accept
comparison operators and `BETWEEN` ranges; enum fields offer a dropdown of
their values.

Every keystroke re-runs the search against the prepared store and updates the
canvas immediately. Text matching follows the store's configured case
sensitivity; the input preserves the capitalization you enter. The **Show full trie** toggle switches between:

- **Pruned** (default): only branches containing at least one matching row.
- **Highlight**: the whole trie stays visible; non-matching branches dim.

Rows that match the filters are exactly what `store.search(conditions)` would
return — the pane builds real Kiara conditions and executes them with the
library's search engine.

### Snapshots

**Export snapshot** downloads the loaded store (schema + rows) as a JSON file;
**Import snapshot** restores one. New snapshots use version 2 and preserve the
normalization profile; version 1 snapshots remain readable:

```json
{
  "format": "kiara-visualizer-snapshot",
  "version": 2,
  "name": "My Store",
  "normalizationProfile": "java",
  "fields": [{ "name": "genre", "kind": "enum", "enumValues": ["A", "B"] }],
  "rows": [{ "genre": "A" }]
}
```

Only schema-field properties are included. Strings, finite numbers, booleans,
null, undefined, and bigint are supported; undefined and bigint use tagged
representations. Object and array values and schema `valueAccessor` or
`resultFactory` functions are rejected. Export rejects indexed values changed
since preparation, rather than representing a different trie.

## How the trie maps to Kiara

Kiara's `buildPreparedStore` inserts every row into a trie keyed by the row's
field values in schema field order. The virtual root (depth 0) holds all rows;
depth 1 holds the distinct values of the first schema field; and so on. Every
node records the ids of all rows in its subtree, so filtering is a per-node
intersection test — a node survives pruning when at least one of its subtree
rows matches, which is why ancestors of matching leaves are kept automatically.

## Development

```bash
npm run visualizer:typecheck   # strict TypeScript check for the app
npm run visualizer:package     # build Kiara, the visualizer and its adapter
npm run test:visualizer        # unit tests (filter model, trie layout, snapshots)
npm run test:playwright        # browser smoke tests (chromium, firefox, webkit)
```

Source lives in `apps/kiara-visualizer/src`; it imports the library directly
from `src/` via the `@kiara/*` path alias, so visualizer changes and library
changes are always in sync.
# Kiara Data Visualizer

Explore a Kiara TS store as an interactive, top-down trie with pan, zoom,
schema-driven filters, and live results. Requires Node.js 22 or newer and
`@kapoorlabs/kiara-ts` 1.2.2 or a compatible 1.x release.

## Export your store

Install the visualizer alongside Kiara in the project that builds your store:

```bash
npm install @kapoorlabs/kiara-visualizer
```

After preparing your `store`, write a snapshot:

```js
import { writeFile } from "node:fs/promises";
import { exportSnapshot } from "@kapoorlabs/kiara-visualizer/adapter";

await writeFile(
  "products.kiara.json",
  JSON.stringify(exportSnapshot(store, "Products")),
);
```

In a browser app, use the same `exportSnapshot(store, "Products")` call and
download the JSON:

```js
import { exportSnapshot } from "@kapoorlabs/kiara-visualizer/adapter";

const snapshot = JSON.stringify(exportSnapshot(store, "Products"));
const url = URL.createObjectURL(new Blob([snapshot], { type: "application/json" }));
const link = document.createElement("a");
link.href = url;
link.download = "products.kiara.json";
link.click();
URL.revokeObjectURL(url);
```

Then open it from a terminal:

```bash
npx @kapoorlabs/kiara-visualizer products.kiara.json
```

Run without a file to explore the included samples or import a snapshot from
the app. Use `--no-open` to print the local URL instead of opening a browser;
stop the server with Ctrl+C. An `npx` process cannot access an in-memory store
in another process, so export a new snapshot when your data changes.

## Snapshot scope and privacy

Snapshots contain schema fields, their values, and the normalization profile;
other properties on source records are not included. Primitive strings, finite
numbers, booleans, null, undefined, and bigint are supported. Object and array
values and schemas with custom `valueAccessor` or `resultFactory` functions are
rejected instead of being silently changed. Export also rejects stores whose
indexed values changed after preparation. Version 1 snapshots can be imported;
new exports use version 2.

Snapshots are ordinary, unencrypted files and can contain sensitive data. The
CLI binds to `127.0.0.1`, keeps the snapshot in memory, and uses a token in the
printed URL to load it; do not share that URL or the file with untrusted users.
The browser runs the visualizer locally. Stopping the server does not delete the
snapshot file.

For development and interface details, see the
[visualizer guide](https://github.com/kapoorlabs/kiara-ts/blob/main/docs/kiara-visualizer.md).

## Publishing

From the repository root, `npm publish ./apps/kiara-visualizer` builds the
library, app, and adapter via `prepack` before publishing. Publishing requires
an npmjs account authorized to publish in the `@kapoorlabs` scope.

import { executeSearchIds } from "@kiara/store/search-engine.js";
import { applyDesignTokens } from "./design.js";
import { getState, setState } from "./state.js";
import { sampleDatasets } from "./samples.js";
import { buildStore, serializeStore } from "./snapshot.js";
import { restoreSnapshot } from "./adapter.js";
import { buildTrieLayout } from "./trieLayout.js";
import { buildConditions } from "./filterModel.js";
import { createCanvasView } from "./canvasView.js";
import { createFiltersPane } from "./filtersPane.js";
import { createTopbar } from "./topbar.js";
import "./styles.css";

function bootstrap(): void {
  applyDesignTokens();

  const app = document.querySelector<HTMLDivElement>("#app");
  if (app === null) {
    throw new Error("Missing #app mount point");
  }

  const topbarHost = document.createElement("header");
  topbarHost.id = "kdv-topbar";
  const mainRow = document.createElement("div");
  mainRow.className = "kdv-main";
  const canvasHost = document.createElement("div");
  canvasHost.className = "kdv-canvas-wrap";
  const filtersHost = document.createElement("aside");
  filtersHost.id = "kdv-filters";
  const errorBanner = document.createElement("div");
  errorBanner.className = "kdv-error-banner";
  errorBanner.setAttribute("role", "alert");
  const errorText = document.createElement("span");
  const errorDismiss = document.createElement("button");
  errorDismiss.className = "kdv-error-dismiss";
  errorDismiss.setAttribute("aria-label", "Dismiss error");
  errorDismiss.textContent = "×";
  errorBanner.append(errorText, errorDismiss);
  errorBanner.style.display = "none";
  mainRow.append(canvasHost, filtersHost, errorBanner);
  app.append(topbarHost, mainRow);

  errorDismiss.addEventListener("click", () => {
    errorBanner.style.display = "none";
  });
  const showError = (message: string): void => {
    errorText.textContent = message;
    errorBanner.style.display = "flex";
  };

  const topbar = createTopbar(topbarHost, sampleDatasets.map((dataset) => dataset.name), {
    onDatasetSelected: (name) => loadSample(name),
    onImportFile: (file) => importSnapshot(file),
    onExport: () => exportSnapshot(),
  });

  const filtersPane = createFiltersPane(filtersHost, {
    onFiltersChange: () => refresh(),
  });

  const canvasView = createCanvasView(canvasHost, {
    onNodeSelect: () => undefined,
  });

  function refresh(): void {
    const state = getState();
    if (state.data === null) return;

    const fieldByName = new Map(state.data.schema.fields.map((field) => [field.name, field]));
    const { conditions } = buildConditions(state.filters, fieldByName);

    let matchIds: ReadonlySet<number> | null = null;
    if (conditions.length > 0) {
      try {
        matchIds = new Set(executeSearchIds(state.data, conditions));
        filtersPane.setSearchError(null);
      } catch (error) {
        matchIds = new Set<number>();
        filtersPane.setSearchError(
          error instanceof Error ? error.message : "Filters could not be applied.",
        );
      }
    } else {
      filtersPane.setSearchError(null);
    }

    const layout = buildTrieLayout(state.data.trie, { matchIds, prune: !state.showFullTrie });
    canvasView.render(layout, {
      filtersActive: matchIds !== null,
      levels: state.data.schema.fields.map((field) => field.name),
      stats: {
        totalRows: state.data.rows.length,
        matchingRows: matchIds === null ? state.data.rows.length : matchIds.size,
        visibleNodes: Math.max(layout.visibleNodeCount - 1, 0),
      },
    });
  }

  function loadSample(name: string, initial = false): void {
    const sample = sampleDatasets.find((dataset) => dataset.name === name);
    if (sample === undefined) return;
    const data = buildStore(sample.fields, sample.rows);
    setState({ storeName: sample.name, data, filters: [], error: null });
    filtersPane.renderFromState();
    topbar.setStore(sample.name, sample.rows.length);
    refresh();
    if (!initial) canvasView.fitToView();
  }

  function importSnapshot(file: File): void {
    const reader = new FileReader();
    reader.addEventListener("load", () => {
      try {
        const text = String(reader.result ?? "");
        loadSnapshot(JSON.parse(text));
      } catch (error) {
        showError(
          error instanceof Error
            ? `Import failed: ${error.message}`
            : "Import failed: unknown error.",
        );
      }
    });
    reader.addEventListener("error", () => {
      showError("Import failed: could not read the file.");
    });
    reader.readAsText(file);
  }

  function loadSnapshot(input: unknown): void {
    const data = restoreSnapshot(input).getPreparedData();
    const { name } = input as { name: string };
    setState({ storeName: name, data, filters: [], error: null });
    filtersPane.renderFromState();
    topbar.setStore(name, data.rows.length);
    errorBanner.style.display = "none";
    refresh();
    canvasView.fitToView();
  }

  function exportSnapshot(): void {
    const state = getState();
    if (state.data === null) return;
    try {
      const snapshot = serializeStore(state.storeName, state.data);
      const blob = new Blob([JSON.stringify(snapshot)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `${state.storeName.replace(/[^\w.-]+/g, "-")}.kiara.json`;
      link.click();
      URL.revokeObjectURL(url);
    } catch (error) {
      showError(error instanceof Error ? error.message : "Export failed.");
    }
  }

  loadSample(sampleDatasets[0]?.name ?? "", true);
  const token = new URLSearchParams(location.hash.slice(1)).get("snapshot");
  if (token !== null) {
    history.replaceState(null, "", `${location.pathname}${location.search}`);
    void fetch(`/__kiara_snapshot__/${encodeURIComponent(token)}`, { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error(`Local snapshot request failed (${response.status}).`);
        loadSnapshot(await response.json());
      })
      .catch((error: unknown) => {
        showError(error instanceof Error ? `Import failed: ${error.message}` : "Import failed.");
      });
  }
}

bootstrap();
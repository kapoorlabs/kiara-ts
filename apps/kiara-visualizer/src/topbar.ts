export interface TopbarCallbacks {
  onDatasetSelected(name: string): void;
  onImportFile(file: File): void;
  onExport(): void;
}

export interface Topbar {
  setStore(name: string, rowCount: number): void;
}

/** Top row: app title, loaded store chip, dataset picker, import/export. */
export function createTopbar(
  container: HTMLElement,
  datasetNames: readonly string[],
  callbacks: TopbarCallbacks,
): Topbar {
  container.classList.add("kdv-topbar");

  const title = document.createElement("h1");
  title.className = "kdv-title";
  title.textContent = "Kiara Data Visualizer";
  container.appendChild(title);

  const chip = document.createElement("span");
  chip.className = "kdv-store-chip";
  const chipDot = document.createElement("span");
  chipDot.className = "kdv-chip-dot";
  const chipName = document.createElement("span");
  chipName.className = "kdv-store-name";
  const chipCount = document.createElement("span");
  chipCount.className = "kdv-store-count";
  chip.append(chipDot, chipName, chipCount);
  container.appendChild(chip);

  const spacer = document.createElement("div");
  spacer.className = "kdv-topbar-spacer";
  container.appendChild(spacer);

  const datasetSelect = document.createElement("select");
  datasetSelect.className = "kdv-select";
  datasetSelect.style.width = "auto";
  datasetSelect.setAttribute("aria-label", "Sample dataset");
  for (const name of datasetNames) {
    const option = document.createElement("option");
    option.value = name;
    option.textContent = name;
    datasetSelect.appendChild(option);
  }
  const importedOption = document.createElement("option");
  importedOption.value = "__imported__";
  importedOption.textContent = "Imported snapshot";
  importedOption.style.display = "none";
  datasetSelect.appendChild(importedOption);
  container.appendChild(datasetSelect);

  const fileInput = document.createElement("input");
  fileInput.type = "file";
  fileInput.accept = "application/json,.json";
  fileInput.style.display = "none";
  const importLabel = document.createElement("label");
  importLabel.className = "kdv-button";
  importLabel.tabIndex = 0;
  importLabel.textContent = "Import snapshot";
  importLabel.appendChild(fileInput);
  container.appendChild(importLabel);

  const exportButton = document.createElement("button");
  exportButton.className = "kdv-button";
  exportButton.setAttribute("aria-label", "Export snapshot");
  exportButton.textContent = "Export snapshot";
  container.appendChild(exportButton);

  datasetSelect.addEventListener("change", () => {
    const value = datasetSelect.value;
    if (value.length > 0) {
      callbacks.onDatasetSelected(value);
    }
  });

  fileInput.addEventListener("change", () => {
    const file = fileInput.files?.[0];
    if (file !== undefined) {
      callbacks.onImportFile(file);
    }
    fileInput.value = "";
  });

  exportButton.addEventListener("click", () => {
    callbacks.onExport();
  });

  function setStore(name: string, rowCount: number): void {
    chipName.textContent = name;
    chipCount.textContent = `· ${rowCount} row${rowCount === 1 ? "" : "s"}`;
    const isSample = datasetNames.includes(name);
    importedOption.style.display = isSample ? "none" : "block";
    datasetSelect.value = isSample ? name : "__imported__";
  }

  return {
    setStore,
  };
}
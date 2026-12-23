import { defineSchema, buildPreparedStore } from "@kiara/index.js";
import type { SchemaFieldInput } from "@kiara/index.js";
import type { PreparedStoreData } from "@kiara/store/types.js";
import type { AnyModel } from "./state.js";
import { exportPreparedSnapshot, exportSnapshot, restoreSnapshot, type VisualizerSnapshot } from "./adapter.js";

export { SNAPSHOT_FORMAT } from "./adapter.js";

export function buildStore(
  fields: readonly SchemaFieldInput<AnyModel>[],
  rows: readonly Record<string, unknown>[],
): PreparedStoreData<AnyModel> {
  return buildPreparedStore(defineSchema<AnyModel>(fields), rows).getPreparedData();
}

export function serializeStore<T extends object>(name: string, data: PreparedStoreData<T>): VisualizerSnapshot {
  return exportPreparedSnapshot(data, name);
}

export function parseSnapshot(input: unknown): VisualizerSnapshot {
  const restored = restoreSnapshot(input);
  const { name } = input as { name: string };
  return exportSnapshot(restored, name);
}

import { buildPreparedStore, defineSchema, NormalizationProfile } from "@kapoorlabs/kiara-ts";
import type { SchemaFieldInput, Store } from "@kapoorlabs/kiara-ts";

type Row = Record<string, unknown>;
type EncodedValue = string | number | boolean | null | { readonly type: "bigint" | "undefined"; readonly value?: string };

export interface VisualizerSnapshot {
  readonly format: "kiara-visualizer-snapshot";
  readonly version: 2;
  readonly name: string;
  readonly normalizationProfile: "java" | "native";
  readonly fields: readonly SchemaFieldInput<Row>[];
  readonly rows: readonly Record<string, EncodedValue>[];
}

export const SNAPSHOT_FORMAT = "kiara-visualizer-snapshot";

function encodeValue(value: unknown, context: string): EncodedValue {
  if (value === undefined) return { type: "undefined" };
  if (typeof value === "bigint") return { type: "bigint", value: value.toString() };
  if (value === null || typeof value === "string" || typeof value === "boolean") return value;
  if (typeof value === "number" && Number.isFinite(value)) return value;
  throw new Error(`${context}: unsupported value; only finite numbers, strings, booleans, bigint, null and undefined can be exported.`);
}

function decodeValue(value: unknown, context: string, version: number): unknown {
  if (value === null || typeof value === "string" || typeof value === "boolean") return value;
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (version === 2 && typeof value === "object" && value !== null && !Array.isArray(value)) {
    const tag = value as Record<string, unknown>;
    if (tag.type === "undefined" && Object.keys(tag).length === 1) return undefined;
    if (tag.type === "bigint" && typeof tag.value === "string" &&
        /^-?\d+$/.test(tag.value) && Object.keys(tag).length === 2) return BigInt(tag.value);
  }
  throw new Error(`${context}: invalid or unsupported snapshot value.`);
}

function normalizedFingerprint<T extends object>(data: ReturnType<Store<T>["getPreparedData"]>): string {
  return JSON.stringify(data.normalizedRows, (_key, value: unknown) => {
    if (value instanceof Map) return [...value.entries()];
    if (typeof value === "bigint") return { type: "bigint", value: value.toString() };
    if (value !== null && typeof value === "object" && "source" in value && "values" in value) {
      return { id: "id" in value ? value.id : undefined, values: value.values };
    }
    return value;
  });
}

/** Export a prepared store as JSON-compatible data, rejecting lossy conversions. */
export function exportSnapshot<T extends object>(
  store: Store<T>,
  name = store.schema.entityName ?? "Kiara store",
): VisualizerSnapshot {
  return exportPreparedSnapshot(store.getPreparedData(), name);
}

export function exportPreparedSnapshot<T extends object>(
  data: ReturnType<Store<T>["getPreparedData"]>,
  name = data.schema.entityName ?? "Kiara store",
): VisualizerSnapshot {
  if (!name.trim()) throw new Error("Snapshot name must not be empty.");
  if (data.schema.valueAccessor !== undefined || data.schema.resultFactory !== undefined) {
    throw new Error("Snapshots cannot preserve custom schema valueAccessor or resultFactory functions.");
  }
  const fields: SchemaFieldInput<Row>[] = data.schema.fields.map((field) => ({ ...field }));
  const rows = data.rows.map((row, index) => Object.fromEntries(
    fields.map((field) => [
      field.name,
      encodeValue((row as Row)[field.name], `Row ${index}, field "${field.name}"`),
    ]),
  ));
  const snapshot: VisualizerSnapshot = {
    format: SNAPSHOT_FORMAT, version: 2, name, normalizationProfile: data.normalizationProfile,
    fields, rows,
  };
  const rebuilt = restoreSnapshot(snapshot);
  // Prepared indexes may reflect older values if source rows were mutated after prepare().
  if (normalizedFingerprint(data) !== normalizedFingerprint(rebuilt.getPreparedData())) {
    throw new Error("Store rows changed after preparation; prepare a new store before exporting.");
  }
  return snapshot;
}

/** Validate a snapshot and restore its schema, normalization profile and rows. */
export function restoreSnapshot(input: unknown): Store<Row> {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    throw new Error("Snapshot must be a JSON object.");
  }
  const record = input as Record<string, unknown>;
  if (record.format !== SNAPSHOT_FORMAT || (record.version !== 1 && record.version !== 2)) {
    throw new Error("Unsupported Kiara visualizer snapshot format or version.");
  }
  if (typeof record.name !== "string" || !record.name.trim()) throw new Error("Snapshot needs a name.");
  if (!Array.isArray(record.fields) || record.fields.length === 0) throw new Error("Snapshot needs schema fields.");
  if (!Array.isArray(record.rows)) throw new Error("Snapshot needs a rows array.");
  const profile = record.version === 1 ? NormalizationProfile.JAVA : record.normalizationProfile;
  if (profile !== NormalizationProfile.JAVA && profile !== NormalizationProfile.NATIVE) {
    throw new Error("Snapshot has an unsupported normalization profile.");
  }
  const allowedFields = new Set([
    "name", "kind", "nullable", "caseInsensitive", "ignoreIndex", "oneEditAway", "predictable",
    "stemmedIndex", "secondaryType", "format", "numericStartPos", "enumValues",
  ]);
  const booleans = ["nullable", "caseInsensitive", "ignoreIndex", "oneEditAway", "predictable", "stemmedIndex"];
  const fields: SchemaFieldInput<Row>[] = record.fields.map((raw: unknown) => {
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) throw new Error("Invalid snapshot field.");
    const field = raw as Record<string, unknown>;
    if (Object.keys(field).some((key) => !allowedFields.has(key)) ||
        typeof field.name !== "string" || !field.name.trim() ||
        !["text", "number", "boolean", "long", "enum"].includes(String(field.kind)) ||
        booleans.some((key) => field[key] !== undefined && typeof field[key] !== "boolean") ||
        (field.secondaryType !== undefined && typeof field.secondaryType !== "string") ||
        (field.format !== undefined && typeof field.format !== "string") ||
        (field.numericStartPos !== undefined && (typeof field.numericStartPos !== "number" || !Number.isInteger(field.numericStartPos))) ||
        (field.enumValues !== undefined && (!Array.isArray(field.enumValues) || !field.enumValues.every((v: unknown) => typeof v === "string")))) {
      throw new Error(`Invalid snapshot schema field "${String(field.name)}".`);
    }
    return field as unknown as SchemaFieldInput<Row>;
  });
  const schema = defineSchema<Row>(fields);
  const rows: Row[] = record.rows.map((raw: unknown, index: number) => {
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) throw new Error(`Invalid snapshot row ${index}.`);
    const row = raw as Record<string, unknown>;
    if (record.version === 2 && fields.some((field) => !Object.hasOwn(row, field.name))) {
      throw new Error(`Snapshot row ${index} is missing a schema field.`);
    }
    return Object.fromEntries(fields.map((field) => [
      field.name,
      Object.hasOwn(row, field.name)
        ? decodeValue(row[field.name], `Row ${index}, field "${field.name}"`, record.version as number)
        : undefined,
    ]));
  });
  return buildPreparedStore(schema, rows, { normalizationProfile: profile });
}

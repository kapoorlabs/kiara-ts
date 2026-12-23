import { describe, expect, it } from "vitest";
import { buildPreparedStore, defineSchema, NormalizationProfile, Operator } from "@kiara/index.js";
import { buildStore, parseSnapshot, serializeStore, SNAPSHOT_FORMAT } from "./snapshot.js";
import { sampleDatasets } from "./samples.js";
import { exportSnapshot, restoreSnapshot } from "./adapter.js";

const sample = sampleDatasets[0];
if (sample === undefined) throw new Error("Missing sample dataset");

describe("snapshot round-trip", () => {
  it("serializes and restores a store losslessly", () => {
    const data = buildStore(sample.fields, sample.rows);
    const snapshot = serializeStore(sample.name, data);
    expect(snapshot.format).toBe(SNAPSHOT_FORMAT);
    expect(snapshot.version).toBe(2);
    expect(snapshot.name).toBe(sample.name);

    const restored = parseSnapshot(JSON.parse(JSON.stringify(snapshot)));
    expect(restored.name).toBe(sample.name);
    expect(restored.fields).toEqual(sample.fields);
    expect(restored.rows).toEqual(sample.rows);

    const rebuilt = restoreSnapshot(restored).getPreparedData();
    expect(rebuilt.rows).toEqual(data.rows);
    expect(rebuilt.schema.fields.map((field) => field.name)).toEqual(
      data.schema.fields.map((field) => field.name),
    );
  });

  it("preserves case-insensitive fields, bigint values, and the normalization profile", () => {
    type Model = { name: string; amount: bigint; optional?: string | undefined };
    const schema = defineSchema<Model>([
      { name: "name", kind: "text", caseInsensitive: true, predictable: true },
      { name: "amount", kind: "long" },
      { name: "optional", kind: "text", nullable: true },
    ], { entityName: "Example" });
    const store = buildPreparedStore(schema, [
      { name: "Art", amount: 9007199254740993n, optional: undefined },
    ], { normalizationProfile: NormalizationProfile.NATIVE });
    const exported = exportSnapshot(store);
    const restored = restoreSnapshot(JSON.parse(JSON.stringify(exported)));
    expect(exported.name).toBe("Example");
    expect(restored.normalizationProfile).toBe(NormalizationProfile.NATIVE);
    expect(restored.schema.fields).toEqual(store.schema.fields);
    expect(restored.queryAll()).toEqual(store.queryAll());
    expect(restored.search([{ field: "name", operator: Operator.EQUAL, values: ["ART"] }]))
      .toEqual(store.queryAll());
  });

  it("rejects unsupported schema functions and mutations after preparation", () => {
    const accessorSchema = defineSchema<{ name: string }>(
      [{ name: "name", kind: "text" }],
      { valueAccessor: (row) => row.name },
    );
    expect(() => exportSnapshot(buildPreparedStore(accessorSchema, [{ name: "a" }])))
      .toThrow(/valueAccessor/);
    const row = { name: "before" };
    const store = buildPreparedStore(defineSchema<{ name: string }>([{ name: "name", kind: "text" }]), [row]);
    row.name = "after";
    expect(() => exportSnapshot(store)).toThrow(/changed after preparation/);
    expect(() => serializeStore("Changed", store.getPreparedData())).toThrow(/changed after preparation/);
  });

  it("restores legacy snapshots and rejects invalid values instead of dropping them", () => {
    const legacy = { format: SNAPSHOT_FORMAT, version: 1, name: "Legacy", fields: [{ name: "name", kind: "text" }], rows: [{ name: "art" }] };
    expect(restoreSnapshot(legacy).queryAll()).toEqual([{ name: "art" }]);
    expect(() => restoreSnapshot({ ...legacy, rows: [{ name: { unexpected: true } }] }))
      .toThrow(/invalid or unsupported/);
    expect(() => restoreSnapshot({ ...legacy, fields: [{ name: "name", kind: "text", caseInsensitive: "yes" }] }))
      .toThrow(/Invalid snapshot schema/);
  });

  it("rejects malformed snapshots", () => {
    expect(() => parseSnapshot(null)).toThrow();
    expect(() => parseSnapshot({})).toThrow();
    expect(() => parseSnapshot({ format: "other", version: 1, name: "x", fields: [], rows: [] })).toThrow();
  });
});
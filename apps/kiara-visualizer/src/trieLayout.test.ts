import { describe, expect, it } from "vitest";
import { buildStore } from "./snapshot.js";
import { sampleDatasets } from "./samples.js";
import { buildTrieLayout, flattenLayout } from "./trieLayout.js";

const sample = sampleDatasets[0];
if (sample === undefined) throw new Error("Missing sample dataset");
const data = buildStore(sample.fields, sample.rows);

/** Row indices (source order) of the Cyberpunk rows in the Sci-Fi Library sample. */
const cyberpunkRowIds = new Set([8, 9, 10, 11]);

describe("buildTrieLayout without filters", () => {
  it("builds the full trie keyed by the first schema field", () => {
    const layout = buildTrieLayout(data.trie, { matchIds: null });
    expect(layout.root.depth).toBe(0);
    expect(layout.root.fieldName).toBeNull();
    expect(layout.root.children.map((child) => child.key)).toEqual([
      "Dystopia",
      "Space Opera",
      "Cyberpunk",
      "Hard SF",
    ]);
    for (const child of layout.root.children) {
      expect(child.fieldName).toBe("genre");
      expect(child.totalCount).toBe(4);
      expect(child.matchCount).toBe(4);
    }
  });

  it("matches flattenLayout to the visible node count", () => {
    const layout = buildTrieLayout(data.trie, { matchIds: null });
    expect(flattenLayout(layout.root)).toHaveLength(layout.visibleNodeCount);
    expect(layout.totalNodeCount).toBeGreaterThanOrEqual(layout.visibleNodeCount);
  });
});

describe("buildTrieLayout with filters", () => {
  it("prunes branches without matching rows", () => {
    const layout = buildTrieLayout(data.trie, { matchIds: cyberpunkRowIds, prune: true });
    expect(layout.root.children).toHaveLength(1);
    const genreNode = layout.root.children[0];
    expect(genreNode).toBeDefined();
    expect(genreNode!.key).toBe("Cyberpunk");
    expect(genreNode!.matchCount).toBe(4);
    for (const node of flattenLayout(layout.root)) {
      expect(node.matchCount).toBeGreaterThan(0);
    }
  });

  it("keeps the full trie with zero-match nodes when pruning is off", () => {
    const pruned = buildTrieLayout(data.trie, { matchIds: cyberpunkRowIds, prune: true });
    const highlighted = buildTrieLayout(data.trie, { matchIds: cyberpunkRowIds, prune: false });
    expect(highlighted.visibleNodeCount).toBeGreaterThan(pruned.visibleNodeCount);
    const zeroMatch = flattenLayout(highlighted.root).filter(
      (node) => node.depth > 0 && node.matchCount === 0,
    );
    expect(zeroMatch.length).toBeGreaterThan(0);
    for (const node of flattenLayout(highlighted.root)) {
      expect(node.totalCount).toBeGreaterThan(0);
    }
  });

  it("prunes everything but the root when nothing matches", () => {
    const layout = buildTrieLayout(data.trie, { matchIds: new Set<number>(), prune: true });
    expect(layout.visibleNodeCount).toBe(1);
    expect(layout.root.children).toHaveLength(0);
  });
});
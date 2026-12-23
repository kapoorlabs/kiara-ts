import type { TrieSnapshot, TrieNode } from "@kiara/store/types.js";
import { fieldColor } from "./design.js";

export interface LayoutNode {
  readonly id: number;
  /** 0 = virtual root, 1 = first schema field value, ... */
  readonly depth: number;
  readonly fieldName: string | null;
  /** Human-readable key for this node's value ("" for the virtual root). */
  readonly key: string;
  readonly color: string;
  /** Rows terminating anywhere in this node's subtree. */
  readonly totalCount: number;
  /** Matching rows in this node's subtree (equals totalCount when unfiltered). */
  readonly matchCount: number;
  /** A leaf: the end of a row's field-value path. */
  readonly isTerminal: boolean;
  readonly children: readonly LayoutNode[];
}

export interface TrieLayout {
  readonly root: LayoutNode;
  readonly visibleNodeCount: number;
  readonly totalNodeCount: number;
}

function formatKey(node: TrieNode): string {
  const key = node.key;
  if (key === null) return "";
  if (typeof key === "bigint") return String(key);
  if (typeof key === "number") return Number.isInteger(key) ? String(key) : key.toFixed(2);
  return String(key);
}

function countNodes(node: LayoutNode): number {
  let count = 1;
  for (const child of node.children) {
    count += countNodes(child);
  }
  return count;
}

/**
 * Converts a Kiara TrieSnapshot into a renderable tree.
 *
 * Kiara's trie is a prefix tree over each row's field values in schema order:
 * depth 1 holds the first field's values, depth 2 the second field's values
 * nested beneath their parents, and so on. Every node's `rowIds` lists the
 * rows terminating anywhere in its subtree, so a node survives filtering when
 * at least one of its subtree rows matches. With `matchIds === null` the full
 * trie is returned unpruned.
 */
export function buildTrieLayout(
  snapshot: TrieSnapshot,
  options: { matchIds: ReadonlySet<number> | null; prune?: boolean },
): TrieLayout {
  const { matchIds, prune = true } = options;
  const nodeById = new Map<number, TrieNode>();
  for (const node of snapshot.nodes) {
    nodeById.set(node.id, node);
  }

  const build = (node: TrieNode, depth: number): LayoutNode | null => {
    const children: LayoutNode[] = [];
    for (const childId of node.childIds.values()) {
      const child = nodeById.get(childId);
      if (child === undefined) continue;
      const built = build(child, depth + 1);
      if (built !== null) children.push(built);
    }

    const subtreeRows = node.rowIds;
    let matchCount: number;
    if (matchIds === null) {
      matchCount = subtreeRows.length;
    } else {
      matchCount = 0;
      for (const rowId of subtreeRows) {
        if (matchIds.has(rowId)) matchCount += 1;
      }
      if (matchCount === 0 && prune && depth > 0) return null;
    }

    return {
      id: node.id,
      depth,
      fieldName: node.fieldName,
      key: formatKey(node),
      color: depth === 0 ? "#94A3B8" : fieldColor(depth - 1),
      totalCount: subtreeRows.length,
      matchCount,
      isTerminal: children.length === 0,
      children,
    };
  };

  const totalNodeCount = snapshot.nodes.length;
  const virtualRoot = nodeById.get(0);
  if (virtualRoot === undefined) {
    return {
      root: {
        id: -1,
        depth: 0,
        fieldName: null,
        key: "",
        color: "#94A3B8",
        totalCount: 0,
        matchCount: 0,
        isTerminal: false,
        children: [],
      },
      visibleNodeCount: 0,
      totalNodeCount,
    };
  }

  const root = build(virtualRoot, 0);
  if (root === null) {
    throw new Error("Trie root was pruned; filters must not exclude the virtual root.");
  }
  return {
    root,
    visibleNodeCount: countNodes(root),
    totalNodeCount,
  };
}

/** Depth-first pre-order walk of the layout tree (root first). */
export function flattenLayout(root: LayoutNode): LayoutNode[] {
  const result: LayoutNode[] = [];
  const walk = (node: LayoutNode): void => {
    result.push(node);
    for (const child of node.children) {
      walk(child);
    }
  };
  walk(root);
  return result;
}
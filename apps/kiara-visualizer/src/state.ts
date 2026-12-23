import { type Operator as OperatorType } from "@kiara/index.js";
import type { PreparedStoreData, AnyModel } from "@kiara/store/types.js";

export type { AnyModel } from "@kiara/store/types.js";

export interface FilterRow {
  readonly id: string;
  /** Selected schema field name, or null when unset. */
  field: string | null;
  /** Selected operator, or null when unset. */
  operator: OperatorType | null;
  /** Comma-separated multi-value input (CONTAINS_*, EQUAL, ...). */
  valueText: string;
  /** BETWEEN lower bound. */
  lowerText: string;
  /** BETWEEN upper bound. */
  upperText: string;
}

export interface VisualizerState {
  readonly storeName: string;
  readonly data: PreparedStoreData<AnyModel> | null;
  readonly filters: readonly FilterRow[];
  /** true = render the whole trie and highlight matches; false = prune to matching branches. */
  readonly showFullTrie: boolean;
  readonly error: string | null;
}

type Listener = (state: VisualizerState) => void;

let filterIdCounter = 0;

const initialState: VisualizerState = {
  storeName: "",
  data: null,
  filters: [],
  showFullTrie: false,
  error: null,
};

let currentState: VisualizerState = initialState;
const listeners = new Set<Listener>();

export function getState(): VisualizerState {
  return currentState;
}

export function subscribe(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function setState(patch: Partial<VisualizerState>): void {
  currentState = { ...currentState, ...patch };
  for (const listener of listeners) {
    listener(currentState);
  }
}

export function makeFilterRow(): FilterRow {
  filterIdCounter += 1;
  return {
    id: `filter-${filterIdCounter}`,
    field: null,
    operator: null,
    valueText: "",
    lowerText: "",
    upperText: "",
  };
}
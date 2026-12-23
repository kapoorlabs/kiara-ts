import "d3-transition";
import { select } from "d3-selection";
import { zoom, zoomIdentity, type ZoomBehavior, type ZoomTransform } from "d3-zoom";
import { hierarchy, tree, type HierarchyPointNode } from "d3-hierarchy";
import type { Selection } from "d3-selection";
import type { LayoutNode, TrieLayout } from "./trieLayout";

export interface CanvasRenderOptions {
  readonly filtersActive: boolean;
  readonly levels: readonly string[];
  readonly stats: {
    readonly totalRows: number;
    readonly matchingRows: number;
    readonly visibleNodes: number;
  };
}

export interface CanvasView {
  render(layout: TrieLayout, options: CanvasRenderOptions): void;
  fitToView(): void;
}

const NODE_RADIUS = 7;
const LEVEL_GAP = 110;
const SIBLING_GAP = 150;

type PointNode = HierarchyPointNode<LayoutNode>;
type NodeSelection = Selection<SVGGElement, PointNode, SVGGElement, unknown>;
type StatChip = { readonly label: string; readonly value: string; readonly match?: boolean };

function linkPath(source: PointNode, target: PointNode): string {
  const midY = (source.y + target.y) / 2;
  return `M${source.x},${source.y}C${source.x},${midY} ${target.x},${midY} ${target.x},${target.y}`;
}

function prefersReducedMotion(): boolean {
  return typeof window.matchMedia === "function"
    && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * Renders the trie as a top-down d3 tree inside a pan/zoom SVG canvas.
 * Owns the canvas region overlays: zoom controls, level guides, stats, tooltip
 * and the empty-state message.
 */
export function createCanvasView(
  container: HTMLElement,
  callbacks: { onNodeSelect(node: LayoutNode | null): void },
): CanvasView {
  const reducedMotion = prefersReducedMotion();
  const duration = reducedMotion ? 0 : 260;
  // d3 transitions advance via requestAnimationFrame, which browsers suspend
  // for hidden documents; animating there would freeze the DOM mid-update.
  const canAnimate = (): boolean =>
    !reducedMotion && document.visibilityState === "visible";

  container.innerHTML = "";
  const levels = select(container).append("div").attr("class", "kdv-levels");
  const svg = select(container)
    .append("svg")
    .attr("class", "kdv-canvas")
    .attr("role", "img")
    .attr("aria-label", "Trie visualization of the Kiara store");
  const zoomLayer = svg.append("g").attr("class", "kdv-zoom-layer");
  const linkLayer = zoomLayer.append("g").attr("class", "kdv-links");
  const nodeLayer = zoomLayer.append("g").attr("class", "kdv-nodes");

  const tooltip = select(container).append("div").attr("class", "kdv-tooltip");
  const statsBar = select(container).append("div").attr("class", "kdv-stats");
  const emptyState = select(container).append("div").attr("class", "kdv-empty");
  emptyState.append("strong").text("Nothing to show");
  const emptyMessage = emptyState.append("span");

  const zoomControls = select(container).append("div").attr("class", "kdv-zoom-controls");
  const zoomLabel = zoomControls.append("div").attr("class", "kdv-zoom-label").text("100%");
  const zoomInButton = zoomControls
    .append("button").attr("class", "kdv-icon-button")
    .attr("aria-label", "Zoom in").text("+");
  const zoomOutButton = zoomControls
    .append("button").attr("class", "kdv-icon-button")
    .attr("aria-label", "Zoom out").text("−");
  const fitButton = zoomControls
    .append("button").attr("class", "kdv-icon-button")
    .attr("aria-label", "Fit trie to view")
    .attr("title", "Fit trie to view").text("⤢");

  let currentTransform = zoomIdentity;
  const zoomBehavior: ZoomBehavior<SVGSVGElement, unknown> = zoom<SVGSVGElement, unknown>()
    .scaleExtent([0.1, 4])
    .on("zoom", (event) => {
      currentTransform = event.transform;
      zoomLayer.attr("transform", currentTransform.toString());
      zoomLabel.text(`${Math.round(currentTransform.k * 100)}%`);
      positionLevels();
    });
  svg.call(zoomBehavior).on("dblclick.zoom", null);

  let hasRendered = false;
  let currentLayout: TrieLayout | null = null;
  let currentPoints: PointNode[] = [];
  const currentPointsById = new Map<number, PointNode>();
  let collapsedIds = new Set<number>();
  let selectedId: number | null = null;
  let filtersActive = false;

  const treeLayout = tree<LayoutNode>().nodeSize([SIBLING_GAP, LEVEL_GAP]);

  function applyZoomTransform(transform: ZoomTransform): void {
    svg.call(zoomBehavior.transform, transform);
  }

  function fitToView(): void {
    if (currentPoints.length === 0 || container.clientWidth === 0) return;
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const point of currentPoints) {
      minX = Math.min(minX, point.x);
      maxX = Math.max(maxX, point.x);
      minY = Math.min(minY, point.y);
      maxY = Math.max(maxY, point.y);
    }
    const width = container.clientWidth;
    const height = container.clientHeight;
    const boxWidth = Math.max(maxX - minX, 1) + SIBLING_GAP;
    const boxHeight = Math.max(maxY - minY, 1) + LEVEL_GAP;
    const scale = Math.min(width / boxWidth, Math.max(height - 120, 1) / boxHeight, 1.25);
    const tx = width / 2 - scale * ((minX + maxX) / 2);
    const ty = height / 2 - scale * ((minY + maxY) / 2);
    applyZoomTransform(zoomIdentity.translate(tx, ty).scale(scale));
  }

  function focusInitialView(): void {
    const root = currentPoints[0];
    if (root === undefined || container.clientWidth === 0 || container.clientHeight === 0) return;
    let maxY = root.y;
    for (const point of currentPoints) maxY = Math.max(maxY, point.y);
    const scale = Math.min(1.25, Math.max(container.clientHeight - 160, 1) / (maxY + LEVEL_GAP));
    const tx = container.clientWidth / 2 - root.x * scale;
    const ty = (container.clientHeight - maxY * scale) / 2 - root.y * scale;
    applyZoomTransform(zoomIdentity.translate(tx, ty).scale(scale));
  }

  function nodeLabel(node: LayoutNode): string {
    if (node.depth === 0) return "index";
    return node.key.length > 0 ? node.key : "∅";
  }

  function countText(node: LayoutNode): string {
    if (filtersActive) {
      return node.matchCount === node.totalCount
        ? `${node.totalCount}`
        : `${node.matchCount}/${node.totalCount}`;
    }
    return `${node.totalCount}`;
  }

  function tooltipHtml(node: LayoutNode): string {
    const matchText = filtersActive
      ? `<div class="kdv-tooltip-row"><span>matching rows</span><strong>${node.matchCount}</strong></div>`
      : "";
    return `
      <div class="kdv-tooltip-title">${escapeHtml(node.fieldName ?? "root")}</div>
      <div class="kdv-tooltip-row"><span>value</span><strong>${escapeHtml(nodeLabel(node))}</strong></div>
      <div class="kdv-tooltip-row"><span>rows in branch</span><strong>${node.totalCount}</strong></div>
      ${matchText}
      <div class="kdv-tooltip-row"><span>action</span><span>double-click to ${collapsedIds.has(node.id) ? "expand" : "collapse"}</span></div>
    `;
  }

  function moveTooltip(event: MouseEvent): void {
    const rect = container.getBoundingClientRect();
    const x = event.clientX - rect.left + 16;
    const y = event.clientY - rect.top + 16;
    const node = tooltip.node();
    const tooltipWidth = node === null ? 240 : node.offsetWidth;
    tooltip
      .style("left", `${Math.max(8, Math.min(x, rect.width - tooltipWidth - 8))}px`)
      .style("top", `${Math.max(8, y)}px`);
  }

  function isOnSelectedPath(id: number): boolean {
    if (selectedId === null) return false;
    let current = id;
    for (let guard = 0; guard < 10000; guard += 1) {
      if (current === selectedId) return true;
      const node = currentPointsById.get(current);
      if (node === undefined) return false;
      const parentNode = node.parent;
      if (parentNode === null) return false;
      current = parentNode.data.id;
    }
    return false;
  }

  function applyNodeState(selection: NodeSelection): void {
    selection
      .classed("terminal", (d) => d.data.isTerminal)
      .classed("off-match", (d) => filtersActive && d.data.matchCount === 0)
      .classed("selected", (d) => isOnSelectedPath(d.data.id));
  }

  function renderNodes(nodes: PointNode[]): void {
    const nodeSelection = nodeLayer
      .selectAll<SVGGElement, PointNode>("g.kdv-node")
      .data(nodes, (d) => d.data.id);

    const entered = nodeSelection
      .enter()
      .append("g")
      .attr("class", "kdv-node")
      .attr("transform", (d) => {
        const source = d.parent ?? d;
        return `translate(${source.x},${source.y}) scale(0.4)`;
      })
      .attr("opacity", 0);

    entered.append("circle")
      .attr("r", (d) => (d.data.isTerminal ? NODE_RADIUS + 1 : NODE_RADIUS))
      .attr("fill", (d) => d.data.color);
    entered.append("text")
      .attr("class", "kdv-node-key")
      .attr("text-anchor", "middle")
      .attr("y", 20)
      .text((d) => nodeLabel(d.data));
    entered.append("text")
      .attr("class", "kdv-node-count")
      .attr("text-anchor", "middle")
      .attr("y", 35)
      .text((d) => countText(d.data));

    const merged = entered.merge(nodeSelection);
    const bindHandlers = (selection: NodeSelection): void => {
      selection
        .on("click", (event: MouseEvent, d) => {
          event.stopPropagation();
          selectedId = selectedId === d.data.id ? null : d.data.id;
          applyNodeState(nodeLayer.selectAll<SVGGElement, PointNode>("g.kdv-node"));
          callbacks.onNodeSelect(selectedId === null ? null : d.data);
        })
        .on("dblclick", (event: MouseEvent, d) => {
          event.stopPropagation();
          if (d.data.children.length === 0) return;
          if (collapsedIds.has(d.data.id)) {
            collapsedIds.delete(d.data.id);
          } else {
            collapsedIds.add(d.data.id);
          }
          rerender();
        })
        .on("mouseenter", (event: MouseEvent, d) => {
          tooltip.html(tooltipHtml(d.data)).classed("visible", true);
          moveTooltip(event);
        })
        .on("mousemove", moveTooltip)
        .on("mouseleave", () => {
          tooltip.classed("visible", false);
        });
    };

    if (!canAnimate()) {
      merged
        .attr("transform", (d) => `translate(${d.x},${d.y}) scale(1)`)
        .attr("opacity", 1);
      merged.select("circle")
        .attr("r", (d) => (d.data.isTerminal ? NODE_RADIUS + 1 : NODE_RADIUS))
        .attr("fill", (d) => d.data.color);
      merged.select("text.kdv-node-key").text((d) => nodeLabel(d.data));
      merged.select("text.kdv-node-count").text((d) => countText(d.data));
    } else {
      merged.transition().duration(duration)
        .attr("transform", (d) => `translate(${d.x},${d.y}) scale(1)`)
        .attr("opacity", 1);
      merged.select("circle").transition().duration(duration)
        .attr("r", (d) => (d.data.isTerminal ? NODE_RADIUS + 1 : NODE_RADIUS))
        .attr("fill", (d) => d.data.color);
      merged.select("text.kdv-node-key").transition().duration(duration)
        .text((d) => nodeLabel(d.data));
      merged.select("text.kdv-node-count").transition().duration(duration)
        .text((d) => countText(d.data));
    }
    applyNodeState(merged);
    bindHandlers(merged);

    const exited = nodeSelection.exit<PointNode>();
    if (!canAnimate()) {
      exited.remove();
    } else {
      exited
        .transition()
        .duration(duration)
        .attr("transform", (d) => {
          const parent = d.parent;
          const x = parent === null ? d.x : parent.x;
          const y = parent === null ? d.y : parent.y;
          return `translate(${x},${y}) scale(0.4)`;
        })
        .attr("opacity", 0)
        .remove();
    }
  }

  function positionLevels(): void {
    levels.selectAll<HTMLElement, string>(".kdv-level")
      .style("top", (_name, index) =>
        `${currentTransform.applyY((index + 0.5) * LEVEL_GAP)}px`)
      .style("font-size", `${Math.max(7, Math.min(12, currentTransform.k * LEVEL_GAP * 0.55))}px`);
  }

  function renderLevels(entries: readonly string[]): void {
    const selection = levels
      .selectAll<HTMLDivElement, string>("div.kdv-level")
      .data(entries);
    const entered = selection.enter().append("div").attr("class", "kdv-level");
    entered.append("span").attr("class", "kdv-level-label");
    entered.merge(selection)
      .select("span.kdv-level-label")
      .text((name) => name)
      .attr("title", (name) => name);
    selection.exit().remove();
    positionLevels();
  }

  function renderStats(options: CanvasRenderOptions): void {
    const chips: readonly StatChip[] = [
      { label: "rows", value: String(options.stats.totalRows) },
      { label: "matching", value: String(options.stats.matchingRows), match: true },
      { label: "nodes", value: String(options.stats.visibleNodes) },
    ];
    const selection = statsBar
      .selectAll<HTMLElement, StatChip>("span.kdv-stat-chip")
      .data(chips);
    const entered = selection.enter().append("span").attr("class", "kdv-stat-chip");
    entered.append("strong");
    entered.append("span").text((d) => d.label);
    entered.merge(selection)
      .classed("kdv-stat-chip--match", (d) => d.match === true)
      .select("strong")
      .text((d) => d.value);
    selection.exit().remove();
  }

  function rerender(): void {
    if (currentLayout === null) return;
    const hierarchyNode = hierarchy<LayoutNode>(
      currentLayout.root,
      (d) => (collapsedIds.has(d.id) ? [] : d.children),
    );
    const pointRoot = treeLayout(hierarchyNode);
    const nodes = pointRoot.descendants();
    const links = pointRoot.links();
    currentPoints = nodes;
    currentPointsById.clear();
    for (const point of nodes) {
      currentPointsById.set(point.data.id, point);
    }

    renderNodes(nodes);

    const linkSelection = linkLayer
      .selectAll<SVGPathElement, { source: PointNode; target: PointNode }>("path.kdv-link")
      .data(links, (d) => `${d.source.data.id}->${d.target.data.id}`);
    linkSelection.exit().remove();
    const enteredLinks = linkSelection.enter()
      .append("path")
      .attr("class", "kdv-link")
      .attr("d", (d) => linkPath(d.source, d.target))
      .attr("opacity", 0);
    if (!canAnimate()) {
      enteredLinks.attr("opacity", 1);
      linkSelection.attr("d", (d) => linkPath(d.source, d.target));
    } else {
      enteredLinks.transition().duration(duration).attr("opacity", 1);
      linkSelection.transition().duration(duration).attr("d", (d) => linkPath(d.source, d.target));
    }
  }

  function render(layout: TrieLayout, options: CanvasRenderOptions): void {
    const firstRender = !hasRendered;
    hasRendered = true;
    currentLayout = layout;
    filtersActive = options.filtersActive;

    const validIds = new Set<number>(flattenIds(layout.root));
    collapsedIds = new Set([...collapsedIds].filter((id) => validIds.has(id)));

    renderLevels(options.levels);
    renderStats(options);
    rerender();

    const isEmpty = layout.visibleNodeCount <= 1;
    emptyState.classed("visible", isEmpty);
    if (isEmpty) {
      emptyMessage.text(
        options.stats.totalRows === 0
          ? "This store has no rows."
          : "No rows match the current filters.",
      );
    }
    if (firstRender) {
      focusInitialView();
      const observer = new ResizeObserver(() => {
        observer.disconnect();
        focusInitialView();
      });
      observer.observe(container);
    }
  }

  function zoomBy(factor: number): void {
    const transformAttr = zoomLayer.attr("transform") ?? "";
    const scaleMatch = /scale\(([-\d.eE+]+)\)/.exec(transformAttr);
    const translateMatch = /translate\(([-\d.eE+]+)[, ]+([-\d.eE+]+)\)/.exec(transformAttr);
    const scale = (scaleMatch === null ? 1 : Number(scaleMatch[1])) * factor;
    const tx = (translateMatch === null ? 0 : Number(translateMatch[1]));
    const ty = (translateMatch === null ? 0 : Number(translateMatch[2]));
    if (!canAnimate()) {
      applyZoomTransform(zoomIdentity.translate(tx * factor, ty * factor).scale(scale));
    } else {
      svg.transition().duration(duration).call(
        zoomBehavior.transform,
        zoomIdentity.translate(tx * factor, ty * factor).scale(scale),
      );
    }
  }

  zoomInButton.on("click", () => {
    zoomBy(1.3);
  });
  zoomOutButton.on("click", () => {
    zoomBy(1 / 1.3);
  });
  fitButton.on("click", fitToView);
  svg.on("click", () => {
    if (selectedId !== null) {
      selectedId = null;
      applyNodeState(nodeLayer.selectAll<SVGGElement, PointNode>("g.kdv-node"));
      callbacks.onNodeSelect(null);
    }
  });

  return {
    render,
    fitToView,
  };
}

function flattenIds(node: LayoutNode): number[] {
  const ids = [node.id];
  for (const child of node.children) {
    ids.push(...flattenIds(child));
  }
  return ids;
}

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}
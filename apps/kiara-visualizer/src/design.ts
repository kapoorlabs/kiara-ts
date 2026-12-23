/**
 * Design tokens for the Kiara Data Visualizer.
 *
 * Style direction: `data-dense-dashboard` (BI/Analytics) from the
 * ui-ux-pro-max design system — light neutral surfaces with data-color
 * accents, Fira Code for machine data, Fira Sans for prose.
 */

export interface DesignTokens {
  readonly color: {
    readonly bg: string;
    readonly card: string;
    readonly primary: string;
    readonly secondary: string;
    readonly accent: string;
    readonly fg: string;
    readonly mutedFg: string;
    readonly muted: string;
    readonly border: string;
    readonly destructive: string;
    readonly success: string;
  };
  readonly fieldPalette: readonly string[];
  readonly font: {
    readonly body: string;
    readonly mono: string;
  };
  readonly radius: { readonly sm: string; readonly md: string; readonly lg: string };
  readonly shadow: { readonly popover: string };
}

export const designTokens: DesignTokens = {
  color: {
    bg: "#F8FAFC",
    card: "#FFFFFF",
    primary: "#1E40AF",
    secondary: "#3B82F6",
    accent: "#D97706",
    fg: "#1E3A8A",
    mutedFg: "#475569",
    muted: "#E9EEF6",
    border: "#DBEAFE",
    destructive: "#DC2626",
    success: "#15803D",
  },
  // Categorical scale for trie depth levels (one color per schema field).
  fieldPalette: ["#1E40AF", "#0F766E", "#B45309", "#6D28D9", "#BE185D", "#15803D", "#0E7490", "#A16207"],
  font: {
    body: '"Fira Sans", system-ui, -apple-system, sans-serif',
    mono: '"Fira Code", ui-monospace, SFMono-Regular, Menlo, monospace',
  },
  radius: { sm: "6px", md: "10px", lg: "14px" },
  shadow: { popover: "0 12px 32px rgba(15, 23, 42, 0.18)" },
};

export function fieldColor(depth: number): string {
  const palette = designTokens.fieldPalette;
  return palette[depth % palette.length] ?? designTokens.color.primary;
}

/** Push tokens into CSS custom properties so styles.css has one source of truth. */
export function applyDesignTokens(): void {
  const root = document.documentElement;
  const c = designTokens.color;
  const vars: Readonly<Record<string, string>> = {
    "--kdv-bg": c.bg,
    "--kdv-card": c.card,
    "--kdv-primary": c.primary,
    "--kdv-secondary": c.secondary,
    "--kdv-accent": c.accent,
    "--kdv-fg": c.fg,
    "--kdv-muted-fg": c.mutedFg,
    "--kdv-muted": c.muted,
    "--kdv-border": c.border,
    "--kdv-destructive": c.destructive,
    "--kdv-success": c.success,
    "--kdv-font-body": designTokens.font.body,
    "--kdv-font-mono": designTokens.font.mono,
    "--kdv-radius-sm": designTokens.radius.sm,
    "--kdv-radius-md": designTokens.radius.md,
    "--kdv-radius-lg": designTokens.radius.lg,
    "--kdv-shadow-popover": designTokens.shadow.popover,
  };
  for (const [name, value] of Object.entries(vars)) {
    root.style.setProperty(name, value);
  }
}
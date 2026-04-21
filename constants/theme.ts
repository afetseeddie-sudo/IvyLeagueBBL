// DESIGN SYSTEM
// Single source of truth for every colour, size, and space in the app.
// All screens import from here — never use raw hex or pixel values in components.

// ─── COLOURS ──────────────────────────────────────────────────────────────────

export const colors = {
  // ── Backgrounds ──────────────────────────────────────────────────────────────
  background: '#FFFFFF',     // Pure white screen background
  card:       '#F8F8F8',     // Slightly off-white — used for cards and input fields
  white:      '#FFFFFF',     // Explicit white for overlays, modal sheets
  offWhite:   '#F8F8F8',     // Alias kept for backward-compatibility

  // ── Text ─────────────────────────────────────────────────────────────────────
  primary:    '#0A0A0A',     // Near-black — headings, important text
  secondary:  '#6B6B6B',     // Mid-grey — secondary text, captions
  black:      '#0A0A0A',     // Alias for primary text
  darkGray:   '#6B6B6B',     // Alias for secondary text
  midGray:    '#9B9B9B',     // Placeholder text, tertiary labels
  lightGray:  '#E5E5E5',     // Borders, dividers, disabled backgrounds

  // ── Accent / Brand ────────────────────────────────────────────────────────────
  accent:     '#0066FF',     // Primary CTA — buttons, active states, links
  highlight:  '#0066FF',     // Alias kept for backward-compatibility

  // ── Status ────────────────────────────────────────────────────────────────────
  success:    '#16A34A',     // Green — completed, streak, positive
  green:      '#16A34A',     // Alias
  lightGreen: '#DCFCE7',     // Light green background chips
  warning:    '#D97706',     // Amber — caution, minimum threshold
  danger:     '#DC2626',     // Red — error, disabled gates, remove actions
  error:      '#DC2626',     // Alias

  // ── Water tracker ─────────────────────────────────────────────────────────────
  water:       '#BAE6FD',    // Empty glass
  waterFilled: '#0EA5E9',    // Filled glass
};

// ─── TYPOGRAPHY ───────────────────────────────────────────────────────────────

export const fontSize = {
  xs:      11,   // Labels, badges, tiny captions
  sm:      13,   // Captions, section headers, pills (13px spec)
  md:      15,   // Body text (15px spec)
  lg:      17,   // Sub-headings, card titles
  xl:      20,   // Screen sub-titles
  title:   22,   // Screen titles (22px spec)
  appName: 28,   // App name (28px spec)
  xxl:     26,   // Legacy — prefer title or appName
  display: 34,   // Large hero numbers
};

// ─── SPACING ──────────────────────────────────────────────────────────────────

export const spacing = {
  xs:     4,
  sm:     8,
  md:     16,
  lg:     24,
  xl:     32,
  xxl:    48,
  screen: 20,    // Standard horizontal screen padding (20px spec)
};

// ─── BORDER RADIUS ────────────────────────────────────────────────────────────

export const borderRadius = {
  sm:    6,
  md:    12,     // Spec calls for 12px on cards
  lg:    16,
  xl:    20,     // Bottom sheets
  round: 999,    // Pills / full circles
};

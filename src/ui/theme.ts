// Warm, toasted palette. One accent; green/red are reserved for money direction.
export const C = {
  bg: "#14110e",
  panel: "#1d1915",
  sel: "#2b241d",
  line: "#3a322a",
  text: "#e9dfd1",
  dim: "#8c8073",
  faint: "#5a5148",
  accent: "#e8a87c",
  income: "#8fcf9f",
  expense: "#e58e7f",
  transfer: "#7fb3d5",
  warn: "#e5c07b",
}

export function fit(s: string, w: number): string {
  if (w <= 0) return ""
  const chars = [...s]
  if (chars.length > w) return chars.slice(0, Math.max(0, w - 1)).join("") + "…"
  return s + " ".repeat(w - chars.length)
}

export function rfit(s: string, w: number): string {
  const len = [...s].length
  return len >= w ? s : " ".repeat(w - len) + s
}

/** Slice of `count` rows that keeps `index` visible, centred when possible. */
export function windowStart(count: number, index: number, max: number): number {
  if (count <= max) return 0
  return Math.max(0, Math.min(count - max, index - Math.floor(max / 2)))
}

export function bar(fraction: number, width: number): string {
  const eighths = Math.round(Math.max(0, Math.min(1, fraction)) * width * 8)
  const full = Math.floor(eighths / 8)
  const rest = eighths % 8
  return "█".repeat(full) + (rest ? " ▏▎▍▌▋▊▉"[rest] : "")
}

export interface ExportFile { name: string; bytes: Uint8Array; contentType: string; source?: boolean }
export interface ExportInput { name: string; text: string; json?: unknown }
export interface ExportFormat { id: string; read(input: ExportInput): ExportFile[] | undefined }
export const record = (v: unknown): Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {};
export const list = (v: unknown): unknown[] => Array.isArray(v) ? v : [];
export const str = (v: unknown): string => typeof v === "string" ? v : "";
export function file(name: string, text: string, contentType = "text/markdown"): ExportFile {
  return { name, bytes: new TextEncoder().encode(text.trim() + "\n"), contentType, source: true };
}
export function safeName(title: string): string {
  return title.replace(/[\u0000-\u001f\u007f/\\:*?"<>|]/g, " ").replace(/\s+/g, " ").trim().replace(/^\.+|[. ]+$/g, "").slice(0, 120) || "Untitled";
}
export function timestamp(value: unknown, micros = false): string {
  if (typeof value === "string") return value;
  if (typeof value !== "number" || !Number.isFinite(value)) return "";
  const date = new Date(value / (micros ? 1000 : 0.001));
  return Number.isFinite(date.getTime()) ? date.toISOString() : "";
}

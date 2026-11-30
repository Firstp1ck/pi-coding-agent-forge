/**
 * Private telemetry channel shared by the OMP task runner (parent) and the trusted task extension (child).
 * The parent spawns the task with fd 3 (child → parent frames) and fd 4 (parent → child acknowledgements)
 * and names the channel in OMP_TASK_CHANNEL_ENV as `v1:<nonce>:<output cap bytes>`.
 */

export const OMP_TASK_CHANNEL_ENV = "PI_WORKFLOW_OMP_TASK_CHANNEL";
/** How long the child waits for each acknowledgement before it treats the parent as lost. */
export const OMP_TASK_ACK_TIMEOUT_MS = 3000;
export const OMP_TASK_MAX_ACK_BYTES = 256;
/** Upper bound on all frames one task may send; a task that exceeds it fails closed. */
export const OMP_TASK_MAX_TOTAL_BYTES = 8 * 1024 * 1024;
// Up to 4096 error-message characters can also escape sixfold, besides 16 KiB of other metadata.
const FRAME_OVERHEAD_BYTES = 4096 * 6 + 16 * 1024;

export type OmpTaskAck = { nonce: string; seq: number; stop?: boolean };

export type OmpTaskUsage = {
  input: number | null;
  output: number | null;
  cacheRead: number | null;
  cacheWrite: number | null;
  totalTokens: number | null;
  cost: number | null;
};

export function frameLimitBytes(outputCapBytes: number): number {
  // JSON may encode one retained text byte as six ASCII bytes (for example NUL becomes \u0000).
  return Math.min(OMP_TASK_MAX_TOTAL_BYTES, outputCapBytes * 6 + FRAME_OVERHEAD_BYTES);
}

export function formatChannelSpec(nonce: string, outputCapBytes: number): string {
  return `v1:${nonce}:${outputCapBytes}`;
}

export function parseChannelSpec(raw: string | undefined): { nonce: string; outputCapBytes: number } | { error: string } {
  if (raw === undefined) return { error: "channel is not configured" };
  const match = /^v1:([0-9a-f]{32}):([1-9][0-9]{0,8})$/.exec(raw);
  if (!match) return { error: "channel configuration is invalid" };
  return { nonce: match[1], outputCapBytes: Number(match[2]) };
}

function finiteOrNull(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** Copies the usage fields the existing per-assistant formula reads; missing values stay null, never zero. */
export function usageFields(usage: any): OmpTaskUsage | null {
  if (!usage || typeof usage !== "object") return null;
  const cost = typeof usage.cost === "number" ? usage.cost : usage.cost?.total;
  return {
    input: finiteOrNull(usage.input),
    output: finiteOrNull(usage.output),
    cacheRead: finiteOrNull(usage.cacheRead),
    cacheWrite: finiteOrNull(usage.cacheWrite),
    totalTokens: finiteOrNull(usage.totalTokens),
    cost: finiteOrNull(cost),
  };
}

/** Assistant text with the same block selection as the Pi JSON path, cut to the parent's output cap. */
export function textFromAssistant(message: any, capBytes: number): string {
  const parts = Array.isArray(message?.content) ? message.content : [];
  const text: string[] = [];
  for (const part of parts) {
    if (part && typeof part === "object" && part.type === "text" && typeof part.text === "string" && part.text.trim()) text.push(part.text);
  }
  const joined = text.join("\n\n");
  if (Buffer.byteLength(joined) <= capBytes) return joined;
  return Buffer.from(joined).subarray(0, capBytes).toString().replace(/�$/, "");
}

/**
 * Shared decimal file size formatter (1 GB = 1000 MB, 1 MB = 1,000,000 bytes).
 * - Below 1000 MB: 1 decimal place (e.g. "42.7 MB")
 * - At or above 1000 MB: 2 decimal places, TRUNCATED rather than rounded
 *   (e.g. 1635.3 MB -> "1.63 GB", never "1.64 GB")
 * - Never includes a tilde (~) prefix.
 */
export function formatFileSizeFromMb(megabytes: number): string {
  const safeMb = Number.isFinite(megabytes) ? Math.max(0, megabytes) : 0;
  if (safeMb >= 1000) {
    const gb = safeMb / 1000;
    const truncatedGb = Math.floor(gb * 100 + 1e-9) / 100;
    return `${truncatedGb.toFixed(2)} GB`;
  }
  return `${safeMb.toFixed(1)} MB`;
}

export function formatFileSizeFromBytes(bytes: number): string {
  const safeBytes = Number.isFinite(bytes) ? Math.max(0, bytes) : 0;
  return formatFileSizeFromMb(safeBytes / 1_000_000);
}

import { policy } from "../policy";

/** Points per 100 square metres, 2 decimals (R4). A sentence when a number is missing, zero or negative; points may be 0. */
export function fabricScore(points: number, lengthM: number, widthCm: number): { score: number } | { error: string } {
  if (!Number.isFinite(points) || points < 0) return { error: "Enter the points, 0 or more." };
  if (!Number.isFinite(lengthM) || lengthM <= 0) return { error: "Enter a length above 0." };
  if (!Number.isFinite(widthCm) || widthCm <= 0) return { error: "Enter a width above 0." };
  // points × 100 ÷ (length × width in m); width in cm moves the other 100 up
  return { score: Math.round((points * 1_000_000) / (lengthM * widthCm)) / 100 };
}

/** Whether a saved check is over the limit in force now; exactly on it is fine. No check is never over (R5). */
export function overFabricLimit(check: { score: number } | undefined): boolean {
  return !!check && check.score > policy("quality.fabricPointsLimit");
}

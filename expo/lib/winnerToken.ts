import * as Crypto from 'expo-crypto';

export const WINNER_WINDOW_MS = 30000;

export const currentWinnerWindow = (now: number = Date.now()): number => Math.floor(now / WINNER_WINDOW_MS);

/** Short-lived proof of the ticket's secret code; the code itself never leaves the device. */
export async function winnerToken(code: string, userId: string, eventId: string, windowIndex: number): Promise<string> {
  const hex = await Crypto.digestStringAsync(
    Crypto.CryptoDigestAlgorithm.SHA256,
    `${code.toUpperCase()}|${userId}|${eventId}|${windowIndex}`,
  );
  return hex.slice(0, 16);
}

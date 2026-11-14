/** The first prompt from the home page waits here while OutDeck Design opens.
 * The agent panel reads it once, removes it, and sends it as the first message. */
export const FIRST_MESSAGE_KEY = (designId: string) => `outdeck:first-message:${designId}`;
export function takeFirstMessage(designId: string): string | null {
  try {
    const key = FIRST_MESSAGE_KEY(designId), value = sessionStorage.getItem(key);
    if (value !== null) sessionStorage.removeItem(key);
    return value?.trim() || null;
  } catch { return null; }
}

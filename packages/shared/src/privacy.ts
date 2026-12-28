/** Limits of the club's own wording on the privacy page (spec 005 FR-538). */
export const PRIVACY_CONTACT_MAX = 200;
export const PRIVACY_LEGAL_BASIS_MAX = 1000;

/** One paragraph of plain text: trimmed, not empty, no line breaks or control characters; else null. */
export function parseNoticeText(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  return text && text.length <= max && !/\p{Cc}/u.test(text) ? text : null;
}

/**
 * Cloudflare Web Analytics (ADR-0030), only for installations with the setting
 * `analytics.cloudflareToken`. Loads Cloudflare's beacon once; it follows in-app navigation by itself.
 */
const BEACON = 'https://static.cloudflareinsights.com/beacon.min.js';

export function startAnalytics(token: string | null | undefined): void {
  if (!token || document.querySelector('script[data-cf-beacon]')) return;
  const s = document.createElement('script');
  s.type = 'module';
  s.src = BEACON;
  s.setAttribute('data-cf-beacon', JSON.stringify({ token }));
  document.body.append(s);
}

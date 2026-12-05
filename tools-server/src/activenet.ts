export type SeatsWord = 'plenty of room' | 'a few spots left' | 'full' | 'check the page';

export type ActiveNetDetail = {
  space_status: string;
  centers: Array<Record<string, unknown>>;
  facilities: Array<Record<string, unknown>>;
};

export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

const BASE = 'https://anc.ca.apm.activecommunities.com';

export function parseRegisterUrl(url: string): { org: string; id: string } | null {
  const m = url.match(/^https:\/\/anc\.ca\.apm\.activecommunities\.com\/([a-z0-9_-]+)\/activity\/search\/detail\/(\d+)/i);
  return m ? { org: m[1], id: m[2] } : null;
}

export function detailUrl(org: string, id: string): string {
  return `${BASE}/${encodeURIComponent(org)}/rest/activity/detail/${encodeURIComponent(id)}?locale=en-US`;
}

export async function fetchDetail(registerUrl: string, fetchImpl: FetchLike, timeoutMs = 8000): Promise<ActiveNetDetail> {
  const ref = parseRegisterUrl(registerUrl);
  if (!ref) throw new Error('unrecognised register_url');
  const res = await fetchImpl(detailUrl(ref.org, ref.id), {
    headers: { accept: 'application/json' },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`ActiveNet HTTP ${res.status}`);
  const json = (await res.json()) as { body?: { detail?: Partial<ActiveNetDetail> } };
  const detail = json?.body?.detail;
  if (!detail || typeof detail.space_status !== 'string') throw new Error('ActiveNet detail missing space_status');
  return {
    space_status: detail.space_status,
    centers: Array.isArray(detail.centers) ? detail.centers : [],
    facilities: Array.isArray(detail.facilities) ? detail.facilities : [],
  };
}

/** Turns ActiveNet's free-text status into a seat word. Only the number is read; the text itself is never passed on. */
export function seatsWordFromStatus(status: string): SeatsWord {
  const s = status.trim().toLowerCase();
  if (/^(full|waitlist|wait list|closed)\b/.test(s)) return 'full';
  const m = s.match(/^(\d+)\s+openings?\b/);
  if (!m) return 'check the page';
  const open = Number(m[1]);
  if (open <= 0) return 'full';
  return open > 8 ? 'plenty of room' : 'a few spots left';
}

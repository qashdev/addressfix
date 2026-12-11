// Geocoding relay: the Render API calls this (Vercel's network reaches Photon; Render's doesn't).
// GET /api/photon/api?q=...&limit=5&lang=en  ->  https://photon.komoot.io/api/?...
export const dynamic = 'force-dynamic';

export async function GET(req) {
  const src = new URL(req.url).searchParams;
  const q = (src.get('q') || '').slice(0, 300);
  if (!q) return Response.json({ features: [] });
  const params = new URLSearchParams({
    q,
    limit: String(Math.min(Number(src.get('limit')) || 5, 10)),
    lang: src.get('lang') || 'en',
  });
  const res = await fetch(`https://photon.komoot.io/api/?${params}`, {
    headers: { 'User-Agent': 'AddressFix/1.0 (hackathon demo)' },
    next: { revalidate: 86400 },
  });
  const body = await res.text();
  return new Response(body, {
    status: res.status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 's-maxage=86400' },
  });
}

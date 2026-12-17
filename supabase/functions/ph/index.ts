// supabase/functions/ph/index.ts
// Public search proxy for Pulse. Deploy with verify_jwt=false.

const UPSTREAM = "https://www.pornhub.com/webmasters/search";
const ALLOWED_SORTS = ["newest", "mostviewed", "top rated", "featured"];

const CORS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "apikey, authorization, x-client-info, content-type",
  "Access-Control-Max-Age": "86400",
};

const json = (body: unknown, status = 200, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", ...CORS, ...extra },
  });

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (req.method !== "GET") return json({ error: "method_not_allowed" }, 405);

  const p = new URL(req.url).searchParams;
  const q = (p.get("q") ?? "").trim().slice(0, 60);
  const sortParam = (p.get("sort") ?? "newest").toLowerCase();
  const ordering = ALLOWED_SORTS.includes(sortParam) ? sortParam : "newest";
  const page = Math.min(Math.max(Number(p.get("page")) || 1, 1), 10);

  const target = new URL(UPSTREAM);
  target.searchParams.set("search", q);
  target.searchParams.set("ordering", ordering);
  target.searchParams.set("page", String(page));

  let upstream: Response;
  try {
    upstream = await fetch(target, {
      headers: {
        "User-Agent": "Mozilla/5.0 (compatible; PulseBot/1.0)",
        "Accept": "application/json",
      },
    });
  } catch {
    return json({ error: "upstream_unreachable" }, 502);
  }
  if (!upstream.ok) return json({ error: "upstream_status", status: upstream.status }, 502);

  let raw: any;
  try {
    raw = await upstream.json();
  } catch {
    return json({ error: "bad_upstream_json" }, 502);
  }

  const videos = (raw?.videos ?? []).map((v: any) => {
    const candidates = [
      v.thumb,
      v.default_thumb,
      ...(Array.isArray(v.thumbs) ? v.thumbs.map((item: any) => typeof item === "string" ? item : item?.src ?? item?.url ?? item?.thumb) : []),
    ].filter((value: any) => typeof value === "string" && /^https?:\\/\\//i.test(value));
    return {
      id: v.video_id,
      title: v.title ?? "",
      thumb: candidates[0] ?? "",
      thumbs: [...new Set(candidates)].slice(0, 5),
      duration: v.duration ?? "",
      views: v.views ?? 0,
      rating: v.rating ?? 0,
      date: v.publish_date ?? "",
      tags: (v.tags ?? []).map((t: any) => t.tag_name).filter(Boolean).slice(0, 12),
    };
  }).filter((v: any) => v.id);

  return json({ videos, page, ordering }, 200, {
    "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
    "Pragma": "no-cache",
  });
});

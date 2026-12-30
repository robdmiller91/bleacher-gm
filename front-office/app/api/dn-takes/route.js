import { dnProfileUrl, parseTakes } from "@/lib/dynastyNerds";

export const maxDuration = 20;

// A prospect's Dynasty Nerds write-ups, read from his profile page when someone opens him and
// cached for HOURS, so each page is fetched at most a few times a day.
const HOURS = 12;
const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36";

export async function GET(req) {
  const slug = new URL(req.url).searchParams.get("slug") || "";
  if (!/^[a-z0-9-]{2,80}$/.test(slug)) return Response.json({ error: "bad slug" }, { status: 400 });
  const url = dnProfileUrl(slug);
  let takes = [];
  let ok = false;
  try {
    const res = await fetch(url, { next: { revalidate: HOURS * 3600 }, headers: { "User-Agent": UA, Accept: "text/html" } });
    ok = res.ok;
    if (ok) takes = parseTakes(await res.text());
  } catch {
    ok = false;
  }
  return Response.json(
    { url, found: ok, takes },
    { headers: { "Cache-Control": `public, s-maxage=${HOURS * 3600}, stale-while-revalidate=86400` } },
  );
}

// /api/fetch.js  (Vercel Edge Function)
export const config = { runtime: "edge" };

export default async function handler(req) {
  const { searchParams } = new URL(req.url);
  const target = searchParams.get("url");

  if (!target || !/^https?:\/\/chatgpt\.com\/share\//.test(target)) {
    return new Response("invalid or missing ChatGPT share url", { status: 400 });
  }

  try {
    const res = await fetch(target, {
      // Edge에서 바로 프록시. 쿠키/인증 없이 공개 페이지 접근.
      headers: {
        "user-agent": "Mozilla/5.0 (GEO-Collector; +https://example.org)",
        "accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8"
      },
      redirect: "follow"
    });
    if (!res.ok) {
      return new Response(`upstream error ${res.status}`, { status: 502 });
    }
    const html = await res.text();
    return new Response(html, {
      status: 200,
      headers: {
        "content-type": "text/html; charset=utf-8",
        // 브라우저에서 읽을 수 있도록 CORS 허용(필요시 도메인 제한)
        "access-control-allow-origin": "*",
        "cache-control": "no-store"
      }
    });
  } catch (e) {
    return new Response("fetch failed", { status: 500 });
  }
}

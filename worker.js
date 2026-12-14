// Cloudflare Worker (worker.js) — Proxies /api/jsonbin to api.jsonbin.io (bypasses browser CORS)
const DEFAULT_BIN_ID = "6b1c21359ae09061bba805e0";
const DEFAULT_MASTER_KEY = "$2a$10$NzZDOnGazQP9wYS/8Ir07.FGDy4/ziGHvG1LdNaUmLxqXfIurbdKe";
const DEFAULT_ACCESS_KEY = "$2a$10$pJpTkGoKuFvyo7LHGxEaMu9.151JntKiRM49tvEZs2a8Fkx54qfqm";

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/api/jsonbin") {
      const cors = {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "GET, PUT, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type, X-Master-Key, X-Access-Key"
      };

      if (request.method === "OPTIONS") {
        return new Response(null, { status: 204, headers: cors });
      }
      if (request.method !== "GET" && request.method !== "PUT" && request.method !== "HEAD") {
        return new Response(JSON.stringify({ message: "Method not allowed" }), {
          status: 405,
          headers: { "Content-Type": "application/json", ...cors }
        });
      }

      const binId = url.searchParams.get("binId") || env?.JSONBIN_BIN_ID || DEFAULT_BIN_ID;
      const masterKey = request.headers.get("X-Master-Key") || env?.JSONBIN_MASTER_KEY || DEFAULT_MASTER_KEY;
      const accessKey = request.headers.get("X-Access-Key") || env?.JSONBIN_ACCESS_KEY || DEFAULT_ACCESS_KEY;

      const targetUrl =
        request.method === "GET" || request.method === "HEAD"
          ? `https://api.jsonbin.io/v3/b/${binId}/latest`
          : `https://api.jsonbin.io/v3/b/${binId}`;

      const headers = { "Content-Type": "application/json" };
      if (masterKey) headers["X-Master-Key"] = masterKey;
      if (accessKey) headers["X-Access-Key"] = accessKey;

      const init = { method: request.method, headers };
      if (request.method !== "GET" && request.method !== "HEAD") {
        init.body = await request.text();
      }

      const upstream = await fetch(targetUrl, init);
      const body = await upstream.text();

      return new Response(body, {
        status: upstream.status,
        headers: {
          "Content-Type": "application/json",
          "Cache-Control": "no-store",
          ...cors
        }
      });
    }

    // Serve static assets (index.html, styles.css, app.js)
    if (env?.ASSETS) return env.ASSETS.fetch(request);
    return new Response("Not found", { status: 404 });
  }
};

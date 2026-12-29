// Next loads .env.local before this file. The phone-testing addresses may also load the dev server.
const hosts = [process.env.SHARE_ORIGIN, ...(process.env.ALLOWED_ORIGINS || "").split(",")]
  .map((o) => URL.parse(o?.trim() || "")?.hostname)
  .filter(Boolean);

// Friends load photos and videos through the relay, when there is one (relay/worker.js).
const relay = URL.parse(process.env.RELAY_URL || "")?.origin || "";

// What a page may load: our own files, and photo uploads to Google. Nothing from anywhere else, even if bad text ever got into a page.
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'${process.env.NODE_ENV === "development" ? " 'unsafe-eval'" : ""}`, // wasm: opens HEIC photos
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' blob: data:",
  `media-src 'self' blob: ${relay}`,
  `connect-src 'self' https://www.googleapis.com ${relay}`,
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  images: { unoptimized: true }, // photos come from our proxy; the image optimizer stays off
  // The link picture reads these while it draws. Some hosts only upload files that are named here.
  outputFileTracingIncludes: { "/t/*/opengraph-image": ["./src/app/fonts/*.woff", "./public/art/ticket-*.svg"] },
  allowedDevOrigins: hosts,
  poweredByHeader: false,
  headers: async () => [
    {
      source: "/:path*",
      headers: [
        { key: "Strict-Transport-Security", value: "max-age=31536000" },
        { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
        { key: "X-Frame-Options", value: "DENY" }, // no other site can show our buttons inside a hidden frame
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "Referrer-Policy", value: "same-origin" }, // invite links never leak to other sites
      ],
    },
    // Pages only: files from guests carry their own, stricter rule (thumbs.js).
    { source: "/((?!api/).*)", headers: [{ key: "Content-Security-Policy", value: csp }] },
    // Drawings and sample photos hardly ever change. A day in the browser, and a month while it checks for a new one.
    { source: "/:dir(art|photos|crew)/:file", headers: [{ key: "Cache-Control", value: "public, max-age=86400, stale-while-revalidate=2592000" }] },
  ],
};

export default nextConfig;

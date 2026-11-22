/** @type {import('next').NextConfig} */
const nextConfig = {
  // tools/dashboard-shots builds into its own folder so it never touches the dev/Vercel build output
  distDir: process.env.NEXT_DIST_DIR || ".next",
  reactStrictMode: true,
  poweredByHeader: false,
  // /backend-tester/ (public/backend-tester) calls the kiosk Machine API through this relay, because that API sends no CORS headers.
  // The page signs every request in the browser, so no secret passes through here; the backend rejects anything unsigned.
  async rewrites() {
    return [{ source: "/api/machine/v1/:path*", destination: "https://backend-nirmalah.web.id/machine/v1/:path*" }];
  },
};
export default nextConfig;

/** @type {import('next').NextConfig} */
const nextConfig = {
  // Explicitly allowlists this var for inlining into the browser bundle,
  // so it works without the NEXT_PUBLIC_ prefix. Still a build-time value —
  // changing it in Vercel still requires a redeploy, same as NEXT_PUBLIC_*.
  env: {
    SIGNALING_URL: process.env.SIGNALING_URL,
  },
};

export default nextConfig;

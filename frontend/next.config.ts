import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  devIndicators: false,
  output: process.env.AXIOM_STANDALONE ? "standalone" : undefined,
};

export default nextConfig;

import type { NextConfig } from "next";

// Single Next.js config. There used to be a next.config.js next to this file;
// Next.js loads the .js file first, so none of the settings below (security
// headers, images, Electron export) were applied. The .js file's browser
// polyfills are merged into the webpack section here.

// Content-Security-Policy is sent as Report-Only for now: it has never been
// enforced, and the app loads Google Maps and avatar images from other sites.
// Check the browser console for violations, then switch the header name to
// 'Content-Security-Policy' once nothing legitimate is reported.
const contentSecurityPolicy = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-eval' 'unsafe-inline' https://*.supabase.co https://maps.googleapis.com https://maps.gstatic.com",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' data: https://fonts.gstatic.com",
  "img-src 'self' data: https: blob:",
  "connect-src 'self' https://*.supabase.co wss://*.supabase.co https://maps.googleapis.com",
  "frame-src 'none'",
  "frame-ancestors 'none'",
].join('; ');

const nextConfig: NextConfig = {
  // Enable static optimization where possible - but use export for electron
  output: process.env.BUILD_TARGET === 'electron' ? 'export' : 'standalone',

  // Add trailing slash for electron builds
  trailingSlash: process.env.BUILD_TARGET === 'electron',

  // Use 'out' directory for electron builds
  distDir: process.env.BUILD_TARGET === 'electron' ? 'out' : '.next',

  // Type errors fail the build (the codebase typechecks cleanly). ESLint still has
  // many old errors, so it does not block builds yet.
  typescript: {
    ignoreBuildErrors: false,
  },
  eslint: {
    ignoreDuringBuilds: true,
  },

  // Optimize images
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: '**.supabase.co',
      },
    ],
    unoptimized: process.env.BUILD_TARGET === 'electron',
  },

  // Enable experimental features for better performance
  experimental: {
    optimizePackageImports: ['lucide-react', '@radix-ui/react-icons'],
  },

  // Environment variables that should be available in the browser
  env: {
    CUSTOM_KEY: process.env.CUSTOM_KEY,
  },

  webpack: (config, { isServer, webpack }) => {
    if (!isServer) {
      // Node built-ins are not available in the browser; some shared modules
      // import them, so stub or polyfill them for client bundles.
      config.resolve.fallback = {
        ...config.resolve.fallback,
        fs: false,
        net: false,
        tls: false,
        crypto: false,
        stream: false,
        http: false,
        https: false,
        zlib: false,
        path: false,
        os: false,
        http2: false,
        child_process: false,
        process: require.resolve('process/browser'),
        buffer: require.resolve('buffer/'),
        util: require.resolve('util/'),
        assert: require.resolve('assert/'),
        url: require.resolve('url/'),
      };

      config.plugins.push(
        new webpack.ProvidePlugin({
          process: 'process/browser',
          Buffer: ['buffer', 'Buffer'],
        })
      );
    }

    // Handle Electron-specific modules
    if (process.env.BUILD_TARGET === 'electron') {
      config.externals = config.externals || []
      if (!isServer) {
        config.externals.push({
          'active-win': 'commonjs active-win',
          'screenshot-desktop': 'commonjs screenshot-desktop',
          'iohook': 'commonjs iohook',
          'electron-store': 'commonjs electron-store'
        })
      }
    }

    return config;
  },

  // Headers for security
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: [
          {
            key: 'X-Frame-Options',
            value: 'DENY',
          },
          {
            key: 'X-Content-Type-Options',
            value: 'nosniff',
          },
          {
            key: 'Referrer-Policy',
            value: 'origin-when-cross-origin',
          },
          {
            // Attendance check-in uses the browser's location, so geolocation stays allowed for this site.
            key: 'Permissions-Policy',
            value: 'camera=(), microphone=(), geolocation=(self)',
          },
          {
            key: 'Content-Security-Policy-Report-Only',
            value: contentSecurityPolicy,
          },
          // HSTS - only in production with HTTPS
          ...(process.env.NODE_ENV === 'production' ? [{
            key: 'Strict-Transport-Security',
            value: 'max-age=31536000; includeSubDomains',
          }] : []),
        ],
      },
      // API routes get additional headers
      {
        source: '/api/:path*',
        headers: [
          {
            key: 'X-Robots-Tag',
            value: 'noindex, nofollow',
          },
        ],
      },
    ];
  },
};

export default nextConfig;

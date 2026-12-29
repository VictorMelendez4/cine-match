import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { loadEnv, type Plugin } from "vite";
import { defineConfig } from "vitest/config";

function resolveSupabaseOrigin(raw: string | undefined): string {
  const cleaned = (raw ?? "").trim();
  if (!cleaned || cleaned.includes("*")) return "";
  try {
    const parsed = new URL(cleaned);
    if (parsed.protocol !== "https:" || parsed.username || parsed.password) return "";
    return parsed.origin;
  } catch {
    return "";
  }
}

function buildProductionCsp(supabaseUrl: string | undefined): string {
  const supabaseOrigin = resolveSupabaseOrigin(supabaseUrl);
  const connectSrc = supabaseOrigin
    ? `connect-src 'self' ws: wss: ${supabaseOrigin}`
    : "connect-src 'self' ws: wss:";

  return [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' https://fonts.googleapis.com",
    "style-src-elem 'self' https://fonts.googleapis.com",
    "style-src-attr 'unsafe-inline'",
    "font-src 'self' https://fonts.gstatic.com",
    "img-src 'self' data: https://image.tmdb.org https://static.tvmaze.com https://m.media-amazon.com",
    connectSrc,
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join("; ");
}

const SHARED_SECURITY_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
};

function productionCspPlugin(productionCsp: string): Plugin {
  return {
    name: "sala-production-csp",
    apply: "build",
    transformIndexHtml() {
      return [
        {
          tag: "meta",
          attrs: {
            "http-equiv": "Content-Security-Policy",
            content: productionCsp,
          },
          injectTo: "head-prepend",
        },
      ];
    },
  };
}

const API_TARGET = process.env.VITE_API_PROXY_TARGET || "http://127.0.0.1:8000";

const API_PROXY = {
  "/api": {
    target: API_TARGET,
    changeOrigin: true,
    ws: true,
  },
  "/health": {
    target: API_TARGET,
    changeOrigin: true,
  },
};

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  const productionCsp = buildProductionCsp(env.VITE_SUPABASE_URL || process.env.VITE_SUPABASE_URL);
  const previewCsp = `${productionCsp}; frame-ancestors 'none'`;

  return {
    plugins: [react(), tailwindcss(), productionCspPlugin(productionCsp)],
    server: {
      port: 5173,
      allowedHosts: [".ngrok-free.app", ".ngrok-free.dev", ".ngrok.app"],
      headers: SHARED_SECURITY_HEADERS,
      proxy: API_PROXY,
    },
    preview: {
      port: 4173,
      allowedHosts: [".ngrok-free.app", ".ngrok-free.dev", ".ngrok.app"],
      headers: {
        ...SHARED_SECURITY_HEADERS,
        "Content-Security-Policy": previewCsp,
      },
      proxy: API_PROXY,
    },
    build: {
      rollupOptions: {
        output: {
          manualChunks: {
            "react-vendor": ["react", "react-dom"],
            icons: ["lucide-react"],
            qrcode: ["qrcode"],
            supabase: ["@supabase/supabase-js"],
          },
        },
      },
    },
    test: {
      environment: "jsdom",
      globals: true,
      setupFiles: "./tests/setup.ts",
    },
  };
});

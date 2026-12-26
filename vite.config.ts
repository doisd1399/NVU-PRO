import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import fs from "node:fs";
import path from "path";
import { defineConfig, type Plugin } from "vite";
import { qaEmulatorCspPlugin } from "./scripts/lib/qaEmulatorCsp";
import { firestoreViewMemoPlugin } from "./scripts/lib/firestoreViewMemo";
import { workspaceFrameScope } from "./src/lib/workspaceFrameScope";

// Preview-only diagnostic: Vite's standard manifest identifies chunks, not
// every source module that Rollup may have merged into a shared chunk.
function visualModuleManifest(): Plugin {
  return {
    name: "nvu-visual-module-manifest",
    apply: "build",
    enforce: "post",
    generateBundle(_options, bundle) {
      const modules: Record<string, string[]> = {};
      for (const output of Object.values(bundle)) {
        if (output.type !== "chunk") continue;
        for (const id of Object.keys(output.modules)) {
          const relative = path.relative(__dirname, id.split("?")[0]).split(path.sep).join("/");
          if (!relative.startsWith("src/")) continue;
          const files = modules[relative] ??= [];
          if (!files.includes(output.fileName)) files.push(output.fileName);
        }
      }
      this.emitFile({ type: "asset", fileName: ".vite/nvu-visual-modules.json", source: JSON.stringify(modules, null, 2) });
    },
  };
}

export default defineConfig(() => {
  const packageJson = JSON.parse(fs.readFileSync(path.resolve(__dirname, "package.json"), "utf8"));
  const runtimeRevision = String(packageJson.gtoWebRuntimeRevision || "").trim();
  const otaManifestUrl = String(
    process.env.VITE_NVU_OTA_MANIFEST_URL || packageJson.otaManifestUrl || "",
  ).trim();
  const otaEnabled =
    String(
      process.env.VITE_NVU_SELF_HOSTED_OTA_ENABLE ||
        packageJson.selfHostedOtaEnabled ||
        false,
    ).trim().toLowerCase() === "true";
  const otaEmbeddedBundleId = String(
    process.env.VITE_NVU_EMBEDDED_BUNDLE_ID || "",
  ).trim();
  const injectedPort = Number.parseInt(process.env.PORT || "", 10);
  const runtimePort =
    Number.isFinite(injectedPort) && injectedPort > 0 ? injectedPort : 3000;

  return {
    define: {
      "import.meta.env.VITE_NVU_RUNTIME_REVISION": JSON.stringify(runtimeRevision),
      "import.meta.env.VITE_NVU_SELF_HOSTED_OTA_ENABLE": JSON.stringify(otaEnabled),
      "import.meta.env.VITE_NVU_OTA_MANIFEST_URL": JSON.stringify(otaManifestUrl),
      "import.meta.env.VITE_NVU_EMBEDDED_BUNDLE_ID": JSON.stringify(otaEmbeddedBundleId),
    },
    plugins: [firestoreViewMemoPlugin(), react(), tailwindcss(), qaEmulatorCspPlugin(), ...(process.env.NVU_VISUAL_MANIFEST === "1" ? [visualModuleManifest()] : [])],
    // As regras de CSS que dependem da moldura do layout valem pela moldura da própria página (arraste lateral sem salto).
    css: { postcss: { plugins: [workspaceFrameScope()] } },
    resolve: {
      alias: [
        { find: "@", replacement: path.resolve(__dirname, ".") },
        // Gravações e envios passam pelo ícone de "carregando" (src/lib/activity.ts); o resto do SDK é reexportado igual.
        { find: /^firebase\/firestore$/, replacement: path.resolve(__dirname, "src/lib/firestoreTracked.ts") },
        { find: /^firebase\/storage$/, replacement: path.resolve(__dirname, "src/lib/storageTracked.ts") },
      ],
    },
    optimizeDeps: {
      include: [
        "react",
        "react-dom/client",
        "react-router-dom",
        "firebase/app",
        "firebase/auth",
        "@firebase/firestore",
        "@firebase/storage",
        "lucide-react",
      ],
    },
    build: {
      outDir: "dist",
      target: "es2022",
      minify: "esbuild",
      sourcemap: false,
      reportCompressedSize: true,
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (id.includes("node_modules")) {
              if (id.includes("lucide-react")) return "vendor-icons";
              if (id.includes("tesseract.js")) return "vendor-tesseract";
              if (id.includes("motion") || id.includes("framer-motion")) return "vendor-motion";
              return "vendor";
            }
          },
        },
      },
    },
    server: {
      host: "0.0.0.0",
      port: runtimePort,
      warmup: {
        clientFiles: [
          "./src/main.tsx",
          "./src/App.tsx",
          "./src/pages/Portal.tsx",
          "./src/pages/Login.tsx",
          "./src/pages/SelectProfile.tsx",
        ],
      },
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== "true",
    },
    preview: {
      host: "0.0.0.0",
      port: runtimePort,
    },
  };
});

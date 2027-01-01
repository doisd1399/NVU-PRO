import { build } from "esbuild";

/** `import X from "./x?worker&inline"`, do Vite, nos testes que montam as páginas com o esbuild: a mesma linha separada, embutida. */
export const viteWorker = { name: "vite-worker", setup(b) {
  b.onResolve({ filter: /\?worker&inline$/ }, async ({ path, resolveDir, importer, kind }) => ({ path: (await b.resolve(path.replace(/\?.*$/, ""), { resolveDir, importer, kind })).path, namespace: "vite-worker" }));
  b.onLoad({ filter: /.*/, namespace: "vite-worker" }, async ({ path }) => {
    const { outputFiles } = await build({ entryPoints: [path], bundle: true, write: false, format: "iife", minify: true });
    return { loader: "js", contents: `const code=${JSON.stringify(outputFiles[0].text)};export default function(){return new Worker(URL.createObjectURL(new Blob([code],{type:"text/javascript"})));}` };
  });
} };

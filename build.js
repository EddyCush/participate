import { build, context } from "esbuild";
import { cpSync, mkdirSync } from "node:fs";

const opts = {
  entryPoints: ["client/main.jsx"],
  bundle: true,
  outfile: "dist/app.js",
  jsx: "automatic",
  minify: !process.argv.includes("--watch"),
  sourcemap: process.argv.includes("--watch"),
  target: "es2020",
  external: ["https://*"], // livekit-client is loaded from a pinned CDN URL at runtime
  define: { "process.env.NODE_ENV": '"production"' },
};

mkdirSync("dist", { recursive: true });
cpSync("client/index.html", "dist/index.html");
cpSync("client/styles.css", "dist/styles.css");
cpSync("client/manifest.webmanifest", "dist/manifest.webmanifest");
cpSync("client/icon.svg", "dist/icon.svg");
cpSync("client/logo.svg", "dist/logo.svg");
cpSync("client/media", "dist/media", { recursive: true });

if (process.argv.includes("--watch")) {
  const ctx = await context(opts);
  await ctx.watch();
  console.log("watching client/ ...");
} else {
  await build(opts);
  console.log("built dist/");
}

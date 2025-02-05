import { defineConfig } from "tsup";

export default defineConfig({
    entry: ["src/index.ts"],
    outDir: "dist",
    dts: true,
    sourcemap: true,
    clean: true,
    format: ["esm"], // Ensure you're targeting CommonJS
    external: [
        "@elizaos/core",
        /^@elizaos\/.*/,
        "dotenv", // Externalize dotenv to prevent bundling
        "fs", // Externalize fs to use Node.js built-in module
        "path", // Externalize other built-ins if necessary
        "@reflink/reflink",
        "@node-llama-cpp",
        "https",
        "http",
        "agentkeepalive",
        "whatwg-url",
        "punycode",
        // Add other modules you want to externalize
    ],
    noExternal: ["rss-parser", "openai"],
    esbuildOptions(options) {
        options.bundle = true;
        options.platform = "node";
    },
});

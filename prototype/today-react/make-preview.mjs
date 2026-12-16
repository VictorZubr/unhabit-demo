import { readFile, writeFile } from "node:fs/promises";

const entries = {
  today: ["./dist/", "index.html", "unhabit-today.html"],
  "habit-form": ["./dist/habit-form/", "habit-form.html", "unhabit-habit-form.html"],
};
const entry = entries[process.argv[2]];
if (!entry) throw new Error("Specify today or habit-form.");

const [directory, input, output] = entry;
const dist = new URL(directory, import.meta.url);
const html = await readFile(new URL(input, dist), "utf8");

const scriptTag = /<script type="module"[^>]+src="\/([^"]+)"><\/script>/;
const styleTag = /<link rel="stylesheet"[^>]+href="\/([^"]+)">/;
const scriptAsset = html.match(scriptTag)?.[1];
const styleAsset = html.match(styleTag)?.[1];

if (!scriptAsset || !styleAsset) {
  throw new Error("The build must have one JavaScript entry and one stylesheet.");
}

const [script, css, licenses] = await Promise.all([
  readFile(new URL(scriptAsset, dist), "utf8"),
  readFile(new URL(styleAsset, dist), "utf8"),
  readFile(new URL(".vite/license.md", dist), "utf8"),
]);

const preview = html
  .replace(scriptTag, () => `<script type="module">${script.replace(/<\/script/gi, "<\\/script")}</script>`)
  .replace(styleTag, () => `<style>${css}</style>`)
  .replace("</html>", () => `<!-- Bundled dependency licenses\n${licenses.replaceAll("-->", "--&gt;")}\n-->\n</html>`);

await writeFile(new URL(`./dist/${output}`, import.meta.url), preview);

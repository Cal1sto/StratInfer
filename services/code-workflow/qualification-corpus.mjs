import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

const input = field => ({ "@": "input." + field });
const ref = path => ({ "@": String(path) });
const step = (op, args) => [op, args];
const branch = (op, args, when, delay) => [op, args, when, delay];
const run = (steps, projection) => ({ s: steps, ...(projection === undefined ? {} : { o: projection }) });
const id = index => String(index).padStart(2, "0");
const utc = index => `2030-01-01T08:${id(index)}:00Z`;
const mediaHeader = index => {
  const picture = Buffer.alloc(33);
  Buffer.from("89504e470d0a1a0a0000000d49484452", "hex").copy(picture);
  picture.writeUInt32BE(640 + index, 16);
  picture.writeUInt32BE(480 + index, 20);
  picture[24] = 8;
  const dataSize = 16000 + index * 160, sound = Buffer.alloc(44 + dataSize);
  sound.write("RIFF", 0); sound.writeUInt32LE(sound.length - 8, 4); sound.write("WAVEfmt ", 8);
  sound.writeUInt32LE(16, 16); sound.writeUInt16LE(1, 20); sound.writeUInt16LE(1, 22);
  sound.writeUInt32LE(8000, 24); sound.writeUInt32LE(16000, 28); sound.writeUInt16LE(16, 34);
  sound.write("data", 36); sound.writeUInt32LE(dataSize, 40);
  return { picture, sound };
};

const definitions = [
  ["csv-statistics", ["Parse the CSV supplied as csv and return full descriptive statistics for column latency.",
    "À partir de csv, donne le résultat statistique complet de la colonne latency."], fixture => ({
    input: { csv: fixture.csv }, draft: run([step("data.csv", { text: input("csv") }), step("data.column", { rows: ref("1.rows"), field: "latency", numeric: true }), step("stats.describe", { values: ref(2) })]),
  })],
  ["csv-frequency", ["Count every category in the CSV csv. Return the frequency array for column category.",
    "Compte les occurrences de la colonne category dans csv ; retourne le tableau de fréquences."], fixture => ({
    input: { csv: fixture.csv }, draft: run([step("data.csv", { text: input("csv") }), step("data.column", { rows: ref("1.rows"), field: "category" }), step("data.frequency", { values: ref(2) })]),
  })],
  ["markdown-review", ["Review Markdown file path: return headings, urls and totalLines using the first 600 lines for extraction.",
    "Analyse le Markdown indiqué par path : retourne headings, urls et totalLines, analyse sur les 600 premières lignes."], fixture => ({
    input: { path: fixture.path + "/notes.md" }, draft: run([step("files.read", { path: input("path"), lines: 600 }),
      step("docs.outline", { text: ref("1.text") }), step("docs.references", { text: ref("1.text") })],
    { headings: ref(2), urls: ref(3), totalLines: ref("1.totalLines") }),
  })],
  ["source-review", ["Read source file path and return totalLines plus markers (TODO/FIXME/HACK) from its first 600 lines.",
    "Sur le fichier path, retourne totalLines et markers (TODO/FIXME/HACK) dans les 600 premières lignes."], fixture => ({
    input: { path: fixture.path + "/module.mjs" }, draft: run([step("files.read", { path: input("path"), lines: 600 }),
      step("code.todos", { text: ref("1.text") })], { totalLines: ref("1.totalLines"), markers: ref(2) }),
  })],
  ["repo-search", ["Find the literal query in root; return the full search result, no more than 12 matches.",
    "Cherche le littéral query dans root. Retourne le résultat de recherche complet, au plus 12 matches."], fixture => ({
    input: { root: fixture.path, query: "needle-" + fixture.index }, draft: run([step("files.search", { path: input("root"), query: input("query"), limit: 12 })]),
  })],
  ["repo-inventory", ["Inventory the directory root by extension; return {counts,partial}, with a 400-file bound.",
    "Inventorie le répertoire root par extension, limite 400 fichiers ; retourne {counts,partial}."], fixture => ({
    input: { root: fixture.path }, draft: run([step("files.list", { path: input("root"), limit: 400 }),
      step("code.inventory", { files: ref("1.files") })], { counts: ref(2), partial: ref("1.truncated") }),
  })],
  ["json-column", ["Parse the JSON document doc, extract latency values from rows, return full descriptive statistics.",
    "Parse le JSON doc, extrais latency depuis rows et retourne toutes les statistiques descriptives."], fixture => ({
    input: { doc: JSON.stringify({ rows: fixture.entries }) }, draft: run([step("data.json", { text: input("doc") }),
      step("data.column", { rows: ref("1.rows"), field: "latency" }), step("stats.describe", { values: ref(2) })]),
  })],
  ["data-projection", ["From rows, keep only entries with category equal to group. Return each remaining row with only key and latency.",
    "Filtre rows avec category égale à group ; retourne les lignes en ne gardant que key et latency."], fixture => ({
    input: { rows: fixture.entries, group: "g-" + fixture.index % 7 }, draft: run([step("data.filter", { rows: input("rows"), field: "category", equals: input("group") }),
      step("data.project", { rows: ref(1), fields: ["key", "latency"] })]),
  })],
  ["timed-gate", ["Add left and right, compare to threshold using >=. Only if it passes, wait 2 ms then verify true. Return {sum,passed,verified}; verified is null on skip.",
    "Additionne left et right, teste >= threshold. Seulement si vrai, attends 2 ms puis valide true. Retourne {sum,passed,verified}, null pour verified si ignoré."], fixture => ({
    input: { left: fixture.index, right: fixture.index + 7, threshold: 45 },
    draft: run([step("math.compute", { left: input("left"), right: input("right"), operator: "add" }),
      step("logic.compare", { left: ref(1), right: input("threshold"), operator: "gte" }),
      branch("quality.require", { condition: true, message: "expected success" }, ref(2), 2)], { sum: ref(1), passed: ref(2), verified: ref(3) }),
  })],
  ["boolean-routing", ["Combine flags using OR. Also negate that answer using Boolean NOT. Return {any,none}.",
    "Combine flags avec OU, puis inverse cette réponse. Retourne exactement {any,none}."], fixture => ({
    input: { flags: [fixture.index % 3 === 0, fixture.index % 7 === 0, fixture.index % 4 === 0] },
    draft: run([step("logic.any", { values: input("flags") }), step("logic.not", { value: ref(1) })], { any: ref(1), none: ref(2) }),
  })],
  ["unit-conversion", ["Convert amount from MiB to GiB. Return only the number.",
    "Convertis amount de MiB en Gio (GiB), renvoie seulement le nombre."], fixture => ({
    input: { amount: 72.5 + fixture.index * 64 }, draft: run([step("math.convert", { value: input("amount"), from: "MiB", to: "GiB" })]),
  })],
  ["time-pipeline", ["Compute the elapsed seconds from start to end, then convert to minutes; return only the minutes.",
    "Calcule le temps écoulé de start à end, puis convertis en minutes. Retourne uniquement le nombre."], fixture => ({
    input: { start: utc(0), end: utc(fixture.index) }, draft: run([step("time.delta", { start: input("start"), end: input("end") }),
      step("math.convert", { value: ref(1), from: "s", to: "min" })]),
  })],
  ["text-comparison", ["Compare the two documents left and right and return the full first-difference report.",
    "Compare left et right et retourne le rapport complet du premier écart de ligne."], fixture => ({
    input: { left: fixture.markdown, right: fixture.markdown.replace("Decision", fixture.index % 2 ? "Decision" : "Changed") },
    draft: run([step("text.compare", { left: input("left"), right: input("right") })]),
  })],
  ["text-transformation", ["In content, replace the literal Needle with Signal, then count words and bytes. Return just the full measurement object.",
    "Remplace le littéral Needle par Signal dans content et retourne le résultat complet du comptage de texte."], fixture => ({
    input: { content: fixture.markdown }, draft: run([step("text.replace", { text: input("content"), find: "Needle", replacement: "Signal" }),
      step("text.measure", { text: ref(1) })]),
  })],
  ["line-window", ["Extract 5 lines from source, beginning on row (one-based). Return only that text.",
    "Extrais 5 lignes de source à partir de row (indice commençant à 1), et retourne uniquement le texte."], fixture => ({
    input: { source: fixture.markdown, row: 3 + fixture.index }, draft: run([step("text.lines", { text: input("source"), start: input("row"), count: 5 })]),
  })],
  ["notes-references", ["Extract the unique HTTP or HTTPS links in notes without opening any link. Return the URL array.",
    "Extrais les liens HTTP et HTTPS uniques de notes sans les ouvrir ; retourne le tableau des URL."], fixture => ({
    input: { notes: fixture.markdown }, draft: run([step("docs.references", { text: input("notes") })]),
  })],
  ["dependency-planning", ["Arrange tasks into dependency-ready layers and return the full layers object.",
    "Organise tasks par couches de dépendances satisfaites et retourne l’objet layers complet."], fixture => ({
    input: { tasks: [{ id: "assemble-" + fixture.index, dependsOn: ["design", "test"] }, { id: "design", dependsOn: [] }, { id: "test", dependsOn: ["design"] }] },
    draft: run([step("planning.order", { tasks: input("tasks") })]),
  })],
  ["evaluation", ["Compute the full binary classification metrics comparing expected with predicted.",
    "Calcule toutes les métriques de classification binaire avec expected et predicted."], fixture => ({
    input: { expected: Array.from({ length: 36 }, (_, index) => (index + fixture.index) % 3 === 0),
      predicted: Array.from({ length: 36 }, (_, index) => (index * 2 + fixture.index) % 4 < 2) },
    draft: run([step("quality.binary", { expected: input("expected"), predicted: input("predicted") })]),
  })],
  ["image-metadata", ["Inspect the PNG at asset and return all its header metadata. Don't decode the pixels.",
    "Inspecte le PNG asset et retourne l’ensemble des métadonnées d’en-tête sans décoder les pixels."], fixture => ({
    input: { asset: fixture.path + "/still.png" }, draft: run([step("media.inspect", { path: input("asset") })]),
  })],
  ["audio-metadata", ["Inspect the WAV at asset and return only its duration in seconds as a number.",
    "Inspecte le WAV asset et retourne uniquement sa durée en secondes, comme nombre."], fixture => ({
    input: { asset: fixture.path + "/preview.wav" }, draft: run([step("media.inspect", { path: input("asset") })], ref("1.seconds")),
  })],
  ["integrity-check", ["Verify file path against expected SHA-256. Return {verified,artifact}; artifact includes size and hash.",
    "Vérifie l’empreinte SHA-256 de path contre expected ; retourne {verified,artifact}, avec taille et empreinte."], fixture => ({
    input: { path: fixture.path + "/module.mjs", expected: fixture.hash }, draft: run([step("files.fingerprint", { path: input("path") }),
      step("quality.equal", { left: ref("1.sha256"), right: input("expected") }),
      step("quality.require", { condition: ref(2), message: "hash mismatch" })], { verified: ref(3), artifact: ref(1) }),
  })],
  ["text-checksum", ["Compute SHA-256 of note as UTF-8. Return only the digest string.",
    "Calcule le SHA-256 UTF-8 de note et retourne uniquement la chaîne hexadécimale."], fixture => ({
    input: { note: fixture.markdown }, draft: run([step("integrity.sha256", { text: input("note") })]),
  })],
  ["and-with-delay", ["Wait for waitMs, then test whether all Boolean flags are true; return only the Boolean.",
    "Attends waitMs puis teste si tous les flags booléens sont vrais ; retourne seulement le booléen."], fixture => ({
    input: { waitMs: 2 + fixture.index % 3, flags: [true, fixture.index % 2 === 0, true] },
    draft: run([step("time.wait", { milliseconds: input("waitMs") }), step("logic.all", { values: input("flags") })]),
  })],
  ["one-shot-schedule", ["Propose a single scheduled run using input id and at. The job adds left and right, returning their sum. Do not run immediately.",
    "Propose une exécution planifiée unique en utilisant id et at. La tâche additionne left et right, puis retourne la somme, sans lancer maintenant."], fixture => ({
    input: { left: fixture.index, right: 17 - fixture.index, id: "single-" + fixture.index, at: utc(fixture.index) }, draft: { ...run([step("math.compute", { operator: "add", left: input("left"), right: input("right") })]),
      schedule: { id: input("id"), at: input("at") } },
  })],
  ["recurring-schedule", ["Use id and at to propose a recurring schedule every 900000 ms. Each run measures text note (full result). Don't run now.",
    "Propose une planification avec id et at, toutes les 900000 ms. Chaque passage mesure le texte note et renvoie le résultat complet. Ne lance rien maintenant."], fixture => ({
    input: { note: fixture.markdown, id: "recurring-" + fixture.index, at: utc(fixture.index) }, draft: { ...run([step("text.measure", { text: input("note") })]),
      schedule: { id: input("id"), at: input("at"), everyMs: 900000 } },
  })],
];

export async function corpus(workspace) {
  const cases = [];
  for (let index = 0; index < 40; index++) {
    const path = "fixture-" + id(index);
    const target = join(workspace, path);
    await mkdir(target, { recursive: true });
    const entries = Array.from({ length: 100 + index }, (_, row) => ({
      key: `item-${index}-${row}`, latency: (row * 19 + index * 3) % 1000, category: "g-" + row % 7,
      note: `fixture row ${row} for run ${index}, no private content`,
    }));
    const csv = "key,latency,category\n" + entries.map(item => `${item.key},${item.latency},${item.category}`).join("\n");
    const markdown = [`# Fixture ${index}`, "## Decision", `Read https://example.com/spec/${index}.`, "```", "# not a heading", "```",
      "## Notes", ...entries.map(item => `Needle ${item.note}`), `See https://example.org/next/${index}.`].join("\n");
    const code = [`// TODO needle-${index}`, ...entries.map((item, row) => `const measure${row} = ${item.latency};`)].join("\n");
    const { picture, sound } = mediaHeader(index);
    await Promise.all([writeFile(join(target, "notes.md"), markdown), writeFile(join(target, "module.mjs"), code),
      writeFile(join(target, "still.png"), picture), writeFile(join(target, "preview.wav"), sound)]);
    const fixture = { index, path, entries, csv, markdown, hash: createHash("sha256").update(code).digest("hex") };
    for (const [family, prompts, make] of definitions) {
      const prompt = prompts[index % 2];
      cases.push({ id: family + "-" + id(index), family, language: index % 2 ? "fr" : "en",
        request: typeof prompt === "function" ? prompt(fixture) : prompt, ...make(fixture) });
    }
  }
  return cases;
}

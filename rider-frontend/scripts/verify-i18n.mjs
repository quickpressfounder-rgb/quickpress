import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

const ROOT = path.resolve(import.meta.dirname, "..");
const LOCALES_DIR = path.join(ROOT, "src/lib/i18n/locales");
const LOCALE_CODES = ["en", "hi", "mr", "bn", "ta", "te", "kn", "ml", "gu", "pa"];

function parseLocaleTs(filePath, varName) {
  let code = fs.readFileSync(filePath, "utf8");
  code = code
    .replace(/^import[^\n]+\n/gm, "")
    .replace(/export type[^\n]+\n/gm, "")
    .replace(/export default[^\n]+\n/gm, "")
    .replace(/\} as const;/g, "};")
    .replace(new RegExp(`export const ${varName}\\s*(?::[^=]+)?=`), `var ${varName} =`)
    .replace(new RegExp(`const ${varName}\\s*(?::[^=]+)?=`), `var ${varName} =`);
  const sandbox = {};
  vm.runInNewContext(`${code}\nthis.__RESULT = ${varName};`, sandbox);
  return sandbox.__RESULT;
}

function extractPlaceholders(str) {
  return [...new Set((str.match(/\{[a-zA-Z0-9_]+\}/g) || []))].sort();
}

function walkSourceFiles(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkSourceFiles(full));
    else if (entry.name.endsWith(".tsx") || entry.name.endsWith(".ts")) out.push(full);
  }
  return out;
}

const en = parseLocaleTs(path.join(LOCALES_DIR, "en.ts"), "en");
const enKeys = new Set(Object.keys(en));
let failed = false;

for (const lang of LOCALE_CODES) {
  const dict = parseLocaleTs(path.join(LOCALES_DIR, `${lang}.ts`), lang);
  const dictKeys = new Set(Object.keys(dict));
  const missing = [...enKeys].filter((k) => !dictKeys.has(k));
  const extra = [...dictKeys].filter((k) => !enKeys.has(k));
  const empty = [...enKeys].filter((k) => !dict[k] || !String(dict[k]).trim());
  const placeholderMismatch = [];

  for (const k of enKeys) {
    if (!dict[k]) continue;
    const expected = extractPlaceholders(en[k]);
    const actual = extractPlaceholders(dict[k]);
    if (JSON.stringify(expected) !== JSON.stringify(actual)) {
      placeholderMismatch.push(`${k}: expected=${expected.join(",")} got=${actual.join(",")}`);
    }
  }

  console.log(
    `[${lang}] total=${dictKeys.size} missing=${missing.length} extra=${extra.length} empty=${empty.length} placeholderErrs=${placeholderMismatch.length}`
  );
  if (missing.length || extra.length || empty.length || placeholderMismatch.length) {
    failed = true;
    if (missing.length) console.error(`  missing:`, missing.slice(0, 10));
    if (extra.length) console.error(`  extra:`, extra.slice(0, 10));
    if (empty.length) console.error(`  empty:`, empty.slice(0, 10));
    if (placeholderMismatch.length) console.error(`  placeholders:`, placeholderMismatch.slice(0, 10));
  }
}

// Verify every t("...") / t('...') literal used in TS/TSX exists in en.ts
const usedKeys = new Set();
const tDoubleRegex = /\bt\(\s*"((?:[^"\\]|\\.)+)"/g;
const tSingleRegex = /\bt\(\s*'((?:[^'\\]|\\.)+)'/g;
for (const file of walkSourceFiles(path.join(ROOT, "src"))) {
  if (file.includes(`${path.sep}lib${path.sep}i18n`)) continue;
  const txt = fs.readFileSync(file, "utf8");
  let m;
  while ((m = tDoubleRegex.exec(txt)) !== null) {
    try {
      usedKeys.add(JSON.parse(`"${m[1]}"`));
    } catch {
      usedKeys.add(m[1]);
    }
  }
  while ((m = tSingleRegex.exec(txt)) !== null) {
    usedKeys.add(m[1].replace(/\\'/g, "'"));
  }
}
const missingUsed = [...usedKeys].filter((k) => !enKeys.has(k));
console.log(`[t() usage] used=${usedKeys.size} missingInEn=${missingUsed.length}`);
if (missingUsed.length) {
  failed = true;
  console.error("Missing used t() keys:", missingUsed.slice(0, 20));
}

if (failed) {
  process.exit(1);
}
console.log("ALL 10 LOCALES VERIFIED SUCCESSFULLY.");


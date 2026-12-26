// The CI check of supabase/config.jsonc (spec 007 AC 38, closing the config half of #117): the file is parsed as
// JSONC and two values are checked as values, so a commented-out line, or the same key under another section, no
// longer passes (the old grep did). `accept_invite` trusts a confirmed email (spec 010), so:
//   auth.enable_signup == false
//   auth.email.enable_confirmations == true
// Dependency-free. Usage: node scripts/check-supabase-config.mjs [path]
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** JSONC to JSON: drops line and block comments and trailing commas, and leaves strings alone. */
export function stripJsonc(text) {
  let out = "";
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    const next = text[i + 1];
    if (c === '"') {
      let j = i + 1;
      while (j < text.length && text[j] !== '"') j += text[j] === "\\" ? 2 : 1;
      out += text.slice(i, j + 1);
      i = j + 1;
    } else if (c === "/" && next === "/") {
      while (i < text.length && text[i] !== "\n") i++;
    } else if (c === "/" && next === "*") {
      const end = text.indexOf("*/", i + 2);
      if (end < 0) throw new Error("unterminated block comment");
      i = end + 2;
    } else {
      out += c;
      i++;
    }
  }
  // a comma followed (after whitespace) by a closing bracket, outside strings
  let clean = "";
  for (let k = 0; k < out.length; k++) {
    if (out[k] === '"') {
      let j = k + 1;
      while (j < out.length && out[j] !== '"') j += out[j] === "\\" ? 2 : 1;
      clean += out.slice(k, j + 1);
      k = j;
    } else if (out[k] === ",") {
      const rest = out.slice(k + 1).match(/^\s*(.)/);
      if (!rest || (rest[1] !== "}" && rest[1] !== "]")) clean += ",";
    } else {
      clean += out[k];
    }
  }
  return clean;
}

/** The problems found in a config text, as strings (empty when it is fine). */
export function configProblems(text) {
  let config;
  try {
    config = JSON.parse(stripJsonc(text));
  } catch (error) {
    return [`config.jsonc is not valid JSONC: ${error.message}`];
  }
  const problems = [];
  if (config?.auth?.enable_signup !== false) {
    problems.push(
      "auth.enable_signup must be false (spec 010: accept_invite trusts a confirmed email)",
    );
  }
  if (config?.auth?.email?.enable_confirmations !== true) {
    problems.push("auth.email.enable_confirmations must be true (spec 010)");
  }
  return problems;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const path = process.argv[2] ?? "supabase/config.jsonc";
  const problems = configProblems(readFileSync(path, "utf8"));
  for (const p of problems) console.error(`::error file=${path}::${p}`);
  if (problems.length > 0) process.exit(1);
  console.log(`${path}: sign-up is closed and email confirmation is on`);
}

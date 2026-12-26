import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { configProblems, stripJsonc } from "./check-supabase-config.mjs";

const good = `{
  // comment with "quotes" and a // slash
  "auth": {
    "enable_signup": false, /* block */
    "email": { "enable_confirmations": true, },
    "sms": { "enable_confirmations": false },
  },
}`;

describe("stripJsonc", () => {
  it("keeps // and /* inside strings", () => {
    const parsed = JSON.parse(
      stripJsonc('{ "url": "http://a//b", "x": "/* no */", // c\n "y": 1, }'),
    );
    assert.deepEqual(parsed, { url: "http://a//b", x: "/* no */", y: 1 });
  });
  it("handles an escaped quote inside a string", () => {
    assert.deepEqual(JSON.parse(stripJsonc('{ "a": "say \\"hi\\" // not a comment", }')), {
      a: 'say "hi" // not a comment',
    });
  });
  it("refuses an unterminated block comment", () => {
    assert.throws(() => stripJsonc('{ /* open "a": 1 }'));
  });
});

describe("configProblems", () => {
  it("passes sign-up closed and confirmations on", () => {
    assert.deepEqual(configProblems(good), []);
  });
  it("fails when sign-up is open", () => {
    assert.equal(
      configProblems(good.replace('"enable_signup": false', '"enable_signup": true')).length,
      1,
    );
  });
  it("fails when the confirmation is off", () => {
    const bad = good.replace('"enable_confirmations": true', '"enable_confirmations": false');
    assert.match(configProblems(bad).join(), /enable_confirmations/);
  });
  it("fails when the line is commented out (the old grep passed this)", () => {
    const bad = good.replace('"enable_signup": false,', '// "enable_signup": false,');
    assert.match(configProblems(bad).join(), /enable_signup/);
    const bad2 = good.replace(
      '"email": { "enable_confirmations": true, },',
      '// "email": { "enable_confirmations": true },',
    );
    assert.match(configProblems(bad2).join(), /enable_confirmations/);
  });
  it("fails when the confirmation is only set under another section", () => {
    const bad = good
      .replace('"email": { "enable_confirmations": true, },', '"email": {},')
      .replace(
        '"sms": { "enable_confirmations": false }',
        '"sms": { "enable_confirmations": true }',
      );
    assert.match(configProblems(bad).join(), /auth\.email\.enable_confirmations/);
  });
  it("fails on text that is not JSONC, instead of passing", () => {
    assert.match(configProblems("auth = nope").join(), /not valid JSONC/);
  });
  it("passes the real file", () => {
    assert.deepEqual(configProblems(readFileSync("supabase/config.jsonc", "utf8")), []);
  });
});

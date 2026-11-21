import { describe, test, expect } from "bun:test";
import { splitWords, stem, queryTokens, matchWord, wordsOf } from "../src/core/query.ts";
import { symbolScore } from "../src/core/score.ts";
import { trimByRelevance } from "../src/core/trim.ts";

describe("query understanding", () => {
  test("splits camelCase, snake_case, kebab-case, acronyms and digits", () => {
    expect(splitWords("trimToFit")).toEqual(["trim", "to", "fit"]);
    expect(splitWords("DEFAULT_BUDGET")).toEqual(["default", "budget"]);
    expect(splitWords("parse-HTMLString")).toEqual(["parse", "html", "string"]);
    expect(splitWords("sha256Hash")).toEqual(["sha256", "hash"]);
    expect(splitWords("#privateThing")).toEqual(["private", "thing"]);
  });

  test("plural-insensitive, but leaves -ss/-us/-is words alone", () => {
    expect(stem("tokens")).toBe("token");
    expect(stem("entries")).toBe("entry");
    for (const w of ["process", "status", "analysis"]) expect(stem(w)).toBe(w);
    expect(wordsOf("symbolsByPath")).toEqual(["symbol", "by", "path"]);
  });

  test("filler words and one-letter tokens are dropped; content words stay", () => {
    expect(queryTokens("how does the login work")).toEqual(["login", "work"]);
    expect(queryTokens("where is is current implemented")).toEqual(["current", "implemented"]);
    expect(queryTokens("a b c")).toEqual([]);
    expect(queryTokens("Token tokens TOKEN")).toEqual(["token"]);
  });

  test("matchWord: exact beats prefix; short tokens never prefix-match", () => {
    expect(matchWord("token", ["sign", "token"])).toBe(1);
    expect(matchWord("implement", ["implementation"])).toBe(0.4);
    expect(matchWord("im", ["implementation"])).toBe(0);
    expect(matchWord("fit", ["fitness"])).toBe(0);
  });
});

describe("symbol scoring", () => {
  const w = new Map<string, number>();
  test("full identifier coverage beats a partial match; exact name beats both", () => {
    const tokens = ["trim", "fit"];
    const full = symbolScore("trimToFit", tokens, w);
    const partial = symbolScore("trimStart", tokens, w);
    const noisy = symbolScore("trimToFitInsideBudgetAndMore", tokens, w);
    expect(full).toBeGreaterThan(partial);
    expect(full).toBeGreaterThan(noisy); // precision: the exact name beats a longer one that merely contains the words
    expect(symbolScore("unrelated", tokens, w)).toBe(0);
  });

  test("qualified method names score on the class and the method", () => {
    expect(symbolScore("Team.destroy", ["destroy"], w)).toBeGreaterThan(0);
    expect(symbolScore("Team.destroy", ["team", "destroy"], w)).toBeGreaterThan(symbolScore("Team.destroy", ["destroy"], w));
  });
});

describe("relevance trimming", () => {
  const entries = Array.from({ length: 30 }, (_, i) => ({ name: `step${i}`, sig: `function step${i}(input: number)` }));

  test("keeps the best-matching entry even when it is late in the file", () => {
    const out = trimByRelevance("src/big.ts", entries, 40, ["step21"])!;
    expect(out.includes("function step21(")).toBe(true);
    expect(out.includes("…+")).toBe(true); // tells the reader something was left out
    expect(out.startsWith("src/big.ts\n")).toBe(true);
  });

  test("without query tokens it falls back to source order", () => {
    const out = trimByRelevance("src/big.ts", entries, 40, [])!;
    expect(out.split("\n")[1]).toBe("function step0(input: number)");
  });

  test("returns null when nothing fits", () => {
    expect(trimByRelevance("src/a-very-long-path-name/that-takes-up-everything.ts", entries, 6, ["step1"])).toBeNull();
  });
});

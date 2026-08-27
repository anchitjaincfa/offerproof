import { afterEach, describe, expect, it, vi } from "vitest";
import {
  assertDescriptiveUserAgent,
  createSecHttpClient,
  isNetworkDenied,
  SecUserAgentError,
  SourceNetworkDeniedError,
} from "@/research/edgar/http";
import { TokenBucket } from "@/research/edgar/rateLimit";
import { htmlToPlainText, sentenceSpan } from "@/research/edgar/text";
import {
  assertSameEmployer,
  buildEmployerIndex,
  EmployerMismatchError,
  normalizeName,
  padCik,
  parseCompanyTickers,
  resolveEmployerFromIndex,
} from "@/research/edgar/entity";
import { EdgarClient, parseFullTextSearch, parseSubmissions } from "@/research/edgar/client";
import { extractPassages } from "@/research/edgar/extract";
import { FIXTURE_TICKERS, loadEdgarFixtureSnapshots } from "@/research/edgar/fixtures";
import { verifyPassageAgainstSnapshot } from "@/evidence/snapshot";

const ORIGINAL = process.env.SOURCE_NETWORK;
afterEach(() => {
  process.env.SOURCE_NETWORK = ORIGINAL;
});

describe("SOURCE_NETWORK=deny", () => {
  it("is what the suite runs under", () => {
    expect(isNetworkDenied()).toBe(true);
  });

  it("blocks the fetch before it is ever called", async () => {
    const fetchSpy = vi.fn();
    const http = createSecHttpClient({ fetchImpl: fetchSpy as unknown as typeof fetch });
    await expect(http.get("https://data.sec.gov/submissions/CIK0000050863.json")).rejects.toBeInstanceOf(
      SourceNetworkDeniedError,
    );
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(http.requestCount()).toBe(0);
  });

  it("blocks every network entry point on the client", async () => {
    const fetchSpy = vi.fn();
    const client = new EdgarClient({ mode: "live", fetchImpl: fetchSpy as unknown as typeof fetch });
    const employer = { ...(await new EdgarClient({ mode: "fixture" }).resolveEmployer("INTC")) };
    await expect(client.loadTickerIndex()).rejects.toBeInstanceOf(SourceNetworkDeniedError);
    await expect(client.listFilings(employer)).rejects.toBeInstanceOf(SourceNetworkDeniedError);
    await expect(client.companyFacts(employer)).rejects.toBeInstanceOf(SourceNetworkDeniedError);
    await expect(client.fullTextSearch({ q: "going concern" })).rejects.toBeInstanceOf(
      SourceNetworkDeniedError,
    );
    await expect(
      client.snapshotFiling({
        accessionNumber: "0000050863-26-000083",
        cik: "0000050863",
        companyName: "INTEL CORPORATION",
        form: "8-K",
        filingDate: "2026-04-24",
        reportDate: null,
        primaryDocument: "intc-20260424.htm",
        items: ["5.02"],
        documentUrl: "https://www.sec.gov/Archives/edgar/data/50863/x.htm",
      }),
    ).rejects.toBeInstanceOf(SourceNetworkDeniedError);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("still serves the whole fixture path with no network at all", async () => {
    const client = new EdgarClient({ mode: "fixture" });
    const employer = await client.resolveEmployer("Intel Corporation");
    expect(employer.cik).toBe("0000050863");
    const filings = await client.listFilings(employer, { forms: ["8-K"] });
    expect(filings.length).toBeGreaterThan(0);
    const snapshot = await client.snapshotFiling(filings[0]);
    expect(snapshot.contentSha256).toHaveLength(64);
  });
});

describe("SEC User-Agent", () => {
  it("requires a descriptive agent with a contact", () => {
    expect(() => assertDescriptiveUserAgent("Mozilla/5.0")).toThrow(SecUserAgentError);
    expect(() => assertDescriptiveUserAgent("x")).toThrow(SecUserAgentError);
    expect(() =>
      assertDescriptiveUserAgent("Offerproof/0.1 (evidence review; contact: evidence@offerproof.app)"),
    ).not.toThrow();
    expect(() => assertDescriptiveUserAgent("Offerproof/0.1 (https://offerproof.app)")).not.toThrow();
  });
});

describe("TokenBucket", () => {
  it("honours 10 requests per second with a virtual clock", async () => {
    let t = 0;
    const bucket = new TokenBucket({
      capacity: 10,
      refillPerSecond: 10,
      now: () => t,
      sleep: async (ms) => {
        t += ms;
      },
    });
    for (let i = 0; i < 10; i += 1) await bucket.acquire();
    expect(t).toBe(0);
    await bucket.acquire();
    // The eleventh request had to wait for a refill.
    expect(t).toBeGreaterThanOrEqual(100);
  });

  it("never exceeds its capacity when idle", () => {
    let t = 0;
    const bucket = new TokenBucket({ capacity: 10, refillPerSecond: 10, now: () => t });
    t = 60_000;
    expect(bucket.available()).toBe(10);
  });
});

describe("entity resolution", () => {
  const index = buildEmployerIndex(FIXTURE_TICKERS);

  it("normalizes away corporate suffixes", () => {
    expect(normalizeName("Intel Corporation")).toBe("intel");
    expect(normalizeName("Coursera, Inc.")).toBe("coursera");
    expect(padCik(50863)).toBe("0000050863");
  });

  it("resolves by ticker, by exact name, and reports the method", async () => {
    expect(resolveEmployerFromIndex("INTC", index).method).toBe("ticker");
    expect(resolveEmployerFromIndex("Intel Corp", index).cik).toBe("0000050863");
    expect(resolveEmployerFromIndex("Coursera", index).cik).toBe("0001651562");
  });

  it("returns an unresolved private employer rather than guessing", () => {
    const r = resolveEmployerFromIndex("Northbay Analytics", index);
    expect(r.isPublicFiler).toBe(false);
    expect(r.cik).toBeNull();
    expect(r.employerId.startsWith("private:")).toBe(true);
  });

  it("gives one canonical id that downstream agents can be held to", () => {
    const a = resolveEmployerFromIndex("Intel Corporation", index);
    const b = resolveEmployerFromIndex("INTC", index);
    expect(a.employerId).toBe(b.employerId);
    expect(() => assertSameEmployer(a, b)).not.toThrow();
    const other = resolveEmployerFromIndex("Coursera, Inc.", index);
    expect(() => assertSameEmployer(a, other)).toThrow(EmployerMismatchError);
  });

  it("parses the SEC's index-keyed company_tickers.json shape", () => {
    const parsed = parseCompanyTickers('{"0":{"cik_str":50863,"ticker":"INTC","title":"INTEL CORP"}}');
    expect(parsed).toEqual([{ cik_str: 50863, ticker: "INTC", title: "INTEL CORP" }]);
  });
});

describe("text normalization", () => {
  it("is deterministic, so offsets and hashes are stable", () => {
    const html = "<p>Item&nbsp;5.02 &mdash; departure</p><br/><div>On April 24, 2026</div>";
    expect(htmlToPlainText(html)).toBe(htmlToPlainText(html));
    expect(htmlToPlainText(html)).toContain("Item 5.02 — departure");
  });

  it("does not break a sentence on a middle initial or an abbreviation", () => {
    const c = "Mr. David A. Zinsner assumed the role of principal accounting officer. Next sentence.";
    const i = c.indexOf("assumed");
    const span = sentenceSpan(c, i, i + 7);
    expect(c.slice(span.start, span.end)).toBe(
      "Mr. David A. Zinsner assumed the role of principal accounting officer.",
    );
  });

  it("still ends a sentence at a real full stop", () => {
    const c = "The plan was completed. A second plan began in 2026.";
    const i = c.indexOf("second");
    const span = sentenceSpan(c, i, i + 6);
    expect(c.slice(span.start, span.end)).toBe("A second plan began in 2026.");
  });
});

describe("EDGAR response parsers", () => {
  it("parses the columnar submissions shape", () => {
    const json = JSON.stringify({
      name: "INTEL CORP",
      filings: {
        recent: {
          accessionNumber: ["0000050863-26-000083"],
          form: ["8-K"],
          filingDate: ["2026-04-24"],
          reportDate: ["2026-04-24"],
          primaryDocument: ["intc-20260424.htm"],
          items: ["5.02,9.01"],
        },
      },
    });
    const filings = parseSubmissions(json, "0000050863");
    expect(filings[0].items).toEqual(["5.02", "9.01"]);
    expect(filings[0].documentUrl).toContain("/data/50863/000005086326000083/intc-20260424.htm");
  });

  it("parses full-text search hits", () => {
    const json = JSON.stringify({
      hits: { hits: [{ _id: "a:b.htm", _source: { adsh: "0001-26-1", form: "10-K", file_date: "2026-03-30", ciks: ["0001377149"], display_names: ["CareView"], items: [] } }] },
    });
    expect(parseFullTextSearch(json)[0].accessionNumber).toBe("0001-26-1");
  });
});

describe("snapshot before extract", () => {
  it("gives two consumers byte-identical passages from one frozen snapshot", () => {
    const snapshot = loadEdgarFixtureSnapshots().find((s) => s.key.includes("0000050863-26-000083"));
    expect(snapshot).toBeDefined();
    if (!snapshot) return;
    const rule = { id: "r", pattern: /resigned/gi };
    const first = extractPassages(snapshot, [rule]);
    const second = extractPassages(snapshot, [rule]);
    expect(first[0].passage.exactText).toBe(second[0].passage.exactText);
    expect(first[0].passage.id).toBe(second[0].passage.id);
    expect(verifyPassageAgainstSnapshot(first[0].passage, snapshot)).toBe(true);
    expect(first[0].passage.locator.contentSha256).toBe(snapshot.contentSha256);
  });

  it("captured real filings classify as public_real, not simulated", () => {
    for (const s of loadEdgarFixtureSnapshots()) {
      expect(s.ref.provenance).toBe("public_real");
      expect(s.ref.canonicalUri).toContain("sec.gov");
    }
  });
});

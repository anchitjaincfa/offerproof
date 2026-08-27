import type { BriefDocumentProps } from "@/components/brief/BriefDocument";
import {
  DEMO_BANNER_TEXT,
  DEMO_COMPUTATION,
  DEMO_DEFLECTIONS,
  DEMO_DROPPED_FINDING_COUNT,
  DEMO_EQUITY,
  DEMO_EQUITY_UNKNOWN,
  DEMO_FINDING_VIEWS,
  DEMO_QUESTIONS,
  DEMO_SCRIPTS,
} from "./brief";
import { DEMO_BRIEF_ID, DEMO_CANDIDATE, DEMO_OFFER } from "./fixture";

const EVIDENCE_NOTE =
  "The employer half is strong: primary filings, quoted and dated. The pay-band half is not — no free public series resolves to Staff level in this metro, so the band comparison leans on a federal occupation series that stops at the 90th percentile. One number, and it is held down by the weaker half on purpose.";

/**
 * MONEY NEVER CROSSES THE BOUNDARY AS `Money`.
 *
 * `Money.micros` is a bigint, so it cannot be an RSC prop and `JSON.stringify`
 * throws on it. `BriefDocument` is a client component, so everything here is
 * already reduced to the plain `Amount` shape (pre-formatted strings plus a
 * major-unit number for layout only) by `compute.ts`, on the server, before it is
 * handed over. `MoneyWireV1` from `@/contracts/wire` is the right tool when a
 * client needs to do further money ARITHMETIC; these surfaces only display, so
 * they take the formatted string and never reconstruct a bigint on the client.
 *
 * One place that turns the fixture into props, so `/demo` and `/brief/[id]`
 * cannot drift apart. In a real deployment `/brief/[id]` reads a row; here there
 * is no database, so both routes render the same worked example — and both say so.
 */
export function demoBriefDocumentProps(briefId: string = DEMO_BRIEF_ID): BriefDocumentProps {
  return {
    briefId,
    employerName: DEMO_OFFER.employerName,
    roleTitle: DEMO_OFFER.roleTitle,
    level: DEMO_OFFER.level,
    locationLabel: DEMO_OFFER.locationLabel,
    candidateName: DEMO_CANDIDATE.name,
    deadlineIso: DEMO_OFFER.deadlineAt,
    preparedOn: "2026-08-27",
    computation: DEMO_COMPUTATION,
    findings: DEMO_FINDING_VIEWS,
    droppedFindingCount: DEMO_DROPPED_FINDING_COUNT,
    equity: DEMO_EQUITY,
    equityUnknownExample: DEMO_EQUITY_UNKNOWN,
    questions: DEMO_QUESTIONS,
    deflections: DEMO_DEFLECTIONS,
    scripts: DEMO_SCRIPTS,
    bannerText: DEMO_BANNER_TEXT,
    evidenceNote: EVIDENCE_NOTE,
  };
}

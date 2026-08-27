import { encodeDeep } from "@/contracts/wire";
import type { StrategistData } from "./index";

/**
 * `JSON.stringify` THROWS on a bigint, and `Money.micros` is one. Anything that
 * leaves this process — a job payload, a JSON column, an API response, RSC
 * props — goes through here first, so no layer downstream has to invent its own
 * money representation.
 */
export function encodeStrategistData(data: StrategistData): unknown {
  return encodeDeep(data);
}

export function toJson(value: unknown): string {
  return JSON.stringify(encodeDeep(value));
}

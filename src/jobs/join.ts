import type { AgentOutcome } from "@/contracts/evidence";

/**
 * DAG join semantics.
 *
 * THE RULE, and the reason this file exists: a join treats `no_data` and a
 * typed PERMANENT failure as TERMINAL.
 *
 * The failure mode it prevents is specific and unglamorous. SEC EDGAR is down,
 * or a state WARN registry has simply never heard of this employer. The step
 * that queries it finishes with `no_data`. If the join only unblocks on
 * `succeeded`, that one absent source holds the entire brief — and therefore
 * the customer's 48-hour deadline — hostage forever, over a registry that was
 * never going to have anything to say.
 *
 * "This source had nothing" is an ANSWER. It belongs in the brief as an
 * explicit absence of evidence, which is exactly the kind of statement this
 * product is supposed to be able to make.
 */

export type StepState =
  | "pending"
  | "ready"
  | "running"
  | "succeeded"
  | "no_data"
  | "failed"
  | "dead"
  | "skipped"
  | "cancelled";

/**
 * States a step will never leave.
 *
 * `no_data` and `failed` are in here on purpose. `failed` is reached only after
 * classification decided the failure was permanent (see retry.ts); a transient
 * failure goes back to `pending` and is not terminal.
 */
const TERMINAL: ReadonlySet<StepState> = new Set([
  "succeeded",
  "no_data",
  "failed",
  "dead",
  "skipped",
  "cancelled",
]);

export function isTerminal(state: StepState): boolean {
  return TERMINAL.has(state);
}

/** Only `succeeded` carries usable output. Everything else terminal is an absence. */
export function producedData(state: StepState): boolean {
  return state === "succeeded";
}

/** Map an agent's own outcome onto the step state it implies. */
export function stateForOutcome(outcome: AgentOutcome<unknown>): StepState {
  switch (outcome.status) {
    case "ok":
      return "succeeded";
    case "no_data":
      return "no_data";
    case "failed":
      // A permanent failure is terminal; a transient one goes back to the queue
      // and its state is decided by planAfterFailure, not here.
      return outcome.permanent ? "failed" : "pending";
  }
}

export type DependencyKind = "required" | "optional";

export interface DependencyView {
  readonly stepId: string;
  readonly agentKey: string;
  readonly state: StepState;
  readonly kind: DependencyKind;
}

export type JoinVerdict =
  | { readonly kind: "waiting"; readonly blockedBy: readonly string[] }
  | { readonly kind: "ready"; readonly degraded: readonly string[] }
  /** Every required input ended without data. Running would produce nothing. */
  | { readonly kind: "unsatisfiable"; readonly reason: string }
  | { readonly kind: "cancelled" };

/**
 * Decide whether a step may run.
 *
 * The ordering of the checks is the design:
 *
 *   1. cancellation wins outright — a cancelled DAG must not keep spending;
 *   2. any dependency still able to change keeps us waiting;
 *   3. once everything is terminal we run, listing which required inputs
 *      arrived empty so the downstream agent can say so out loud;
 *   4. unless NOTHING required produced data, in which case running the step
 *      would burn a model call to conclude nothing — it is skipped instead,
 *      and `skipped` is itself terminal, so the DAG drains rather than hangs.
 */
export function evaluateJoin(dependencies: readonly DependencyView[]): JoinVerdict {
  if (dependencies.length === 0) return { kind: "ready", degraded: [] };

  if (dependencies.some((d) => d.state === "cancelled")) return { kind: "cancelled" };

  const blockedBy = dependencies.filter((d) => !isTerminal(d.state)).map((d) => d.agentKey);
  if (blockedBy.length > 0) return { kind: "waiting", blockedBy };

  const required = dependencies.filter((d) => d.kind === "required");
  const degraded = required.filter((d) => !producedData(d.state)).map((d) => d.agentKey);

  if (required.length > 0 && degraded.length === required.length) {
    return {
      kind: "unsatisfiable",
      reason: `every required input terminated without data: ${degraded.join(", ")}`,
    };
  }

  return { kind: "ready", degraded };
}

/**
 * Roll step states up into the job's state.
 *
 * A job is `succeeded` when nothing can change and at least one step produced
 * something; `failed` when everything terminal came back empty. Note that a job
 * whose steps all returned `no_data` still SUCCEEDED as a job — the pipeline
 * did its work correctly and the honest answer is "the public record is
 * silent". Marking that as a job failure would page someone over a fact.
 */
export function evaluateJobCompletion(states: readonly StepState[]): {
  readonly done: boolean;
  readonly state: "running" | "succeeded" | "failed" | "cancelled";
} {
  if (states.length === 0) return { done: true, state: "succeeded" };
  if (states.some((s) => s === "cancelled")) return { done: true, state: "cancelled" };
  if (!states.every(isTerminal)) return { done: false, state: "running" };
  const anyUsable = states.some((s) => s === "succeeded" || s === "no_data");
  return { done: true, state: anyUsable ? "succeeded" : "failed" };
}

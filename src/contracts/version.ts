/**
 * Contracts are VERSIONED, not frozen. Every persisted payload records the version
 * that produced it, so a later contract change never silently reinterprets old rows.
 */
export const CONTRACT_VERSION = "1.0.0" as const;
export const POLICY_VERSION = "1.0.0" as const;
export const PROMPT_VERSION = "1.0.0" as const;

import type { DeflectionKey, Rebuttal, ToneBand } from "./types";

/**
 * THE EIGHT STANDARD RECRUITER DEFLECTIONS.
 *
 * None of these responses threatens, invents a competing offer, or asserts
 * anything about the law. Each one converts a closed statement into an open
 * question, because a recruiter who has said "no" needs a way to move that is
 * not a reversal.
 */
export const DEFLECTION_KEYS: readonly DeflectionKey[] = [
  "top_of_band",
  "not_in_my_control",
  "we_dont_negotiate",
  "equity_makes_up_for_it",
  "already_an_exception",
  "offer_expires_friday",
  "everyone_gets_the_same",
  "based_on_current_salary",
];

interface RebuttalTemplate {
  readonly key: DeflectionKey;
  readonly deflection: string;
  readonly read: string;
  readonly response: Readonly<Record<ToneBand, string>>;
  readonly followUp: string;
}

const TEMPLATES: readonly RebuttalTemplate[] = [
  {
    key: "top_of_band",
    deflection: "That's the top of the band.",
    read:
      "Bands have ranges per level, and levels are usually more flexible than the numbers inside them. " +
      "This is often a level conversation wearing a compensation costume.",
    response: {
      warm: "That's helpful to know, thank you. If this is the ceiling for the level, could we look at whether the level itself is the right fit for the scope we discussed?",
      balanced: "Understood. If the band is fixed at this level, then the question is whether the level is right. The scope we discussed reads a step above where this lands.",
      firm: "If we're at the top of the band, then the band is the wrong one for this scope. I'd like to talk about the level rather than push against a ceiling neither of us can move.",
    },
    followUp: "What would the range look like one level up?",
  },
  {
    key: "not_in_my_control",
    deflection: "It's not in my control.",
    read: "True more often than candidates assume. The goal is to arm the recruiter for the conversation they will have without you in the room.",
    response: {
      warm: "I understand — you're working within a process. What would you need from me to make the strongest case to whoever does decide?",
      balanced: "That makes sense. Who does own it, and what does that person usually need to see to approve an adjustment?",
      firm: "Then let's get it in front of whoever does control it. Tell me what evidence that person responds to and I'll put it together today.",
    },
    followUp: "Can we agree on what you'll take back, so we're asking for the same thing?",
  },
  {
    key: "we_dont_negotiate",
    deflection: "We don't negotiate.",
    read:
      "Usually means 'we don't negotiate base' or 'we don't negotiate after a certain stage'. It is rarely true across every component at once.",
    response: {
      warm: "Understood, and I'm not trying to work around your process. Is that true of every component, or specifically of base?",
      balanced: "Got it. Does that apply to the whole package — signing, equity, start date, review timing — or to base salary specifically?",
      firm: "I'll take that as it applies to base. Which components are in scope, then? I'd rather spend our time on the ones that are.",
    },
    followUp: "If none of it moves, can we document what an early review would look like instead?",
  },
  {
    key: "equity_makes_up_for_it",
    deflection: "The equity makes up for it.",
    read:
      "Equity and cash are not interchangeable: one is contingent, illiquid and taxed differently. Ask for the inputs rather than accepting the conclusion.",
    response: {
      warm: "I'd like to understand the equity properly so I can weigh it fairly. What's the basis for the value you quoted, and what's the vesting schedule?",
      balanced: "To compare them I need the same inputs you have: the grant's valuation basis, the strike if there is one, the vest schedule and the cliff.",
      firm: "I can only value equity on stated inputs. Until I have the valuation basis and the vesting terms, I have to weigh the cash on its own.",
    },
    followUp: "What has the refresh cycle looked like for this level over the last two years?",
  },
  {
    key: "already_an_exception",
    deflection: "This is already an exception.",
    read: "Framing the current number as a favour makes further movement feel ungrateful. Acknowledge it, then return to scope.",
    response: {
      warm: "I do appreciate that, genuinely. I'm asking on the basis of the role's scope rather than as a comparison to other candidates.",
      balanced: "Thank you — I recognise the effort that took. My ask is anchored to the responsibilities in the description, not to what others received.",
      firm: "I'll take that at face value. It doesn't change what the role requires, and that's what I'm anchoring to.",
    },
    followUp: "What would justify a further exception, in the terms your approvers use?",
  },
  {
    key: "offer_expires_friday",
    deflection: "The offer expires Friday.",
    read:
      "A deadline is a real constraint and also a lever. Treat it as real, name it, and ask for exactly the time you need.",
    response: {
      warm: "I've got the date and I'm taking it seriously. I want to give you a clear answer rather than a rushed one — could we have until Tuesday?",
      balanced: "Noted, and I'm working to it. I need until Tuesday to give you a firm yes rather than a provisional one.",
      firm: "I'm treating that date as real. To answer by it, I need the compensation question resolved by Wednesday — otherwise I'd be deciding on incomplete terms.",
    },
    followUp: "If the date can't move, can we resolve the open items before it?",
  },
  {
    key: "everyone_gets_the_same",
    deflection: "Everyone at this level gets the same.",
    read: "Levelling consistency is a real policy. It also means the lever is the level, not the number.",
    response: {
      warm: "That's a fair policy and I'm not asking you to break it. Could we look at whether the level matches the scope we've been discussing?",
      balanced: "If compensation is fixed by level, then the conversation is about levelling. Here's the scope as I understood it from our conversations.",
      firm: "Then the number isn't the question — the level is. I'd like the levelling reviewed against the scope in the job description.",
    },
    followUp: "How is the level assessed here, and who reviews it?",
  },
  {
    key: "based_on_current_salary",
    deflection: "We based it on your current salary.",
    read:
      "Anchoring to prior pay carries forward whatever the previous market or employer got wrong. Redirect to the role.",
    response: {
      warm: "I understand how that reference point gets used. I'd rather we price the role than my last one — the scope here is meaningfully different.",
      balanced: "My previous salary reflects a different role at a different company. What matters is what this role is worth here.",
      firm: "I'm not carrying a previous employer's number into this role. Price the scope you're hiring for and I'll respond to that.",
    },
    followUp: "What does the range for this role look like independent of my history?",
  },
];

export function buildRebuttals(band: ToneBand): readonly Rebuttal[] {
  return TEMPLATES.map((t) => ({
    key: t.key,
    deflection: t.deflection,
    read: t.read,
    response: t.response[band],
    followUp: t.followUp,
  }));
}

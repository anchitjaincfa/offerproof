'use strict';
// Build-time / runtime env contract. Split deliberately: a missing RUNTIME secret
// must not break `next build`, and a missing BUILD var must not surface at request time.
const RUNTIME = {
  DATABASE_URL:      v => /^postgres(ql)?:\/\/.+/.test(v || ''),
  SESSION_PEPPER:    v => (v || '').length >= 32,
  MAGIC_LINK_PEPPER: v => (v || '').length >= 32,
};
const OPTIONAL = ['RESEND_API_KEY', 'CRON_SECRET', 'AI_GATEWAY_API_KEY', 'ANTHROPIC_API_KEY', 'APP_ORIGIN'];

function validate(env = process.env) {
  const missing = [];
  for (const [k, ok] of Object.entries(RUNTIME)) if (!ok(env[k])) missing.push(k);
  if (missing.length) {
    throw new Error('Invalid runtime environment: ' + missing.join(', '));
  }
  return { ok: true, optionalPresent: OPTIONAL.filter(k => !!env[k]) };
}
if (require.main === module) { validate(); console.log('env OK'); }
module.exports = { validate, RUNTIME, OPTIONAL };

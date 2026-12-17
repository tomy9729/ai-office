'use strict';

const fs = require('node:fs');
const ledger = require('./routing-evidence.cjs');
const rows = {};
for (const id of JSON.parse(fs.readFileSync(0, 'utf8'))) {
  if (!ledger.hashPattern.test(id)) continue;
  const row = {verification: 'unavailable'};
  rows[id] = row;
  try {
    const receipt = ledger.observedReceipt(id);
    const outcome = ledger.observedOutcome(id);
    if (outcome && ['verified_success', 'quality_failure'].includes(outcome.state) &&
        (!receipt || receipt.receipt !== outcome.receipt)) continue;
    if (receipt) row.acceptedAt = receipt.acceptedAt;
    if (outcome) {
      const {state, at, source, score, confidence, executionState, profile} = outcome;
      row.outcome = {state, at, source, score, confidence, executionState,
        profile: profile && {brand: profile.brand, model: profile.model, modelVersion: profile.modelVersion}};
    }
    if (receipt || outcome) row.verification = 'authenticated';
  } catch {
    // Invalid or incomplete evidence stays unavailable for this attempt.
  }
}
process.stdout.write(JSON.stringify(rows));

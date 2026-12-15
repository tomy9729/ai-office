'use strict';

const {isDeepStrictEqual} = require('node:util');
const defaults = require('../../config/defaults.json');
const modelPolicy = require('../../config/model-policy.json');
const {assessedProfiles, classifySelection, loadInventory, resolveProfiles} = require('../model-selection.cjs');
const {resolveT3Selection} = require('../t3-model-selection.cjs');
const {assert, nonEmpty, object} = require('./input.cjs');

const portableHosts = ['claude', 'antigravity'];
const sameProfile = (left, right) => left.model === right.model && left.reasoning_effort === right.reasoning_effort;
const canRetryBeforeStart = ['quota', 'unavailable', 'runtime_unsupported', 'network', 'tool_failure', 'command_error'];

function nativeAttempts(attempts, selection, profiles) {
  assert(Array.isArray(attempts) && attempts.length < defaults.nativeModelMaxAttempts,
    'Native retry limit reached or invalid history');
  const attempted = new Set();
  for (const [index, attempt] of attempts.entries()) {
    assert(object(attempt) && nonEmpty(attempt.evidence), 'Each attempt requires observed evidence');
    const known = profiles.find(profile => sameProfile(profile, attempt) && profile.tier === attempt.tier);
    const key = JSON.stringify([attempt.model, attempt.reasoning_effort]);
    const {userOverride = {}, promotion} = selection;
    assert(known && !attempted.has(key) &&
      (userOverride?.model == null || userOverride.model === attempt.model) &&
      (userOverride?.reasoning_effort == null || userOverride.reasoning_effort === attempt.reasoning_effort) &&
      (userOverride?.tier == null || userOverride.tier === attempt.tier),
    'Retry history must identify distinct eligible, assessed profiles for the request');
    const exactPair = userOverride?.model != null && userOverride?.reasoning_effort != null && !userOverride.tier;
    const modelOnly = userOverride?.model != null && userOverride?.reasoning_effort == null && !userOverride.tier;
    const initialTier = promotion?.previousTier ?? selection.selectedTier;
    assert(exactPair || (modelOnly ? attempt.tier >= initialTier : attempt.tier === initialTier),
      'Retry history tier conflicts with the classified assignment');
    assert(index === 0 || attempts[0].tier === attempt.tier,
      'Retry history must preserve the previous assignment tier');
    const started = attempt.executionState === 'completed' && attempt.reason === 'insufficient_result';
    const didNotStart = attempt.executionState === 'before_start' && canRetryBeforeStart.includes(attempt.reason);
    assert(started || didNotStart, 'Stop after a denial, unsafe retry or unknown execution');
    attempted.add(key);
  }
  if (selection.promotion && attempts.length) {
    const previous = attempts.at(-1);
    assert(previous.reason === 'insufficient_result' && previous.executionState === 'completed' &&
      previous.tier === selection.promotion.previousTier,
    'Promotion after a retry requires a completed insufficient result at the prior tier');
  }
  return attempted;
}

function select({request, host = 'codex', inventory, capabilities, attempts, exception} = {}) {
  assert(object(request), 'request must be a model selection object');
  if (host === 't3' || host === 't3-code') {
    assert(attempts === undefined && exception === undefined && inventory === undefined,
      'T3 retries and explicit overrides must use the T3 routing request');
    assert(object(request.routing), 'T3 selection requires routing v2');
    const result = resolveT3Selection(request, capabilities);
    const selected = result.candidates[0] ?? null;
    return {...result, selected, deterministicToolPreferred: result.selectedTier === modelPolicy.preferDeterministicToolForTier,
      status: selected ? 'SELECTED' : 'BLOCKED'};
  }
  assert(host === 'codex' || portableHosts.includes(host), 'Unknown selection host');
  if (host === 'antigravity') {
    assert(request.userOverride?.reasoning_effort == null,
      'Antigravity custom agents do not expose a per-agent effort override');
  }
  const liveInventory = inventory ?? (host === 'codex' ? loadInventory() :
    require('../../config/portable-office-models.json')[host]);
  const selection = classifySelection(request);
  const profiles = assessedProfiles(liveInventory);
  const history = attempts ?? [];
  const attempted = nativeAttempts(history, selection, profiles);
  const available = profiles.map(profile => attempted.has(JSON.stringify([profile.model, profile.reasoning_effort]))
    ? {...profile, exclusionReason: 'prior_attempt'} : profile);
  const retryTier = history.length ? selection.promotion?.tier ?? history.at(-1).tier : undefined;
  const result = resolveProfiles(selection, available, retryTier);
  const best = result.candidates[0] ?? null;
  let selected = best;
  if (exception !== undefined) {
    assert(object(exception) && nonEmpty(exception.model) && nonEmpty(exception.reasoning_effort) &&
      nonEmpty(exception.reason) && nonEmpty(exception.evidence),
    'An exception requires an exact eligible model and effort, reason and evidence');
    selected = result.candidates.find(candidate => sameProfile(candidate, exception));
    assert(selected, 'An exception cannot override eligibility, the user request or the retry policy');
  }
  return {...result, assessmentSource: liveInventory.assessment.source, runtimeSource: liveInventory.runtime.source,
    deterministicToolPreferred: result.selectedTier === modelPolicy.preferDeterministicToolForTier, selected, best,
    exception: exception ?? null, attempts: history, status: selected ? 'SELECTED' : 'BLOCKED'};
}

function reuse({selection, existing, required} = {}) {
  assert(Array.isArray(selection?.candidates) && object(existing) && object(required),
    'Reuse requires current selection candidates, the existing agent and assignment requirements');
  assert(nonEmpty(required.role) && nonEmpty(required.scope), 'Required role and scope must be specified');
  const reasons = [];
  if (existing.role !== required.role) reasons.push('role_mismatch');
  if (existing.scope !== required.scope) reasons.push('scope_mismatch');
  const reviewer = ['Reviewer', 'QA'].includes(required.role);
  if (reviewer && (existing.independent !== true || !nonEmpty(existing.independenceEvidence))) {
    reasons.push('independence_unverified');
  }
  const known = nonEmpty(existing.configurationEvidence);
  const candidate = selection.candidates.find(profile => profile.target
    ? isDeepStrictEqual(profile.target, existing.target)
    : sameProfile(profile, existing));
  if (!known || !candidate) reasons.push('configuration_unverified_or_ineligible');
  if (selection.exception && candidate && !sameProfile(selection.selected, candidate)) reasons.push('selection_exception_mismatch');
  if (selection.status === 'BLOCKED') reasons.push('selection_blocked');
  return {reuse: reasons.length === 0, reasons, candidate: known ? candidate ?? null : null};
}

module.exports = {select, reuse};

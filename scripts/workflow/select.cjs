'use strict';

const {isDeepStrictEqual} = require('node:util');
const defaults = require('../../config/defaults.json');
const modelPolicy = require('../../config/model-policy.json');
const {assessedProfiles, classifySelection, loadInventory, resolveProfiles} = require('../model-selection.cjs');
const {resolveT3Selection} = require('../t3-model-selection.cjs');
const {assert, nonEmpty, object} = require('./input.cjs');
const adaptive = require('../adaptive-routing.cjs');
const evidence = require('../routing-evidence.cjs');

const portableHosts = ['claude', 'antigravity'];
const sameProfile = (left, right) => left.model === right.model && left.reasoning_effort === right.reasoning_effort;
function safeClassification(request) {
  const safeEvidence = value => evidence.hashPattern.test(value) ? value : evidence.digest(value);
  const {taskType, taskTypes, similarTaskType, compositeReason, risk, userOverride, promotion, requirements} = request;
  return {taskType, taskTypes, similarTaskType, compositeReason, requirements,
    ...(risk && {risk: {taskType: risk.taskType, evidence: safeEvidence(risk.evidence)}}),
    ...(userOverride && {userOverride: {tier: userOverride.tier, model: userOverride.model,
      reasoning_effort: userOverride.reasoning_effort, evidence: safeEvidence(userOverride.evidence)}}),
    ...(promotion && {promotion: {previousTaskType: promotion.previousTaskType, previousTier: promotion.previousTier,
      tier: promotion.tier, reason: promotion.reason, reusedResult: promotion.reusedResult,
      evidence: safeEvidence(promotion.evidence)}})};
}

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

function select({request, host = 'codex', inventory, capabilities, attempts, exception} = {}, live = false) {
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
  const config = adaptive.configuration();
  const applies = config.mode === 'adaptive';
  const {nativeRouting, routingDecision: pin, ...classification} = request;
  const liveInventory = inventory ?? (host === 'codex' ? loadInventory() :
    require('../../config/portable-office-models.json')[host]);
  const selection = classifySelection(classification);
  const profiles = assessedProfiles(liveInventory);
  const history = attempts ?? [];
  const retryTier = history.length ? selection.promotion?.tier ?? history.at(-1).tier : undefined;
  const currentTier = retryTier ?? selection.selectedTier;
  const {assignmentId, role = null, workSize = null, implementationDecisionIds = []} = nativeRouting ?? {};
  if (applies) {
    assert(!inventory && object(nativeRouting) && nonEmpty(role) &&
      Object.keys(nativeRouting).every(key => ['assignmentId', 'role', 'workSize', 'implementationDecisionIds'].includes(key)),
    'Adaptive native selection requires nativeRouting with the actual role and operator inventory');
    if (role === 'QA') assert(Object.hasOwn(require('../../config/workflow-policy.json').workSize, workSize),
      'Adaptive QA requires the actual work size');
  }
  const build = values => values.map(({model, reasoning_effort, tier, rationale, executionProfile, exclusionReason}) => ({
    model, reasoning_effort, tier, rationale, profile: executionProfile ?? adaptive.profile(host, {
      brand: adaptive.knownBrands[host], model, options: host === 'antigravity' ? {} : {reasoning_effort}
    }),
    target: {model, reasoning_effort}, reason: exclusionReason,
  }));
  const staticAvailable = new Set(profiles.filter(p => !p.exclusionReason).map(p => JSON.stringify([p.model, p.reasoning_effort])));
  let routingEvaluationStatus = config.evaluationStatus;
  let manualProfiles;
  try {
    manualProfiles = config.mode === 'legacy' ? null : adaptive.nativeInventory(host, liveInventory, config, currentTier);
  } catch (error) {
    if (applies || pin) throw error;
    routingEvaluationStatus = 'unavailable';
  }
  const dynamic = manualProfiles ?? Object.entries(liveInventory.runtime.supported).flatMap(([model, efforts]) =>
    efforts.filter(reasoning_effort => host !== 'antigravity' || staticAvailable.has(JSON.stringify([model, reasoning_effort])))
      .map(reasoning_effort => ({model, reasoning_effort, tier: currentTier, rationale: 'Host runtime inventory'})));
  const attemptProfiles = applies ? history.flatMap(({tier}) => dynamic.map(profile => ({...profile, tier}))) : profiles;
  const attempted = nativeAttempts(history, selection, attemptProfiles);
  const available = values => values.map(profile => attempted.has(JSON.stringify([profile.model, profile.reasoning_effort]))
    ? {...profile, exclusionReason: 'prior_attempt'} : profile);
  const result = resolveProfiles(selection, available(profiles), retryTier);
  const best = result.candidates[0] ?? null;
  let legacySelected = best;
  let forced = null;
  if (exception !== undefined) {
    assert(object(exception) && nonEmpty(exception.model) && nonEmpty(exception.reasoning_effort) &&
      nonEmpty(exception.reason) && nonEmpty(exception.evidence),
    'An exception requires an exact eligible model and effort, reason and evidence');
    forced = {model: exception.model, reasoning_effort: exception.reasoning_effort};
    legacySelected = result.candidates.find(candidate => sameProfile(candidate, exception));
    assert(applies || legacySelected, 'An exception cannot override eligibility, the user request or the retry policy');
  }
  let routingDecision;
  let selected = legacySelected ?? null;
  let candidates = result.candidates;
  if (config.mode !== 'legacy' && !routingEvaluationStatus) try {
    const legacy = build(result.candidates);
    if (legacySelected && legacySelected !== best) legacy.sort((a, b) => Number(sameProfile(b, legacySelected)) - Number(sameProfile(a, legacySelected)));
    const independent = role === 'Reviewer' || ['general_code_review', 'deep_important_code_review']
      .some(type => [...selection.taskTypes, selection.similarTaskType].includes(type));
    const implementing = applies && (independent || role === 'QA' && workSize === 'XL')
      ? adaptive.implementationProfiles(implementationDecisionIds) : [];
    const task = adaptive.taskOf(classification, {...selection, selectedTier: currentTier}, role, workSize, host, config);
    const entries = build(available(dynamic)).map(entry => {
      const {model, reasoning_effort, tier} = selection.userOverride ?? {};
      const conflicts = (model && entry.model !== model) || (reasoning_effort && entry.reasoning_effort !== reasoning_effort) ||
        (tier && entry.tier !== tier);
      const sameImplementation = implementing.some(p => p.brand === entry.profile.brand);
      const violatesIndependence = independent ? sameImplementation : role === 'QA' && workSize === 'XL' &&
        implementing.some(p => p.host === host && (p.model === entry.model || p.instanceId === entry.profile.instanceId));
      return {...entry, reason: entry.reason ?? (conflicts ? 'user_override' :
        violatesIndependence ? 'implementing_provider_or_model' : undefined)};
    });
    const recovery = {attempts: history.map(row => ({
      model: row.model, reasoning_effort: row.reasoning_effort, tier: row.tier, executionState: row.executionState,
      reason: row.reason, evidence: 'observed',
    })), ...(forced && {exception: {...forced, reason: 'requested', evidence: 'observed'}})};
    const safe = safeClassification(classification);
    const routing = adaptive.route({request: {...safe, nativeRouting}, selection, task, entries, legacy, config,
      assignmentId, attempts: recovery.attempts, pinned: pin, live, forced, recovery,
      nativeContext: {classification: safe, nativeRouting}});
    routingDecision = routing.routingDecision;
    routingEvaluationStatus = routing.evaluationStatus;
    if (applies) {
      candidates = routing.ordered.map(({model, reasoning_effort, tier, rationale, profile}) =>
        ({model, reasoning_effort, tier, rationale, executionProfile: profile}));
      selected = candidates[0] ?? null;
    }
  } catch (error) {
    if (applies || pin) throw error;
    routingEvaluationStatus = 'unavailable';
  }
  return {...result, ...(routingEvaluationStatus && {routingEvaluationStatus}), ...(applies && {candidates, selectedTier: currentTier}), assessmentSource: liveInventory.assessment.source,
    runtimeSource: liveInventory.runtime.source, ...(routingDecision && {routingDecision}),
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

function guardNative(host, request, pair, actualRole) {
  const config = adaptive.configuration();
  const pin = request.routingDecision;
  if (config.mode !== 'adaptive' && !pin) return false;
  if (config.mode === 'legacy') throw new Error('Routing decision was created under a different mode');
  assert(pin, 'Adaptive native delegation requires a pinned routingDecision');
  const saved = evidence.decision(pin);
  assert(actualRole && actualRole === saved.task.role, 'Native role differs from the routing decision');
  assert(saved.task.host === host && saved.mode === config.mode, 'Native routing host or mode differs from the routing decision');
  const {classification, nativeRouting} = saved.nativeContext ?? {};
  const {selected} = select({host, request: {...classification, nativeRouting, routingDecision: pin}, ...saved.recovery}, true);
  const matches = target => target?.model === pair.model &&
    (host === 'antigravity' || target.reasoning_effort === pair.reasoning_effort);
  assert(matches(selected) && matches(saved.authorized?.target), 'Native target differs from the authorized routing decision');
  if (!evidence.recordGuard(pin, config.mode)) process.stderr.write('AI Office routing evaluation unavailable.\n');
  if (config.mode === 'adaptive') evidence.claim(pin);
  return true;
}

function nativeRole(type) {
  return {'office-planner': 'Planner', 'office-explorer': 'Explorer', 'office-debugger': 'Debugger',
    'office-specialist': 'Specialist', 'office-implementer': 'Implementer', 'office-reviewer': 'Reviewer',
    'office-test-planner': 'TestPlanner', 'office-test-executor': 'TestExecutor', 'office-qa': 'QA'}[type];
}

module.exports = {select, reuse, guardNative, nativeRole};

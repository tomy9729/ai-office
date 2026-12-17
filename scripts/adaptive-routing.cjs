'use strict';

const path = require('node:path');
const evidence = require('./routing-evidence.cjs');
const {object, token, ensure, digest, read, root, event, publish, decision, history, uuidPattern, hashPattern} = evidence;

const version = 'adaptive-routing-v1';
const knownBrands = {codex: 'openai', claude: 'anthropic', claudeAgent: 'anthropic', antigravity: 'google'};
const needsList = values => Array.isArray(values) && values.every(token) && new Set(values).size === values.length;
const preferenceKeys = ['quality', 'speed', 'cost'];
const verification = ['requirements', 'artifact', 'review', 'tests', 'rework'];
const lifecycles = ['discovered', 'provisional', 'evaluating', 'active', 'degraded', 'unavailable', 'retired'];
const configFields = ['mode', 'allowedBrands', 'allowedProfiles', 'halfLifeDays', 'minSamples', 'exploration',
  'learning', 'sensitivity', 'native', 'profiles', 'preferences'];
const profileFields = ['brand', 'model', 'modelVersion', 'harness', 'options', 'instanceId', 'tools', 'modalities',
  'contextTokens', 'capabilities', 'lifecycle', 'available', 'quotaPercent', 'loadPercent', 'cost', 'latencyMs', 'revision'];

function configuration() {
  const mode = process.env.AI_OFFICE_ROUTING_MODE;
  if (mode === 'legacy') return {mode: 'legacy'};
  let input;
  try {
    return loadConfiguration(value => { input = value; });
  } catch (error) {
    if (mode === 'adaptive' || !mode && input?.mode === 'adaptive' ||
      mode && !['shadow', 'legacy'].includes(mode)) throw error;
    return {mode: 'shadow', evaluationStatus: 'unavailable'};
  }
}

function loadConfiguration(onInput) {
  const filename = process.env.AI_OFFICE_ROUTING_CONFIG;
  ensure(!filename || path.isAbsolute(filename), 'Routing config must be an absolute path');
  const input = filename ? read(filename) : {};
  onInput(input);
  ensure(object(input) && Object.keys(input).every(key => configFields.includes(key)), 'Invalid operator routing configuration');
  const config = {mode: 'shadow', halfLifeDays: 30, minSamples: 3, exploration: true, learning: true, sensitivity: 3,
    native: {}, profiles: {}, preferences: {quality: 1, speed: 0, cost: 0}, ...input};
  config.mode = process.env.AI_OFFICE_ROUTING_MODE ?? config.mode;
  ensure(['legacy', 'shadow', 'adaptive'].includes(config.mode) &&
    Number.isFinite(config.halfLifeDays) && config.halfLifeDays >= 1 && config.halfLifeDays <= 365 &&
    Number.isInteger(config.minSamples) && config.minSamples >= 2 && config.minSamples <= 50 &&
    Number.isFinite(config.sensitivity) && config.sensitivity >= 0 && config.sensitivity <= 6 &&
    typeof config.exploration === 'boolean' && typeof config.learning === 'boolean' &&
    object(config.native) && object(config.profiles) && object(config.preferences) &&
    Object.keys(config.preferences).every(key => preferenceKeys.includes(key) &&
      Number.isFinite(config.preferences[key]) && config.preferences[key] >= 0 && config.preferences[key] <= 1) &&
    (config.allowedBrands === undefined || needsList(config.allowedBrands)) &&
    (config.allowedProfiles === undefined || Array.isArray(config.allowedProfiles) &&
      config.allowedProfiles.every(id => typeof id === 'string' && hashPattern.test(id))),
  'Invalid operator routing configuration values');
  if (config.mode === 'adaptive') ensure(root(), 'Adaptive routing requires AI_OFFICE_ROUTING_STATE_DIRECTORY');
  return config;
}

function profile(host, raw) {
  const {brand, model, modelVersion = null, revision = null, harness = host, options = {}, instanceId = host,
    tools = [], modalities = [], contextTokens = null, capabilities = {}, lifecycle = 'provisional', available = true,
    quotaPercent = null, loadPercent = null, cost = null, latencyMs = null} = raw;
  ensure([brand, model, harness, instanceId].every(token) && (modelVersion === null || token(modelVersion)) &&
    (revision === null || token(revision)) && object(options) &&
    Object.entries(options).every(([key, value]) => token(key) && token(value)) &&
    needsList(tools) && needsList(modalities) && (contextTokens === null || Number.isSafeInteger(contextTokens) && contextTokens > 0) &&
    object(capabilities) && Object.entries(capabilities).every(([key, value]) => token(key) &&
      Number.isFinite(value) && value >= 0 && value <= 1) && lifecycles.includes(lifecycle) && typeof available === 'boolean' &&
    [quotaPercent, loadPercent].every(value => value === null || Number.isFinite(value) && value >= 0 && value <= 100) &&
    [cost, latencyMs].every(value => value === null || Number.isFinite(value) && value >= 0), 'Invalid runtime execution profile');
  const identity = {brand, model, modelVersion, revision, host, harness, options, tools: [...tools].sort(),
    modalities: [...modalities].sort()};
  return {profileId: digest(identity), ...identity, instanceId, contextTokens, capabilities, lifecycle, available, quotaPercent,
    loadPercent, cost, latencyMs};
}

function taskOf(request, selection, role, workSize, host, config) {
  const required = request.requirements ?? {};
  const allowed = ['capabilities', 'tools', 'modalities', 'contextTokens', 'risk', 'verification', 'preferences',
    'project', 'environment', 'maxCost', 'maxLatencyMs'];
  ensure(object(required) && Object.keys(required).every(key => allowed.includes(key)), 'Invalid task requirements');
  const types = [...selection.taskTypes].sort();
  const defaultCapabilities = Object.fromEntries(types.map(type => [type, {weight: 1, minimum: 0}]));
  const {capabilities = defaultCapabilities, tools = [], modalities = [], contextTokens = 0, risk = 'low',
    verification: checks = ['requirements', 'artifact'], preferences = {}, project = null, environment = null,
    maxCost = null, maxLatencyMs = null} = required;
  ensure(object(capabilities) && Object.keys(capabilities).length && Object.entries(capabilities).every(([key, value]) =>
    token(key) && object(value) && Object.keys(value).every(field => ['weight', 'minimum'].includes(field)) &&
    Number.isFinite(value.weight) && value.weight > 0 && value.weight <= 10 &&
    Number.isFinite(value.minimum) && value.minimum >= 0 && value.minimum <= 1) &&
    needsList(tools) && needsList(modalities) && Number.isSafeInteger(contextTokens) && contextTokens >= 0 &&
    ['low', 'medium', 'high'].includes(risk) && needsList(checks) && checks.every(key => verification.includes(key)) &&
    object(preferences) && Object.keys(preferences).every(key => preferenceKeys.includes(key) &&
      Number.isFinite(preferences[key]) && preferences[key] >= 0 && preferences[key] <= 1) &&
    (project === null || token(project)) && (environment === null || token(environment)) &&
    [maxCost, maxLatencyMs].every(value => value === null || Number.isFinite(value) && value >= 0),
  'Invalid task capability, risk, verification or operating requirement');
  const taskTier = selection.selectedTier;
  const high = risk === 'high' || !!selection.risk || selection.baseTier === 'T5' || taskTier === 'T5' ||
    workSize === 'XL' && ['Reviewer', 'QA'].includes(role);
  const effectiveRisk = high ? 'high' : risk === 'medium' || taskTier === 'T4' ? 'medium' : 'low';
  const verificationChecks = new Set(['requirements', 'artifact', ...checks]);
  if (role === 'Reviewer' || (workSize === 'XL' && role === 'QA')) verificationChecks.add('review');
  if (role === 'TestExecutor') verificationChecks.add('tests');
  return {types, role, workSize, host, taskTier, tierReason: selection.decision, capabilities, tools: [...tools].sort(),
    modalities: [...modalities].sort(), contextTokens, risk: effectiveRisk, verification: [...verificationChecks].sort(),
    preferences: {...config.preferences, ...preferences}, project, environment, maxCost, maxLatencyMs};
}

function operatingExclusion(candidate, task, config) {
  if (!candidate.available || ['retired', 'unavailable'].includes(candidate.lifecycle)) return candidate.lifecycle === 'retired'
    ? 'retired' : 'unavailable';
  if (config.allowedBrands && !config.allowedBrands.includes(candidate.brand)) return 'brand_not_allowed';
  if (config.allowedProfiles && !config.allowedProfiles.includes(candidate.profileId)) return 'profile_not_allowed';
  if (candidate.quotaPercent === 0) return 'quota_exhausted';
  if (!task.tools.every(tool => candidate.tools.includes(tool))) return 'required_tool_unavailable';
  if (!task.modalities.every(modality => candidate.modalities.includes(modality))) return 'required_modality_unavailable';
  if (task.contextTokens > (candidate.contextTokens ?? 0)) return 'context_limit';
  if (task.maxCost !== null && (candidate.cost === null || candidate.cost > task.maxCost)) return 'cost_limit';
  if (task.maxLatencyMs !== null && (candidate.latencyMs === null || candidate.latencyMs > task.maxLatencyMs)) return 'latency_limit';
  if (Object.entries(task.capabilities).some(([key, {minimum}]) => (candidate.capabilities[key] ?? 0) < minimum)) {
    return 'required_capability_unverified';
  }
}

function aggregate(rows, task, now, halfLifeDays, sameProfile) {
  let weight = 0;
  let success = 0;
  let comparable = 0;
  for (const row of rows) {
    if (row.task.taskTier !== task.taskTier) continue;
    const taskMatch = task.types.some(type => row.task.types.includes(type));
    const capabilities = Object.entries(task.capabilities);
    const capabilityOverlap = capabilities.reduce((sum, [key, needs]) =>
      sum + (Object.hasOwn(row.task.capabilities, key) ? needs.weight : 0), 0) /
      capabilities.reduce((sum, [, needs]) => sum + needs.weight, 0);
    const context = (taskMatch ? 1 : 0.25) * capabilityOverlap * (row.task.risk === task.risk ? 1 : 0.2) *
      (row.task.role === task.role ? 1 : 0.5) * (row.task.host === task.host ? 1 : 0.5) *
      (row.task.project === task.project && row.task.environment === task.environment ? 1 : 0.7);
    const recency = 2 ** (-Math.max(0, now - Date.parse(row.at)) / (86400000 * halfLifeDays));
    const mass = context * recency * row.confidence * (row.profile.modelVersion ? 1 : 0.6);
    weight += mass;
    success += mass * row.score;
    if (taskMatch && context >= 0.9 && recency >= 0.5 && row.state === 'verified_success' &&
      task.verification.every(key => row.evidence?.checks?.[key] === 1)) comparable++;
  }
  const prior = sameProfile ? 4 : 8;
  return {quality: (0.5 * prior + success) / (prior + weight), confidence: weight / (prior + weight),
    effectiveSamples: weight, verifiedComparable: comparable};
}

function draw(seed, key) {
  return (parseInt(digest([seed, key]).slice(0, 12), 16) + 1) / (2 ** 48 + 1);
}

function evaluate({entries, task, config, evidenceRows = [], now = Date.now(), seed, forced = null}) {
  const excluded = [];
  const candidates = [];
  const brands = new Map();
  for (const entry of entries) {
    const p = entry.profile;
    const key = [p.profileId, p.instanceId];
    const reason = entry.reason ?? operatingExclusion(p, task, config);
    if (reason) {
      excluded.push({key, brand: p.brand, model: p.model, reason});
      continue;
    }
    const exact = aggregate(evidenceRows.filter(row => row.profile.profileId === p.profileId), task, now, config.halfLifeDays, true);
    if (!brands.has(p.brand)) {
      brands.set(p.brand, aggregate(evidenceRows.filter(row => row.profile.brand === p.brand), task, now, config.halfLifeDays, false));
    }
    if (task.risk === 'high' && (!p.modelVersion || exact.verifiedComparable < config.minSamples || exact.quality < 0.6 ||
      p.lifecycle === 'degraded')) {
      excluded.push({key, brand: p.brand, model: p.model, reason: 'insufficient_high_risk_quality'});
      continue;
    }
    const quality = exact.quality + 0.25 * (1 - exact.confidence) * (brands.get(p.brand).quality - 0.5);
    const preferences = task.preferences;
    const utility = (preferences.quality ?? 1) * quality + 0.04 * (
      (preferences.speed ?? 0) * (p.latencyMs === null ? 0 : 1 / (1 + p.latencyMs / 1000)) +
      (preferences.cost ?? 0) * (p.cost === null ? 0 : 1 / (1 + p.cost)) +
      (p.quotaPercent === null ? 0 : (p.quotaPercent - 50) / 100) -
      (p.loadPercent === null ? 0 : (p.loadPercent - 50) / 100));
    const lifecycle = ['active', 'degraded'].includes(p.lifecycle) ? p.lifecycle :
      exact.verifiedComparable >= config.minSamples ? 'active' : exact.effectiveSamples > 0 ? 'evaluating' : p.lifecycle;
    candidates.push({...entry, key, quality, confidence: exact.confidence, effectiveSamples: exact.effectiveSamples,
      verifiedComparable: exact.verifiedComparable, lifecycle, utility});
  }
  const top = Math.max(...candidates.map(candidate => candidate.quality));
  const tolerance = {low: 0.25, medium: 0.12, high: 0.08}[task.risk];
  const eligible = candidates.filter(candidate => {
    if (top - candidate.quality <= tolerance &&
      (candidate.quality >= 0.35 || candidate.confidence < 0.5)) return true;
    const {key, profile: p} = candidate;
    excluded.push({key, brand: p.brand, model: p.model, reason: 'quality_floor'});
    return false;
  });
  const brandNames = [...new Set(eligible.map(candidate => candidate.profile.brand))].sort();
  const epsilon = config.exploration ? {T1: 0, T2: 0.2, T3: 0.12, T4: 0.05, T5: 0}[task.taskTier] ?? 0 : 0;
  const safeExploration = task.risk === 'low' || task.risk === 'medium' && top >= 0.6 ? epsilon : 0;
  const weights = brandNames.map(brand => Math.exp(config.sensitivity * (brands.get(brand).quality - 0.5)));
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  const probabilities = brandNames.map((brand, index) => ({brand, initial: 1 / brandNames.length,
    expected: (1 - safeExploration) * weights[index] / total + safeExploration / brandNames.length, ...brands.get(brand)}));
  const exploring = !!safeExploration && draw(seed, 'explore') <= safeExploration;
  const brandRank = new Map(brandNames.map((brand, index) => [brand,
    -Math.log(draw(seed, ['brand', brand])) / (exploring ? 1 : weights[index])]));
  const independent = candidate => Number(candidate.independent === true);
  eligible.sort((a, b) => independent(b) - independent(a) ||
    brandRank.get(a.profile.brand) - brandRank.get(b.profile.brand) ||
    (exploring ? a.effectiveSamples - b.effectiveSamples : 0) ||
    b.utility - a.utility || draw(seed, a.key) - draw(seed, b.key));
  if (forced) eligible.sort((a, b) => Number(digest(b.target) === digest(forced)) - Number(digest(a.target) === digest(forced)));
  return {eligible, excluded, probabilities, exploring, explorationRate: safeExploration};
}

function descriptor(candidate) {
  if (!candidate) return null;
  const {profileId, brand, model, modelVersion, instanceId, options} = candidate.profile;
  return {profileId, brand, model, modelVersion, instanceId, options, target: candidate.target};
}

function retryAuthorized(host, assignmentId, attempts) {
  const attempt = attempts.length;
  if (!attempt) return;
  const previous = decision(digest([version, host, assignmentId, attempt - 1]));
  const submitted = attempts.at(-1);
  const execution = evidence.observedOutcome(previous.id);
  const target = submitted.target ?? {model: submitted.model, reasoning_effort: submitted.reasoning_effort};
  ensure(previous.authorized && digest(previous.authorized.target) === digest(target) &&
    execution && execution.executionState === submitted.executionState && (
      submitted.executionState === 'completed' && execution.state === 'quality_failure' ||
      submitted.executionState === 'before_start' && execution.state === 'infrastructure_failure'),
  'Reconcile the previous dispatch and outcome before retrying');
}

function route(input) {
  if (input.config.evaluationStatus) return {ordered: input.legacy, evaluationStatus: input.config.evaluationStatus};
  try {
    return routeDecision(input);
  } catch (error) {
    if (input.config.mode !== 'shadow' || input.pinned && input.task.host !== 't3') throw error;
    return {ordered: input.legacy, evaluationStatus: 'unavailable'};
  }
}

function routeDecision({request, task, entries, legacy, config, assignmentId, attempts = [], pinned = null, live = false,
  forced = null, recovery = null, nativeContext = null}) {
  if (config.mode === 'legacy') return {ordered: legacy};
  const attempt = attempts.length;
  const adaptive = config.mode === 'adaptive';
  ensure(!adaptive || uuidPattern.test(assignmentId), 'Adaptive routing requires a lowercase UUID v4 assignment ID');
  const hasStore = !!root() && uuidPattern.test(assignmentId);
  const id = hasStore ? digest([version, task.host, assignmentId, attempt]) : null;
  const requestFingerprint = digest({request, attempts, forced, task, mode: config.mode});
  const policyFingerprint = digest({version, minSamples: config.minSamples, halfLifeDays: config.halfLifeDays,
    sensitivity: config.sensitivity, exploration: config.exploration, learning: config.learning});
  const restore = saved => {
    ensure(saved.id === id && saved.requestFingerprint === requestFingerprint && saved.policyFingerprint === policyFingerprint,
      'Routing decision context or policy changed; use a fresh assignment after reconciling any dispatch');
    const accepted = saved.authorized;
    const liveCandidates = adaptive ? entries : legacy;
    const matching = accepted && liveCandidates.find(candidate => candidate.profile.profileId === accepted.profileId &&
      digest(candidate.target) === digest(accepted.target) && (!adaptive ||
        (!candidate.reason && !operatingExclusion(candidate.profile, task, config))));
    ensure(!accepted || matching, 'Pinned profile is no longer authorized or executable');
    const alternatives = liveCandidates.filter(candidate => !candidate.reason &&
      (!adaptive || !operatingExclusion(candidate.profile, task, config)) &&
      saved.alternatives.some(option => option.profileId === candidate.profile.profileId && digest(option.target) === digest(candidate.target)));
    return {ordered: matching ? [matching, ...alternatives.filter(entry => entry !== matching)] : [],
      routingDecision: saved};
  };
  if (pinned) return restore(decision(pinned));
  if (live && adaptive) throw new Error('Adaptive delegation requires a pinned routing decision');
  if (adaptive) retryAuthorized(task.host, assignmentId, attempts);
  if (id && event('decisions', id)) return restore(decision(id));
  const evidenceRows = config.learning ? history() : [];
  const evaluation = evaluate({entries, task, config, evidenceRows, seed: assignmentId ?? digest(task), forced});
  if (forced && !evaluation.eligible.some(candidate => digest(candidate.target) === digest(forced)) && adaptive) {
    throw new Error('Requested exception cannot override adaptive eligibility');
  }
  const ordered = adaptive ? evaluation.eligible : legacy;
  const snapshot = {id, version, mode: config.mode, assignmentId: assignmentId ?? null, attempt,
    at: id ? new Date().toISOString() : null, task, requestFingerprint, policyFingerprint, recovery, nativeContext,
    inventoryVersion: digest(entries.map(entry => [entry.profile, entry.reason]).sort((a, b) => digest(a).localeCompare(digest(b)))),
    evaluationSnapshotId: digest(evidenceRows.map(row => row.integrity)), predicted: descriptor(evaluation.eligible[0]),
    authorized: descriptor(ordered[0]), alternatives: ordered.map(descriptor), exclusions: evaluation.excluded,
    probabilities: evaluation.probabilities, exploring: evaluation.exploring, explorationRate: evaluation.explorationRate,
    evaluations: evaluation.eligible.map(candidate => ({...descriptor(candidate), lifecycle: candidate.lifecycle,
      quality: candidate.quality, confidence: candidate.confidence, effectiveSamples: candidate.effectiveSamples,
      verifiedComparable: candidate.verifiedComparable}))};
  return id && snapshot.authorized ? restore(publish('decisions', id, {...snapshot, integrity: digest(snapshot)})) :
    {ordered, routingDecision: snapshot};
}

function nativeInventory(host, inventory, config, tier) {
  const manual = config.native[host];
  if (manual === undefined) return null;
  ensure(object(manual) && manual.schemaVersion === 1 && ['operator', 'runtime-export'].includes(manual.source) &&
    Array.isArray(manual.profiles), 'Invalid native routing inventory');
  const seen = new Set();
  return manual.profiles.map(raw => {
    ensure(object(raw) && Object.keys(raw).every(key => profileFields.includes(key)) && object(raw.options) &&
      (host === 'antigravity' ? Object.keys(raw.options).length === 0 :
        Object.keys(raw.options).length === 1 && token(raw.options.reasoning_effort)), 'Invalid native model/effort inventory entry');
    ensure(host !== 'antigravity' || Object.hasOwn(inventory.runtime.supported, raw.model),
      'Antigravity inventory must match an installed role variant');
    const p = profile(host, raw);
    const reasoning_effort = raw.options.reasoning_effort ?? inventory.runtime.supported[raw.model][0];
    const key = digest([raw.model, reasoning_effort]);
    ensure(!seen.has(key), 'Native runtime provides ambiguous model and effort identity');
    seen.add(key);
    return {model: raw.model, reasoning_effort, tier, rationale: 'Operator-verified host inventory', executionProfile: p};
  });
}

function implementationProfiles(ids) {
  ensure(Array.isArray(ids) && ids.length && ids.every(id => typeof id === 'string' && hashPattern.test(id)),
    'Independent review requires verified implementation decision IDs');
  return ids.map(id => {
    const selected = decision(id);
    const observed = evidence.observedOutcome(id);
    ensure(selected.task.role === 'Implementer' && observed?.profile && observed.executionState === 'completed' &&
      observed.profile.profileId === selected.authorized?.profileId,
    'Independent review requires observed implementation provenance');
    return observed.profile;
  });
}

module.exports = {version, knownBrands, configuration, profile, taskOf, operatingExclusion, evaluate, route,
  nativeInventory, implementationProfiles};

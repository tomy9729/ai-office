const fs = require('node:fs');
const path = require('node:path');
const policy = require('../config/model-policy.json');

const tierOrder = Object.keys(policy.tiers);
const fixedTiers = new Map(Object.entries(policy.taskTypes).flatMap(
  ([tier, tasks]) => Object.keys(tasks).map(taskType => [taskType, tier])
));
const rank = tier => tierOrder.indexOf(tier);
const nonEmpty = value => typeof value === 'string' && value.trim().length > 0;
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);

function requireValue(condition, message) {
  if (!condition) throw new Error(message);
}

function readJson(filename) {
  return JSON.parse(fs.readFileSync(filename, 'utf8').replace(/^\uFEFF/, ''));
}

function loadInventory(inventoryPath = path.join(__dirname, '../config/model-inventory.json')) {
  return readJson(inventoryPath);
}

function assessedProfiles(inventory) {
  requireValue(inventory?.schemaVersion === 1 && nonEmpty(inventory.runtime?.source) &&
    object(inventory.runtime.supported), 'Invalid runtime inventory');
  requireValue(nonEmpty(inventory.assessment?.source) &&
    Array.isArray(inventory.assessment.profiles), 'Invalid profile assessment');

  const supported = new Map(Object.entries(inventory.runtime.supported));
  for (const [model, efforts] of supported) {
    requireValue(nonEmpty(model) && Array.isArray(efforts) && efforts.length > 0 &&
      efforts.every(nonEmpty) && new Set(efforts).size === efforts.length,
    'Invalid effort list for model ' + model);
  }
  const assessed = new Set();
  return inventory.assessment.profiles.map(profile => {
    requireValue(nonEmpty(profile?.model) && nonEmpty(profile.reasoning_effort) &&
      rank(profile.tier) >= 0 && nonEmpty(profile.rationale), 'Invalid assessed profile');
    const pairKey = JSON.stringify([profile.model, profile.reasoning_effort]);
    requireValue(!assessed.has(pairKey), 'A model and effort pair has more than one assessment');
    assessed.add(pairKey);
    return supported.get(profile.model)?.includes(profile.reasoning_effort)
      ? profile : {...profile, exclusionReason: 'runtime_unsupported'};
  });
}

function classifySelection(request) {
  requireValue(object(request), 'Selection must be an object');
  requireValue((request.taskType != null) !== (request.taskTypes != null),
    'Provide exactly one of taskType and taskTypes');
  const taskTypes = request.taskType != null ? [request.taskType] : request.taskTypes;
  requireValue(Array.isArray(taskTypes) && taskTypes.every(nonEmpty) &&
    taskTypes.length >= (request.taskType != null ? 1 : 2) &&
    new Set(taskTypes).size === taskTypes.length,
  'Provide a task type or at least two distinct composite task types');

  const unregisteredTasks = taskTypes.filter(type => !fixedTiers.has(type));
  const {similarTaskType, compositeReason, risk, userOverride, promotion} = request;
  if (similarTaskType != null) {
    requireValue(unregisteredTasks.length === 1 && fixedTiers.has(similarTaskType),
      'A similar task must be a registered type for the single unregistered task');
  }
  const componentTiers = taskTypes.map(type => (
    fixedTiers.get(type) ?? fixedTiers.get(similarTaskType) ?? policy.defaultTier
  ));
  if (new Set(componentTiers).size > 1 || compositeReason != null) {
    requireValue(taskTypes.length > 1 && nonEmpty(compositeReason) &&
      Object.hasOwn(policy.compositeReasons, compositeReason),
    'Mixed-tier tasks must be split or include an approved compositeReason');
  }
  const baseTier = componentTiers.reduce((highest, tier) => rank(tier) > rank(highest) ? tier : highest);
  const taskType = taskTypes[componentTiers.indexOf(baseTier)];
  const unregisteredTask = unregisteredTasks[0] ?? null;

  if (risk != null) {
    requireValue(object(risk) && policy.highRiskTaskTypes.includes(risk.taskType) &&
      nonEmpty(risk.evidence), 'A high-risk classification requires a listed task type and evidence');
  }
  if (userOverride != null) {
    requireValue(object(userOverride) &&
      (userOverride.model != null || userOverride.tier != null) &&
      (userOverride.model == null || nonEmpty(userOverride.model)) &&
      (userOverride.tier == null || rank(userOverride.tier) >= 0) &&
      (userOverride.reasoning_effort == null || nonEmpty(userOverride.reasoning_effort)) &&
      nonEmpty(userOverride.evidence), 'A user override requires a valid model or tier and user request evidence');
  }

  const orderedDecisions = {
    user_override: userOverride != null,
    high_risk: risk != null,
    fixed_mapping: taskTypes.length === 1 && unregisteredTask === null,
    composite: taskTypes.length > 1,
    similar_mapping: similarTaskType != null,
    unregistered_default: true,
  };
  let decision = policy.precedence.find(rule => orderedDecisions[rule]);
  let selectedTier = userOverride?.tier ?? fixedTiers.get(risk?.taskType) ?? baseTier;

  if (promotion != null) {
    requireValue(object(promotion) && nonEmpty(promotion.previousTaskType) &&
      rank(promotion.previousTier) >= 0 && rank(promotion.tier) >= 0 &&
      nonEmpty(promotion.reason) && Object.hasOwn(policy.promotionReasons, promotion.reason) &&
      nonEmpty(promotion.evidence) && typeof promotion.reusedResult === 'boolean',
    'Promotion requires the prior task and tier, target tier, permitted reason, evidence and reuse decision');

    const previousBaseTier = fixedTiers.get(promotion.previousTaskType);
    const tierIncrease = rank(promotion.tier) - rank(promotion.previousTier);
    requireValue(tierIncrease > 0 && rank(promotion.tier) >= rank(selectedTier) &&
      (previousBaseTier == null || rank(promotion.previousTier) >= rank(previousBaseTier)),
    'A promotion must raise the prior tier and satisfy the current task mapping');
    const reclassified = promotion.previousTaskType !== taskType;
    requireValue(reclassified
      ? fixedTiers.get(taskType) === promotion.tier
      : tierIncrease === 1, 'Multi-tier promotion requires reclassification to a distinct mapped task');

    requireValue(userOverride?.tier == null || userOverride.tier === promotion.tier,
      'An explicit user tier must agree with the promotion tier');
    if (userOverride == null) decision = reclassified ? 'reclassification' : 'promotion';
    selectedTier = promotion.tier;
  }

  return {
    taskType, taskTypes, baseTier, selectedTier, decision,
    unregisteredTask, unregisteredTasks, similarTaskType: similarTaskType ?? null,
    compositeReason: compositeReason ?? null, risk: risk ?? null, promotion: promotion ?? null,
    userOverride: userOverride ?? null,
  };
}

function resolveProfiles(selection, profiles, retryTier) {
  const {userOverride, promotion, selectedTier: effectiveTier} = selection;
  const {model, reasoning_effort, tier: explicitTier} = userOverride ?? {};
  const modelOnly = model != null && reasoning_effort == null && explicitTier == null;
  const exactPair = model != null && reasoning_effort != null && explicitTier == null && promotion == null;
  const exactTier = retryTier ?? effectiveTier;
  const matchingProfiles = profiles.filter(profile => (
    (model == null || profile.model === model) &&
    (reasoning_effort == null || profile.reasoning_effort === reasoning_effort)
  ));
  const tierExclusion = profile => {
    if (modelOnly && rank(profile.tier) < rank(effectiveTier)) return 'tier_too_low';
    if ((retryTier != null && profile.tier !== retryTier) ||
      (!modelOnly && !exactPair && profile.tier !== effectiveTier)) return 'tier_mismatch';
  };
  const usable = matchingProfiles.filter(profile => !profile.exclusionReason && !tierExclusion(profile));
  let selectedTier = effectiveTier;
  let candidates = usable;
  if (modelOnly) {
    selectedTier = tierOrder.find(tier => usable.some(profile => profile.tier === tier)) ?? null;
    candidates = usable.filter(profile => profile.tier === selectedTier);
  } else if (exactPair) {
    const candidateTiers = new Set(usable.map(profile => profile.tier));
    selectedTier = candidateTiers.size === 1 ? usable[0].tier : null;
  }
  if (candidates.length) return {...selection, selectedTier, candidates};

  const describe = ({model, tier, reasoning_effort, providerInstanceId}) => ({
    model, tier, reasoning_effort, ...(providerInstanceId === undefined ? {} : {providerInstanceId}),
  });
  const excludedProfiles = model != null || reasoning_effort != null
    ? matchingProfiles : matchingProfiles.filter(profile => profile.tier === exactTier);
  const exclusions = excludedProfiles.map(profile => ({
    ...describe(profile), reason: tierExclusion(profile) ?? profile.exclusionReason,
  }));
  if (!exclusions.length) {
    exclusions.push({
      ...(model == null ? {} : {model}),
      ...(reasoning_effort == null ? {} : {reasoning_effort}),
      tier: exactTier, reason: 'not_in_policy',
    });
  }

  const available = profiles.filter(profile => !profile.exclusionReason && !tierExclusion(profile));
  const sameModelTier = model != null && explicitTier == null && promotion == null && retryTier == null
    ? tierOrder.slice(rank(effectiveTier)).find(tier => available.some(profile => profile.model === model && profile.tier === tier))
    : undefined;
  const alternatives = available.filter(profile => profile.tier === exactTier || (
    profile.model === model && profile.tier === sameModelTier
  )).map(describe);
  return {...selection, selectedTier: selectedTier ?? retryTier ?? (promotion != null ? effectiveTier : null),
    candidates, exclusions, alternatives};
}

function resolveSelection(request, inventory = loadInventory()) {
  return resolveProfiles(classifySelection(request), assessedProfiles(inventory));
}

function validateSelection(request, pair, inventory) {
  const result = resolveSelection(request, inventory);
  requireValue(nonEmpty(pair?.model) && nonEmpty(pair.reasoning_effort),
    'An explicit model and reasoning_effort are required');
  requireValue(result.candidates.length > 0,
    'No supported assessed profile for the requested tier, model or effort');
  const profile = result.candidates.find(candidate => (
    candidate.model === pair.model && candidate.reasoning_effort === pair.reasoning_effort
  ));
  requireValue(profile,
    'Model and reasoning_effort are ineligible for this selection' +
      (result.selectedTier ? ' (' + result.selectedTier + ')' : '') + '. Use a supported assessed pair from candidates');
  return {...result, selectedTier: profile.tier, model: profile.model, reasoning_effort: profile.reasoning_effort};
}

function validateAntigravitySelection(request, model) {
  requireValue(request?.userOverride?.reasoning_effort == null && request?.reasoning_effort == null,
    'Antigravity custom agents do not expose a per-agent effort override');
  const {antigravity} = require('../config/portable-office-models.json');
  const result = resolveSelection(request, antigravity);
  const eligible = [...new Set(result.candidates.map(candidate => candidate.model))];
  requireValue(eligible.includes(model), 'Antigravity role model is ineligible' +
    (result.selectedTier ? ' for ' + result.selectedTier : '') +
    (eligible.length ? '. Use ' + eligible.join(' or ') : '. No supported model matches the selection'));
  return {...result, model};
}

if (require.main === module) {
  try {
    const [command, selectionPath, thirdArg, ...extra] = process.argv.slice(2);
    const runtimeOption = command === 'task-name' ? extra[0] : thirdArg;
    const runtime = runtimeOption?.startsWith('--runtime=') ? runtimeOption.slice('--runtime='.length) : null;
    const inventories = runtime !== null ? require('../config/portable-office-models.json') : {};
    requireValue(runtime === null || Object.hasOwn(inventories, runtime), 'Runtime must be claude or antigravity');
    if (command === 'task-name') {
      requireValue(selectionPath && thirdArg && extra.length === (runtime ? 1 : 0),
        'Usage: node scripts/model-selection.cjs task-name <selection.json> <base> [--runtime=claude|antigravity]');
      const { taskName } = require('./spawn-task-selection.cjs');
      const { model, reasoning_effort, reason, ...request } = readJson(selectionPath);
      if (!request.routingDecision) resolveSelection(request, inventories[runtime]);
      process.stdout.write(taskName(thirdArg, request) + '\n');
      return;
    }
    requireValue(['candidates', 'validate'].includes(command) && selectionPath && extra.length === 0,
      'Usage: node scripts/model-selection.cjs <candidates|validate> <selection.json> [inventory.json|--runtime=claude|antigravity]');
    const request = readJson(selectionPath);
    const inventory = runtime ? inventories[runtime] : loadInventory(thirdArg);
    const result = command === 'candidates'
      ? resolveSelection(request, inventory)
      : runtime === 'antigravity'
        ? validateAntigravitySelection(request, request.model)
        : validateSelection(request, request, inventory);
    process.stdout.write(JSON.stringify(result, null, 2) + '\n');
  } catch (err) {
    process.stderr.write(err.message + '\n');
    process.exitCode = 1;
  }
}

module.exports = {loadInventory, assessedProfiles, classifySelection, resolveProfiles, resolveSelection, validateSelection, validateAntigravitySelection};

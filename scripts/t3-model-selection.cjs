const fs = require('node:fs');
const {createHash} = require('node:crypto');
const {isDeepStrictEqual} = require('node:util');
const {classifySelection, resolveProfiles} = require('./model-selection.cjs');
const {tiers} = require('../config/model-policy.json');
const adaptive = require('./adaptive-routing.cjs');
const evidence = require('./routing-evidence.cjs');
const {digest, event, token} = evidence;
const reasoningOptions = {codex: 'reasoningEffort', claudeAgent: 'effort', antigravity: 'thought_level'};

const NO_REASONING = '__t3_no_reasoning_option__';
const nonEmpty = value => typeof value === 'string' && value.trim().length > 0;
const driverKinds = ['codex', 'claudeAgent', 'antigravity'];
const assignmentIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const hasOnly = (value, fields) => object(value) && Object.keys(value).every(key => fields.includes(key));
const {workSize: workTiers} = require('../config/workflow-policy.json');
const reviewTypes = ['general_code_review', 'deep_important_code_review'];

function targetOf(profile) {
  const {providerInstanceId, model, reasoning} = profile;
  return {providerInstanceId, model, options: reasoning ? {[reasoning.id]: reasoning.value} : {}};
}

function blockedByAttempt(target, attempt) {
  if (attempt.target.providerInstanceId !== target.providerInstanceId) return false;
  if (attempt.reason === 'unavailable') return true;
  if (attempt.reason === 'quota') return attempt.target.model === target.model;
  return isDeepStrictEqual(target, attempt.target);
}

function validateAttempts(request, selection, policy, profiles, providers) {
  const {attempts = []} = request.routing;
  if (!Array.isArray(attempts) || attempts.length >= policy.maxAttempts) {
    throw new Error('Routing attempt limit reached or invalid history. Stop and report the attempts.');
  }
  const {promotion, userOverride} = selection;
  let promoted = false;
  for (const [i, attempt] of attempts.entries()) {
    if (!hasOnly(attempt, ['tier', 'target', 'reason', 'executionState', 'evidence']) ||
        !nonEmpty(attempt.evidence) || !hasOnly(attempt.target, ['model', 'options', 'providerInstanceId']) ||
        !nonEmpty(attempt.target.providerInstanceId)) {
      throw new Error('Each routing attempt requires its tier, exact target, outcome, executionState and evidence.');
    }
    const {target, tier, reason, executionState} = attempt;
    const provider = providers.find(p => p.providerInstanceId === target.providerInstanceId);
    const knownProfile = profiles.some(profile => profile.tier === tier &&
      (!provider || provider.driverKind === profile.driverKind) &&
      isDeepStrictEqual(targetOf({...profile, providerInstanceId: target.providerInstanceId}), target));
    if (!knownProfile || (request.providerInstanceId && request.providerInstanceId !== target.providerInstanceId) ||
        (userOverride?.model && userOverride.model !== target.model) ||
        (userOverride?.reasoning_effort && !Object.values(target.options).includes(userOverride.reasoning_effort)) ||
        (userOverride?.tier && userOverride.tier !== tier && !promotion)) {
      throw new Error('Routing attempt must identify an assessed exact target consistent with the request.');
    }
    if (attempts.slice(0, i).some(previous => blockedByAttempt(target, previous))) {
      throw new Error('Routing attempt repeats a previously excluded target.');
    }
    if (!(['quota', 'unavailable', 'runtime_unsupported'].includes(reason) && executionState === 'before_start') &&
        !(reason === 'insufficient_result' && executionState === 'completed')) {
      throw new Error('Stop routing after a denial, partial or unknown execution, or unsupported failure outcome.');
    }
    const nextTier = attempts[i + 1]?.tier ?? (promotion ? promotion.tier : tier);
    if (nextTier !== tier) {
      if (promoted || !promotion || reason !== 'insufficient_result' || promotion.previousTier !== tier ||
          promotion.tier !== nextTier || Number(nextTier.slice(1)) !== Number(tier.slice(1)) + 1) {
        throw new Error('A routing tier change requires a completed insufficient result and evidenced one-tier promotion.');
      }
      promoted = true;
    }
  }
  if (promotion && !promoted) throw new Error('Routing promotion requires a matching completed prior attempt.');
  const firstTier = attempts[0]?.tier;
  if (firstTier && !promotion) {
    const {model, tier, reasoning_effort} = userOverride ?? {};
    if (tier || !model) {
      if (firstTier !== selection.selectedTier) throw new Error('Routing retry must preserve the classified tier.');
    } else if (!reasoning_effort && Number(firstTier.slice(1)) < Number(selection.selectedTier.slice(1))) {
      throw new Error('Routing retry cannot lower the model-only override below the classified tier.');
    }
  }
  return attempts;
}

function prepareRouting(request, selection, policy, profiles, providers, allowedProviderInstanceIds, adaptiveMode) {
  const routing = request.routing;
  if (!hasOnly(routing, ['policyVersion', 'assignmentId', 'role', 'workSize', 'allowedProviderInstanceIds',
    'implementationProviderInstanceIds', 'providerSignals', 'attempts', 'decisionId', 'implementationDecisionIds']) || routing.policyVersion !== 2 ||
    policy?.policyVersion !== routing.policyVersion || !nonEmpty(routing.role) || !Object.hasOwn(policy.roles, routing.role) ||
    (routing.workSize !== undefined && (!nonEmpty(routing.workSize) || !Object.hasOwn(workTiers, routing.workSize)))) {
    throw new Error('Invalid routing policyVersion, AI Office role, workSize or routing field.');
  }
  if (typeof routing.assignmentId !== 'string' || routing.assignmentId.length !== 36 ||
      !assignmentIdPattern.test(routing.assignmentId)) {
    throw new Error('Version 2 routing requires request.routing.assignmentId as a lowercase UUID v4.');
  }
  if (request.retryTier !== undefined || request.excludedProviderInstanceIds !== undefined) {
    throw new Error('Use routing.attempts for version 2 retries.');
  }
  const {role, implementationProviderInstanceIds = [], providerSignals = []} = routing;
  const assertedIds = routing.allowedProviderInstanceIds;
  for (const list of [assertedIds, implementationProviderInstanceIds]) {
    if (list !== undefined && (!Array.isArray(list) || !Array.from(list).every(nonEmpty) || list.length !== new Set(list).size)) {
      throw new Error('Routing instance lists require distinct non-empty provider IDs.');
    }
  }
  if (assertedIds !== undefined && !isDeepStrictEqual([...assertedIds].sort(), allowedProviderInstanceIds)) {
    throw new Error('Routing allowedProviderInstanceIds must match the provider IDs derived from host capabilities and operator scope.');
  }
  const signals = new Map();
  if (!Array.isArray(providerSignals)) throw new Error('providerSignals must be an array.');
  for (const signal of providerSignals) {
    if (!hasOnly(signal, ['providerInstanceId', 'remainingQuotaPercent', 'loadPercent', 'evidence']) ||
        !nonEmpty(signal.providerInstanceId) || !nonEmpty(signal.evidence) || signals.has(signal.providerInstanceId)) {
      throw new Error('Provider signals require a distinct instance and observation evidence.');
    }
    const percentages = [signal.remainingQuotaPercent, signal.loadPercent].filter(value => value !== undefined);
    if (!percentages.length || !percentages.every(value => Number.isFinite(value) && value >= 0 && value <= 100)) {
      throw new Error('Provider signals require observed percentages from 0 to 100.');
    }
    signals.set(signal.providerInstanceId, signal);
  }
  if (adaptiveMode && role === 'QA' && !routing.workSize) throw new Error('Adaptive QA requires the actual work size.');
  const strictReview = role === 'Reviewer' || [...selection.taskTypes, selection.similarTaskType]
    .some(type => reviewTypes.includes(type));
  const review = strictReview || role === 'QA';
  if (review && !Array.isArray(request.avoidModels)) throw new Error('Review routing requires request.avoidModels.');
  const implementingDrivers = new Set(profiles.filter(profile => request.avoidModels?.includes(profile.model))
    .map(profile => profile.driverKind));
  const runtimeModelIds = strictReview
    ? request.avoidModels.filter(model => !profiles.some(profile => profile.model === model))
    : [];
  for (const provider of providers) {
    if (strictReview && !driverKinds.includes(provider.driverKind)) continue;
    if (implementationProviderInstanceIds.includes(provider.providerInstanceId) ||
        (Array.isArray(provider.models) && provider.models.some(model => runtimeModelIds.includes(model?.id)))) {
      implementingDrivers.add(provider.driverKind);
    }
  }
  if (review && routing.workSize === 'XL' && routing.implementationProviderInstanceIds === undefined) {
    throw new Error('XL review requires implementationProviderInstanceIds, or [] if none are known.');
  }
  const unresolvedImplementationFamily = strictReview && !implementingDrivers.size &&
    (request.avoidModels.length > 0 || implementationProviderInstanceIds.length > 0);
  const implementing = adaptiveMode && (strictReview || role === 'QA' && routing.workSize === 'XL')
    ? adaptive.implementationProfiles(routing.implementationDecisionIds) : [];
  const historicalProfiles = adaptiveMode && Array.isArray(routing.attempts) ? routing.attempts.flatMap(({tier, target}, index) => {
    const decisionId = digest([adaptive.version, 't3', routing.assignmentId, index]);
    const prior = event('decisions', decisionId)?.authorized;
    if (!prior || !isDeepStrictEqual(prior.target, target)) return [];
    const driverKind = providers.find(provider => provider.providerInstanceId === target.providerInstanceId)?.driverKind;
    const [option] = Object.entries(target.options);
    return [{driverKind, tier, model: target.model, ...(option && {reasoning: {id: option[0], value: option[1]}})}];
  }) : [];
  const attempts = validateAttempts(request, selection, policy, [...profiles, ...historicalProfiles], providers);
  return {assignmentId: routing.assignmentId, role, review, strictReview, attempts, signals, implementing,
    implementingDrivers, implementationProviderInstanceIds,
    unresolvedImplementationFamily,
    workSize: routing.workSize ?? null};
}

function routingExclusion(profile, routing, avoided) {
  const {providerInstanceId, model, driverKind} = profile;
  if (routing.unresolvedImplementationFamily && !routing.implementing.length) return 'implementation_family_unknown';
  if (routing.strictReview && (routing.implementing.length
    ? routing.implementing.some(p => p.brand === profile.executionProfile?.brand)
    : routing.implementingDrivers.has(driverKind))) return 'implementing_provider_family';
  if (routing.review && routing.workSize === 'XL' && routing.implementing.some(p => p.model === model ||
    p.instanceId === providerInstanceId)) return 'implementing_model_or_instance';
  if (routing.review && avoided.has(model)) return 'implementing_model';
  if (routing.review && routing.workSize === 'XL' && routing.implementationProviderInstanceIds.includes(providerInstanceId)) {
    return 'implementing_instance';
  }
  if (routing.signals.get(providerInstanceId)?.remainingQuotaPercent === 0) return 'quota_exhausted';
  const prior = routing.attempts.find(attempt => blockedByAttempt(targetOf(profile), attempt));
  if (prior) return 'prior_' + prior.reason;
}

function rankProviders(assignmentId, weights) {
  if (!hasOnly(weights, driverKinds) || !driverKinds.every(kind => Number.isFinite(weights[kind]) && weights[kind] > 0)) {
    throw new Error('Routing provider weights must specify a positive finite weight for each supported driver.');
  }
  // A deterministic exponential draw per driver yields its weighted rank independently of the other candidates.
  const draws = driverKinds.map(kind => {
    const hash = createHash('sha256').update(JSON.stringify([assignmentId, kind])).digest();
    const uniform = (hash.readUIntBE(0, 6) + 1) / (2 ** 48 + 1);
    return {kind, draw: -Math.log(uniform) / weights[kind]};
  });
  draws.sort((a, b) => a.draw - b.draw);
  return new Map(draws.map(({kind}, index) => [kind, index]));
}

function rankCandidates(candidates, selection, routing, policy) {
  const providerRanks = rankProviders(routing.assignmentId, policy.providerWeights);
  const family = policy.roles[routing.role];
  const weights = {...policy.weights, ...policy.familyWeights[family],
    ...policy.taskWeights[selection.similarTaskType ?? selection.taskType]};
  if (!Object.values(weights).every(weight => Number.isFinite(weight) && weight >= 0)) {
    throw new Error('Routing weights must be finite and non-negative.');
  }
  const xlReview = routing.review && routing.workSize === 'XL';
  const taskKey = [policy.policyVersion, routing.role, [...selection.taskTypes].sort()];
  const ranked = candidates.map(profile => {
    const {providerInstanceId, driverKind, model, tier, rationale} = profile;
    const signal = routing.signals.get(providerInstanceId);
    const independent = routing.implementingDrivers.size > 0 && !routing.implementingDrivers.has(driverKind);
    const ratings = policy.modelRatings[model];
    const scoreBreakdown = {
      taskFit: profile.preferred ? weights.taskFit : 0,
      roleFit: policy.modelFits[model]?.includes(family) ? weights.roleFit : 0,
      quota: Math.round(weights.quota * ((signal?.remainingQuotaPercent ?? 50) - 50) / 50),
      load: Math.round(weights.load * (50 - (signal?.loadPercent ?? 50)) / 50),
      independence: routing.review && independent ? weights.independence : 0,
    };
    for (const axis of ['context', 'toolUse', 'speed', 'efficiency']) {
      if (![1, 2, 3].includes(ratings?.[axis])) throw new Error('Missing ordinal ' + axis + ' rating for ' + model);
      scoreBreakdown[axis] = Math.round(weights[axis] * ratings[axis] / 3);
    }
    const score = Object.values(scoreBreakdown).reduce((sum, value) => sum + value, 0);
    const target = targetOf(profile);
    const tie = createHash('sha256').update(JSON.stringify([...taskKey, target])).digest('hex');
    return {tier, target, rationale, driverKind, score, scoreBreakdown, tie, independent};
  });
  ranked.sort((a, b) => (xlReview ? Number(b.independent) - Number(a.independent) : 0) ||
    providerRanks.get(a.driverKind) - providerRanks.get(b.driverKind) ||
    b.score - a.score || (a.tie < b.tie ? -1 : a.tie > b.tie ? 1 : 0));
  return ranked.map(({tie, independent, ...candidate}) => candidate);
}

function supportsProfile(models, profile) {
  const model = models.find(item => item?.id === profile.model);
  if (!model) return false;
  if (!profile.reasoning) return true;
  return Array.isArray(model.options) && model.options.some(option => (
    option?.id === profile.reasoning.id && Array.isArray(option.values) &&
    option.values.includes(profile.reasoning.value)
  ));
}

function providerCapabilityExclusion(provider, inherited, runtimeMode) {
  if (!driverKinds.includes(provider.driverKind)) return 'provider_unsupported_driver';
  if (provider.canRunChildTask !== true) return 'provider_child_tasks_disabled';
  if (!inherited && provider.canRunCrossProviderChildTask !== true) return 'provider_cross_provider_disabled';
  if (runtimeMode != null && provider.runtimeModes != null &&
      (!Array.isArray(provider.runtimeModes) || !provider.runtimeModes.includes(runtimeMode))) {
    return 'provider_runtime_unavailable';
  }
  if (!Array.isArray(provider.models)) return 'provider_models_unavailable';
}

function operatorProviderScope() {
  const configured = process.env.AI_OFFICE_ALLOWED_PROVIDER_INSTANCE_IDS;
  if (configured === undefined) return null;
  const ids = configured.split(',').map(id => id.trim());
  const scope = new Set(ids);
  if (ids.some(id => !id || /\s/.test(id)) || scope.size !== ids.length) {
    throw new Error('AI_OFFICE_ALLOWED_PROVIDER_INSTANCE_IDS requires comma-separated distinct non-empty provider IDs.');
  }
  return scope;
}

function discoveredProfiles(provider, config, tier, scoped) {
  if (!Array.isArray(provider.models) || !Object.hasOwn(reasoningOptions, provider.driverKind)) return [];
  const instanceId = provider.providerInstanceId;
  const harness = provider.harness ?? provider.driverKind;
  const defaultBrand = adaptive.knownBrands[provider.driverKind];
  const brand = provider.brand ?? defaultBrand;
  if (brand !== defaultBrand && (!scoped || !config.allowedBrands?.includes(brand))) return [];
  const seen = new Set();
  return provider.models.flatMap(model => {
    if (!token(model?.id)) return [];
    const reasonOption = reasoningOptions[provider.driverKind];
    if (model.options != null && (!Array.isArray(model.options) || model.options.some(option =>
      !token(option?.id) || !Array.isArray(option.values) || !option.values.every(token)) ||
      new Set(model.options.map(option => option.id)).size !== model.options.length)) return [];
    const values = model.options?.find(option => option.id === reasonOption)?.values;
    const operator = config.profiles[instanceId]?.[model.id] ?? {};
    if (!object(operator) || Object.keys(operator).some(key => ![
      'capabilities', 'lifecycle', 'contextTokens', 'tools', 'modalities', 'cost', 'latencyMs',
    ].includes(key))) throw new Error('Invalid operator profile metadata.');
    return ([...(values ?? [null])]).map(value => {
      const reasoning = value === null ? null : {id: reasonOption, value};
      const key = digest([model.id, reasoning]);
      if (seen.has(key)) throw new Error('T3 runtime model/option identity is ambiguous.');
      seen.add(key);
      const executionProfile = adaptive.profile('t3', {...operator, brand, model: model.id, instanceId, harness,
        modelVersion: model.version ?? null, revision: model.revision ?? null,
        ...(model.tools != null && {tools: model.tools}), ...(model.modalities != null && {modalities: model.modalities}),
        ...(model.contextTokens != null && {contextTokens: model.contextTokens}),
        options: reasoning ? {[reasoning.id]: reasoning.value} : {},
        available: model.available !== false && provider.available !== false && model.retired !== true,
        lifecycle: model.retired === true ? 'retired' : operator.lifecycle,
        quotaPercent: provider.remainingQuotaPercent ?? null, loadPercent: provider.loadPercent ?? null});
      return {driverKind: provider.driverKind, providerInstanceId: instanceId, model: model.id, tier, reasoning,
        reasoning_effort: value, rationale: 'Host capability inventory', executionProfile};
    });
  });
}

function resolveT3Selection(request, capabilities, policy = require('../config/t3-model-policy.json'), {live = false} = {}) {
  const selection = classifySelection(request);
  const {providerInstanceId, excludedProviderInstanceIds = [], retryTier, avoidModels = []} = request;
  if (providerInstanceId !== undefined && !nonEmpty(providerInstanceId)) {
    throw new Error('providerInstanceId must be a non-empty provider instance ID');
  }
  if (!Array.isArray(excludedProviderInstanceIds) || !excludedProviderInstanceIds.every(nonEmpty)) {
    throw new Error('excludedProviderInstanceIds must be an array of provider instance IDs');
  }
  if (!Array.isArray(avoidModels) || !avoidModels.every(nonEmpty)) {
    throw new Error('avoidModels must be an array of model IDs');
  }
  const avoided = new Set(avoidModels);
  const excluded = new Set(excludedProviderInstanceIds);
  if (excluded.size ? !nonEmpty(retryTier) || !Object.hasOwn(tiers, retryTier) : retryTier !== undefined) {
    throw new Error('Retry selection requires both excludedProviderInstanceIds and a retryTier from T1 to T5');
  }
  if (!Array.isArray(capabilities?.providers)) throw new Error('Invalid T3 provider capabilities');
  if (!Array.isArray(policy?.profiles)) throw new Error('Invalid T3 model policy');

  const assessed = new Set();
  const profiles = policy.profiles.map((profile, priority) => {
    const {driverKind, model, tier, rationale, reasoning, taskTypes} = profile ?? {};
    if (!driverKinds.includes(driverKind) || !nonEmpty(model) || !nonEmpty(tier) || !Object.hasOwn(tiers, tier) ||
      !nonEmpty(rationale) ||
      (reasoning != null && (!nonEmpty(reasoning.id) || !nonEmpty(reasoning.value) || reasoning.value === NO_REASONING)) ||
      (taskTypes !== undefined && (!Array.isArray(taskTypes) || !taskTypes.every(nonEmpty)))) {
      throw new Error('Invalid T3 policy profile');
    }
    const reasoning_effort = reasoning?.value ?? null;
    const key = JSON.stringify([driverKind, model, reasoning_effort]);
    if (assessed.has(key)) throw new Error('A model and effort pair has more than one assessment for a driver');
    assessed.add(key);
    const preferred = taskTypes != null && (selection.taskTypes.some(task => taskTypes.includes(task)) ||
      taskTypes.includes(selection.similarTaskType));
    return {...profile, priority, reasoning_effort, preferred};
  });

  const {inheritedProviderInstanceId, runtimeMode} = capabilities;
  const providers = capabilities.providers.filter(provider => nonEmpty(provider?.providerInstanceId));
  const providerIds = providers.map(provider => provider.providerInstanceId);
  if (new Set(providerIds).size !== providerIds.length) throw new Error('Duplicate T3 provider instance ID');
  const useRouting = request.routing !== undefined;
  const config = adaptive.configuration();
  const adaptiveMode = config.mode === 'adaptive';
  let routingEvaluationStatus = config.evaluationStatus;
  if (adaptiveMode && !useRouting) throw new Error('Adaptive T3 selection requires the version 2 routing request.');
  const operatorScope = useRouting ? operatorProviderScope() : null;
  const retained = Array.isArray(request.routing?.attempts) ? request.routing.attempts.at(-1)?.tier : null;
  const currentTier = selection.promotion?.tier ?? retained ?? selection.selectedTier;
  const providerStates = providers.map(provider => {
    const instanceId = provider.providerInstanceId;
    const inherited = instanceId === inheritedProviderInstanceId;
    const profilesForDriver = profiles.filter(profile => profile.driverKind === provider.driverKind);
    const capabilityExclusion = providerCapabilityExclusion(provider, inherited, runtimeMode);
    let discovery = [];
    if (useRouting && config.mode !== 'legacy' && !routingEvaluationStatus && !capabilityExclusion) try {
      discovery = discoveredProfiles(provider, config, currentTier, operatorScope?.has(instanceId));
    } catch (error) {
      if (adaptiveMode) throw error;
      routingEvaluationStatus = 'unavailable';
    }
    let scopeExclusion = capabilityExclusion;
    if (adaptiveMode && !scopeExclusion) {
      if (operatorScope ? !operatorScope.has(instanceId) : !inherited) scopeExclusion = 'provider_not_allowed';
      else if (!discovery.length) scopeExclusion = 'provider_models_unavailable';
    } else if (useRouting && !scopeExclusion) {
      if (!profilesForDriver.some(profile => supportsProfile(provider.models, profile))) {
        scopeExclusion = 'provider_models_unavailable';
      } else if (operatorScope && !operatorScope.has(instanceId)) {
        scopeExclusion = 'provider_not_allowed';
      }
    }
    return {instanceId, inherited, provider, profilesForDriver, scopeExclusion, discovery, capabilityExclusion};
  });
  const allowedProviderInstanceIds = providerStates.filter(state => !state.scopeExclusion)
    .map(state => state.instanceId).sort();
  const routing = !useRouting ? null :
    prepareRouting(request, selection, policy.routing, adaptiveMode ? providerStates.flatMap(state => state.discovery) : profiles,
      providers, allowedProviderInstanceIds, adaptiveMode);

  const providerExclusions = [];
  const providerProfiles = [];
  const advertisedDrivers = new Set();
  for (const {instanceId, inherited, provider, profilesForDriver, scopeExclusion} of providerStates) {
    const notRequested = providerInstanceId !== undefined && providerInstanceId !== instanceId;
    const providerExclusion = scopeExclusion ?? (notRequested ? 'provider_not_requested' : undefined);
    if (routing && providerExclusion) {
      providerExclusions.push({providerInstanceId: instanceId, reason: providerExclusion});
    }
    advertisedDrivers.add(provider.driverKind);
    for (const profile of profilesForDriver) {
      const instanceExclusion = routing ? providerExclusion :
        providerExclusion || excluded.has(instanceId) ? 'provider_unavailable' : undefined;
      let exclusionReason = instanceExclusion ??
        (supportsProfile(provider.models, profile) ? undefined : 'runtime_unsupported');
      const instanceProfile = {...profile, providerInstanceId: instanceId, inherited};
      if (routing && !exclusionReason) exclusionReason = routingExclusion(instanceProfile, routing, avoided);
      providerProfiles.push({...instanceProfile, exclusionReason});
    }
  }
  for (const profile of profiles) {
    if (advertisedDrivers.has(profile.driverKind)) continue;
    providerProfiles.push({...profile, exclusionReason: 'provider_unavailable'});
  }

  const retainedTier = routing?.attempts.at(-1)?.tier;
  const {candidates, ...result} = resolveProfiles(selection, providerProfiles,
    routing ? selection.promotion?.tier ?? retainedTier : retryTier);
  if (routing) {
    const {assignmentId, role, workSize, attempts} = routing;
    const legacy = adaptiveMode ? [] : rankCandidates(candidates, selection, routing, policy.routing);
    let ranked = legacy;
    let routingDecision;
    if (config.mode !== 'legacy' && !routingEvaluationStatus) try {
      const task = adaptive.taskOf(request, {...selection, selectedTier: currentTier}, role, workSize, 't3', config);
      const {decisionId, allowedProviderInstanceIds: assertedScope, ...routingRequest} = request.routing;
      const entries = providerStates.flatMap(({discovery, instanceId, scopeExclusion, capabilityExclusion, inherited}) =>
        discovery.map(profile => {
          const signal = routing.signals.get(instanceId);
          const p = profile.executionProfile;
          const own = (operatorScope ? operatorScope.has(instanceId) : inherited);
          const override = selection.userOverride;
          const conflict = (providerInstanceId && providerInstanceId !== instanceId) ||
            (override?.model && override.model !== profile.model) ||
            (override?.reasoning_effort && override.reasoning_effort !== profile.reasoning_effort);
          const reason = (adaptiveMode ? scopeExclusion : capabilityExclusion) ?? (!own ? 'provider_not_allowed' :
            conflict ? 'user_override' : routingExclusion(profile, routing, avoided));
          return {profile: {...p, quotaPercent: p.quotaPercent ?? signal?.remainingQuotaPercent ?? null,
            loadPercent: p.loadPercent ?? signal?.loadPercent ?? null}, reason,
          target: targetOf(profile), tier: profile.tier, driverKind: profile.driverKind, rationale: profile.rationale};
        }));
      const legacyEntries = legacy.map(candidate => {
        const matched = entries.find(entry => isDeepStrictEqual(entry.target, candidate.target));
        return {...candidate, profile: matched?.profile ?? adaptive.profile('t3', {
          brand: adaptive.knownBrands[candidate.driverKind], model: candidate.target.model, options: candidate.target.options,
          harness: candidate.driverKind, instanceId: candidate.target.providerInstanceId,
        })};
      });
      const routed = adaptive.route({request: {...request, routing: routingRequest}, selection, task, entries,
        config, legacy: legacyEntries, assignmentId, attempts, pinned: config.mode === 'adaptive' || live ? decisionId : null, live});
      routingDecision = routed.routingDecision;
      routingEvaluationStatus = routed.evaluationStatus;
      if (adaptiveMode) ranked = routed.ordered.map(({target, tier, driverKind, rationale, profile}) =>
        ({target, tier, driverKind, rationale, executionProfile: profile}));
    } catch (error) {
      if (adaptiveMode) throw error;
      routingEvaluationStatus = 'unavailable';
    }
    let reviewCoverage = null;
    if (routing.strictReview || (routing.review && workSize === 'XL')) {
      if (routing.strictReview && !routing.implementingDrivers.size) reviewCoverage = 'implementation_family_unknown';
      else if (!ranked.length) reviewCoverage = 'no_eligible_target';
      else if (!routing.implementingDrivers.size) reviewCoverage = 'implementation_family_unknown';
      else reviewCoverage = routing.implementingDrivers.has(ranked[0].driverKind) ? 'same_family_only' : 'independent_family';
    }
    return {...result, ...(routingEvaluationStatus && {routingEvaluationStatus}),
      ...(adaptiveMode && {selectedTier: currentTier}), ...(routingDecision && {routingDecision}),
      routing: {policyVersion: policy.routing.policyVersion, assignmentId, role, workSize, workTier: workTiers[workSize] ?? null,
        allowedProviderInstanceIds, providerExclusions, attempts, reviewCoverage},
      candidates: ranked,
    };
  }
  candidates.sort((left, right) => avoided.has(left.model) - avoided.has(right.model) ||
    right.preferred - left.preferred ||
    left.priority - right.priority || right.inherited - left.inherited);
  return {
    ...result,
    candidates: candidates.map(({tier, providerInstanceId, model, reasoning, rationale}) => ({
      tier, target: {providerInstanceId, model, options: reasoning ? {[reasoning.id]: reasoning.value} : {}}, rationale,
    })),
  };
}

function readJson(filename) {
  return JSON.parse(fs.readFileSync(filename, 'utf8').replace(/^\uFEFF/, ''));
}

if (require.main === module) {
  try {
    const args = process.argv.slice(2);
    let input;
    if (args.length === 1 && args[0] === '-') {
      input = readJson(0);
    } else if (args.length === 2 && !args.includes('-')) {
      input = {request: readJson(args[0]), capabilities: readJson(args[1])};
    } else {
      throw new Error('Usage: node scripts/t3-model-selection.cjs <request.json> <capabilities.json> | -');
    }
    const result = resolveT3Selection(input.request, input.capabilities);
    process.stdout.write(JSON.stringify(result, null, 2) + '\n');
  } catch (err) {
    process.stderr.write(err.message + '\n');
    process.exitCode = 1;
  }
}

module.exports = {resolveT3Selection};

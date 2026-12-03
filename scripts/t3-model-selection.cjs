const fs = require('node:fs');
const {resolveSelection} = require('./model-selection.cjs');
const {tiers} = require('../references/model-policy.json');

const NO_REASONING = '__t3_no_reasoning_option__';
const nonEmpty = value => typeof value === 'string' && value.trim().length > 0;
const driverKinds = ['codex', 'claudeAgent', 'antigravity'];

function inventory(profiles, supported = new Map()) {
  return {
    schemaVersion: 1,
    runtime: {source: 'T3 delegate_task capabilities', supported: Object.fromEntries(supported)},
    assessment: {source: 'T3 AI Office policy', profiles},
  };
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

function resolveT3Selection(request, capabilities, policy = require('./t3-model-policy.json')) {
  const {candidates: _, ...selection} = resolveSelection(request, inventory([]));
  const {providerInstanceId, excludedProviderInstanceIds = [], retryTier, userOverride} = request;
  if (providerInstanceId !== undefined && !nonEmpty(providerInstanceId)) {
    throw new Error('providerInstanceId must be a non-empty provider instance ID');
  }
  if (!Array.isArray(excludedProviderInstanceIds) || !excludedProviderInstanceIds.every(nonEmpty)) {
    throw new Error('excludedProviderInstanceIds must be an array of provider instance IDs');
  }
  const excluded = new Set(excludedProviderInstanceIds);
  if (excluded.size ? !nonEmpty(retryTier) || !Object.hasOwn(tiers, retryTier) : retryTier !== undefined) {
    throw new Error('Retry selection requires both excludedProviderInstanceIds and a retryTier from T1 to T5');
  }
  if (!Array.isArray(capabilities?.providers)) throw new Error('Invalid T3 provider capabilities');
  if (!Array.isArray(policy?.profiles)) throw new Error('Invalid T3 model policy');

  const profiles = policy.profiles.map((profile, priority) => {
    const {driverKind, reasoning, taskTypes} = profile ?? {};
    if (!driverKinds.includes(driverKind) ||
      (reasoning != null && (!nonEmpty(reasoning.id) || !nonEmpty(reasoning.value) || reasoning.value === NO_REASONING)) ||
      (taskTypes !== undefined && (!Array.isArray(taskTypes) || !taskTypes.every(nonEmpty)))) {
      throw new Error('Invalid T3 policy profile');
    }
    return {...profile, priority, reasoning_effort: reasoning?.value ?? NO_REASONING};
  });

  const {inheritedProviderInstanceId, runtimeMode} = capabilities;
  const providers = capabilities.providers.filter(provider => nonEmpty(provider?.providerInstanceId));
  const providerIds = providers.map(provider => provider.providerInstanceId);
  if (new Set(providerIds).size !== providerIds.length) throw new Error('Duplicate T3 provider instance ID');

  const candidates = [];
  for (const provider of providers) {
    const instanceId = provider.providerInstanceId;
    const inherited = instanceId === inheritedProviderInstanceId;
    if ((providerInstanceId !== undefined && instanceId !== providerInstanceId) ||
      provider.canRunChildTask !== true || (!inherited && provider.canRunCrossProviderChildTask !== true) ||
      (runtimeMode != null && provider.runtimeModes != null &&
        (!Array.isArray(provider.runtimeModes) || !provider.runtimeModes.includes(runtimeMode))) ||
      !Array.isArray(provider.models)) continue;

    const assessed = profiles.filter(profile => profile.driverKind === provider.driverKind);
    const supported = new Map();
    for (const profile of assessed) {
      if ((!profile.reasoning && userOverride?.reasoning_effort != null) ||
        !supportsProfile(provider.models, profile)) continue;
      const efforts = supported.get(profile.model) ?? [];
      efforts.push(profile.reasoning_effort);
      supported.set(profile.model, efforts);
    }

    const eligible = resolveSelection(request, inventory(assessed, supported)).candidates;
    for (const profile of eligible) {
      const {tier, model, rationale, reasoning, priority, taskTypes = []} = profile;
      const preferred = selection.taskTypes.some(task => taskTypes.includes(task)) ||
        taskTypes.includes(selection.similarTaskType);
      const options = reasoning ? {[reasoning.id]: reasoning.value} : {};
      candidates.push({tier, target: {providerInstanceId: instanceId, model, options},
        rationale, preferred, priority, inherited});
    }
  }

  candidates.sort((left, right) => right.preferred - left.preferred ||
    left.priority - right.priority || right.inherited - left.inherited);
  const eligible = candidates.filter(candidate => (
    !excluded.has(candidate.target.providerInstanceId) &&
    (retryTier === undefined || candidate.tier === retryTier)
  ));
  const eligibleTiers = new Set(eligible.map(candidate => candidate.tier));
  return {
    ...selection,
    selectedTier: selection.selectedTier ?? (eligibleTiers.size === 1 ? eligible[0].tier : null),
    candidates: eligible.map(({tier, target, rationale}) => ({tier, target, rationale})),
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

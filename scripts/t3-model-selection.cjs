const fs = require('node:fs');
const {classifySelection, resolveProfiles} = require('./model-selection.cjs');
const {tiers} = require('../references/model-policy.json');

const NO_REASONING = '__t3_no_reasoning_option__';
const nonEmpty = value => typeof value === 'string' && value.trim().length > 0;
const driverKinds = ['codex', 'claudeAgent', 'antigravity'];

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

  const providerProfiles = [];
  const advertisedDrivers = new Set();
  for (const provider of providers) {
    const instanceId = provider.providerInstanceId;
    const inherited = instanceId === inheritedProviderInstanceId;
    const executable = (providerInstanceId === undefined || instanceId === providerInstanceId) &&
      !excluded.has(instanceId) && provider.canRunChildTask === true &&
      (inherited || provider.canRunCrossProviderChildTask === true) &&
      (runtimeMode == null || provider.runtimeModes == null ||
        (Array.isArray(provider.runtimeModes) && provider.runtimeModes.includes(runtimeMode))) &&
      Array.isArray(provider.models);
    advertisedDrivers.add(provider.driverKind);
    for (const profile of profiles) {
      if (profile.driverKind !== provider.driverKind) continue;
      const exclusionReason = !executable ? 'provider_unavailable'
        : !supportsProfile(provider.models, profile) ? 'runtime_unsupported' : undefined;
      providerProfiles.push({...profile, providerInstanceId: instanceId, inherited, exclusionReason});
    }
  }
  for (const profile of profiles) {
    if (advertisedDrivers.has(profile.driverKind)) continue;
    providerProfiles.push({...profile, exclusionReason: 'provider_unavailable'});
  }

  const {candidates, ...result} = resolveProfiles(selection, providerProfiles, retryTier);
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

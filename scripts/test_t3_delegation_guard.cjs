'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const {validateT3Delegation, validateT3ToolInput} = require('./t3-delegation-guard.cjs');
const {resolveT3Selection} = require('./t3-model-selection.cjs');

const operatorScopeKey = 'AI_OFFICE_ALLOWED_PROVIDER_INSTANCE_IDS';
test.before(() => { delete process.env[operatorScopeKey]; });

const target = (providerInstanceId, model, option, value) => ({
  providerInstanceId, model, options: {[option]: value},
});
const luna = target('codex-main', 'gpt-6-luna', 'reasoningEffort', 'low');
const haiku = target('claude-team', 'claude-haiku-5-5', 'effort', 'low');
const hydrogen = target('gemini-main', 'gemini-4-hydrogen', 'thought_level', 'low');
const hydrogenMedium = target('gemini-main', 'gemini-4-hydrogen', 'thought_level', 'medium');
const sol = target('codex-main', 'gpt-6.2-sol', 'reasoningEffort', 'high');
const request = {taskType: 'run_tests'};
const assignmentId = '00000000-0000-4000-8000-000000000001';
const liveRequest = {...request, routing: {policyVersion: 2, role: 'TestExecutor', assignmentId}};

function provider(providerInstanceId, driverKind, option, models) {
  return {providerInstanceId, driverKind, canRunChildTask: true, canRunCrossProviderChildTask: true,
    models: Object.entries(models).map(([id, values]) => ({id, options: [{id: option, values}]}))};
}

function capabilities() {
  return {inheritedProviderInstanceId: 'codex-main', runtimeMode: 'full-access', providers: [
    provider('codex-main', 'codex', 'reasoningEffort', {'gpt-6-luna': ['low', 'medium'], 'gpt-6.2-sol': ['medium', 'high']}),
    provider('claude-team', 'claudeAgent', 'effort', {'claude-haiku-5-5': ['low', 'medium'],
      'claude-sonnet-5-5': ['medium'], 'claude-opus-5-5': ['high']}),
    provider('gemini-main', 'antigravity', 'thought_level', {'gemini-4-hydrogen': ['low', 'medium', 'high'],
      'gemini-4-carbon': ['medium'], 'gemini-4-neon': ['low', 'medium', 'high']}),
  ]};
}

const validate = (changes = {}) => validateT3Delegation({request, capabilities: capabilities(), target: luna, ...changes});
const toolInput = (metadata, chosen = luna) => ({
  target: chosen, task: `AI Office delegation: ${JSON.stringify(metadata)}\r\nRun the prescribed checks.`,
});

test('the runtime provider, model and exact reasoning options must match a candidate', () => {
  assert.deepEqual(validate().target, luna);
  for (const invalid of [
    {...luna, providerInstanceId: undefined}, {...luna, model: 'gpt-6.2-sol'},
    {...luna, options: undefined}, {...luna, options: {}}, {...luna, options: {reasoningEffort: 'high'}},
    {...luna, options: {reasoningEffort: 'low', verbosity: 'low'}},
  ]) {
    assert.throws(() => validate({target: invalid}), /exact providerInstanceId, model and options/);
  }
  const caps = capabilities();
  caps.providers[0].canRunChildTask = false;
  assert.throws(() => validate({capabilities: caps}), /eligible T3 delegation target/);
  assert.deepEqual(validate({capabilities: caps, target: haiku}).target, haiku);
  assert.throws(() => validate({capabilities: {providers: []}}), /No eligible/);
});

test('task preference is honored and a lower-priority target needs same-tier fallback evidence', () => {
  const search = {request: {taskType: 'find_symbol_usage'}};
  assert.deepEqual(validate({...search, target: hydrogenMedium}).target, hydrogenMedium);
  const codex = {...luna, options: {reasoningEffort: 'medium'}};
  for (const fallback of [undefined, {tier: 'T1', reason: 'Workspace permission'}, {tier: 'T2', reason: '  '}]) {
    assert.throws(() => validate({...search, target: codex, fallback}), /explicit fallback/);
  }
  const fallback = {tier: 'T2', reason: 'The preferred search provider lacks access to the private workspace.'};
  assert.deepEqual(validate({...search, target: codex, fallback}).target, codex);
  assert.throws(() => validate({...search, target: hydrogenMedium, fallback}), /requires a skipped candidate or a retry/);

  const carbon = target('gemini-main', 'gemini-4-carbon', 'thought_level', 'medium');
  const userOverride = {model: carbon.model, reasoning_effort: 'medium', evidence: 'User requested Carbon medium.'};
  const request = {...search.request, userOverride, routing: {policyVersion: 2, role: 'Explorer', assignmentId}};
  assert.throws(() => validateT3ToolInput(toolInput({request}, carbon), capabilities()), /not_in_policy/);
});

test('the delegation guard enforces the planning target and same-tier fallback', () => {
  const request = {taskType: 'requirements_gap_review'};
  const sonnet = target('claude-team', 'claude-sonnet-5-5', 'effort', 'medium');
  const codex = {...sol, options: {reasoningEffort: 'medium'}};
  assert.deepEqual(validate({request, target: sonnet}).target, sonnet);
  assert.throws(() => validate({request, target: {...sonnet, options: {reasoningEffort: 'medium'}}}), /exact providerInstanceId, model and options/);
  assert.throws(() => validate({request, target: codex}), /explicit fallback/);
  const fallback = {tier: 'T3', reason: 'The preferred provider lacks access to the requirements document.'};
  assert.deepEqual(validate({request, target: codex, fallback}).target, codex);
  assert.throws(() => validate({request, target: codex, fallback: {...fallback, tier: 'T4'}}), /explicit fallback/);
});

test('code review takes explicit implementing models and supports an empty list for human changes', () => {
  const review = {taskType: 'deep_important_code_review'};
  const opus = target('claude-team', 'claude-opus-5-5', 'effort', 'high');
  assert.throws(() => validate({request: review, target: sol}), /requires request.avoidModels/);
  const routing = {policyVersion: 2, role: 'Reviewer', assignmentId};
  assert.throws(() => validateT3ToolInput({...toolInput({request: {...review, routing}}), role: 'review'},
    capabilities()), /requires request.avoidModels/);
  assert.deepEqual(validate({request: {...review, avoidModels: []}, target: sol}).target, sol);

  const avoid = {...review, avoidModels: [sol.model]};
  const input = {...toolInput({request: {...avoid, routing}}, opus), role: 'review'};
  assert.deepEqual(validateT3ToolInput(input, capabilities()).target, opus);
  assert.throws(() => validate({request: avoid, target: sol}), /explicit fallback/);
  assert.deepEqual(validate({request: avoid, target: sol,
    fallback: {tier: 'T4', reason: 'The preferred review provider lacks workspace access.'}}).target, sol);
});

test('provider restrictions need a specific basis and preserve the exact requested instance', () => {
  const restricted = {request: {...request, providerInstanceId: 'claude-team'}, target: haiku};
  for (const providerRestriction of [undefined, {kind: 'inherited', evidence: 'Parent uses Claude'},
    {kind: 'user_requested', evidence: '  '}, {kind: 'provider_required_tool', evidence: 'Required reader'}]) {
    assert.throws(() => validate({...restricted, providerRestriction}), /A provider restriction requires/);
  }
  const user = {kind: 'user_requested', evidence: 'User specified Claude team for these tests.'};
  const tool = {kind: 'provider_required_tool', tool: 'workspace_test_runner',
    evidence: 'The workspace grants the test runner to the Claude team instance.'};
  assert.deepEqual(validate({...restricted, providerRestriction: user}).target, haiku);
  assert.deepEqual(validate({...restricted, providerRestriction: tool}).target, haiku);
  assert.throws(() => validate({providerRestriction: user}), /A provider restriction requires/);
  assert.throws(() => validate({...restricted, providerRestriction: user, target: luna}), /eligible T3 delegation target/);
});

test('a quota retry keeps the policy tier and needs a fallback reason', () => {
  const retry = {request: {...request, retryTier: 'T1', excludedProviderInstanceIds: ['codex-main']}, target: haiku};
  const fallback = {tier: 'T1', reason: 'Codex returned a quota error before the test command started.'};
  assert.throws(() => validate(retry), /explicit fallback/);
  assert.throws(() => validate({...retry, fallback: {...fallback, reason: '   '}}), /explicit fallback/);
  assert.deepEqual(validate({...retry, fallback}).target, haiku);
  const caps = capabilities();
  caps.providers.shift();
  assert.deepEqual(validate({...retry, fallback, capabilities: caps}).target, haiku);
  assert.throws(() => validate({...retry, target: hydrogen}), /explicit fallback/);
  assert.deepEqual(validate({...retry, target: hydrogen, fallback: {tier: 'T1',
    reason: 'Codex rejected the call before launch and Claude cannot read the fixture.'}}).target, hydrogen);
  assert.throws(() => validate({...retry, request: {...retry.request, retryTier: 'T2'}, fallback}), /No eligible/);
});

test('a model-only override requires explicit user evidence and retains same-tier priority', () => {
  const userOverride = {model: 'gpt-6.2-sol', evidence: 'User chose Sol.'};
  const medium = {...sol, options: {reasoningEffort: 'medium'}};
  const override = {request: {...request, userOverride}};
  for (const evidence of [undefined, '   ']) {
    assert.throws(() => validate({request: {...request, userOverride: {...userOverride, evidence}}, target: medium}),
      /requires a valid model or tier and user request evidence/);
  }
  assert.equal(validate({...override, target: medium}).tier, 'T3');
  assert.throws(() => validate({...override, target: sol}), /eligible T3 delegation target/);
  assert.equal(validate({request: {...request, userOverride: {...userOverride, reasoning_effort: 'high'}},
    target: sol}).tier, 'T4');
  assert.throws(() => validate({...override, target: luna}), /eligible T3 delegation target/);
  const caps = capabilities();
  const backup = {...medium, providerInstanceId: 'codex-backup'};
  caps.providers.unshift({...caps.providers[0], providerInstanceId: backup.providerInstanceId});
  assert.throws(() => validate({...override, capabilities: caps, target: backup}), /explicit fallback/);
  assert.deepEqual(validate({...override, capabilities: caps, target: backup,
    fallback: {tier: 'T3', reason: 'The first instance lacks access to the fixture.'}}).target, backup);
});

test('a tier-only override requires explicit user evidence', () => {
  const userOverride = {tier: 'T4'};
  for (const evidence of [undefined, '   ']) {
    assert.throws(() => validate({request: {...request, userOverride: {...userOverride, evidence}}, target: sol}),
      /requires a valid model or tier and user request evidence/);
  }
  assert.equal(validate({request: {...request, userOverride: {...userOverride, evidence: 'User requested T4.'}},
    target: sol}).tier, 'T4');
});

test('registered and unregistered companions need evidence before raising the fixed classification', () => {
  const medium = {...sol, options: {reasoningEffort: 'medium'}};
  for (const companion of ['existing_flow_analysis', 'extra_checks']) {
    const composite = {taskTypes: ['run_tests', companion], compositeReason: 'context_continuity'};
    for (const compositeEvidence of [undefined, '   ']) {
      assert.throws(() => validate({request: {...composite, compositeEvidence}, target: medium}),
        /requires explicit compositeEvidence/);
    }
    assert.equal(validate({request: {...composite,
      compositeEvidence: 'The analysis needs runtime state captured by the test process.'}, target: medium}).tier, 'T3');
  }
  assert.equal(validate({request: {taskTypes: ['run_tests', 'extra_checks'], similarTaskType: 'run_tests',
    unregisteredTaskEvidence: 'The vendor check has no direct type and runs as a prescribed test command.'}}).tier, 'T1');
});

test('the unregistered default and similar-task mapping need classification evidence', () => {
  const unregistered = {taskType: 'interpret_vendor_profile'};
  const medium = {...sol, options: {reasoningEffort: 'medium'}};
  assert.throws(() => validate({request: unregistered, target: medium}), /requires unregisteredTaskEvidence/);
  const explained = {...unregistered, unregisteredTaskEvidence: 'The vendor profile exposes a new diagnostic format.'};
  assert.equal(validate({request: explained, target: medium}).tier, 'T3');
  const similar = {...explained, similarTaskType: 'run_tests'};
  assert.throws(() => validate({request: {...similar, unregisteredTaskEvidence: '   '}}), /requires unregisteredTaskEvidence/);
  assert.equal(validate({request: similar}).tier, 'T1');
});

test('promotion still needs policy evidence, including a prior tier above the fixed mapping', () => {
  const promotion = {previousTaskType: 'run_tests', previousTier: 'T1', tier: 'T2', reason: 'result_error',
    evidence: 'T1 reported green after executing a filtered test list.', reusedResult: false};
  const medium = {...luna, options: {reasoningEffort: 'medium'}};
  assert.equal(validate({request: {...request, promotion}, target: medium}).tier, 'T2');
  assert.throws(() => validate({request: {...request, promotion: {...promotion, evidence: ''}}, target: medium}),
    /permitted reason, evidence/);
  const later = {...promotion, previousTier: 'T3', tier: 'T4'};
  assert.throws(() => validate({request: {...request, promotion: later}, target: sol}), /previousTierEvidence/);
  assert.equal(validate({request: {...request, promotion: {...later,
    previousTierEvidence: 'The T3 attempt followed an earlier confirmed T2 result error.'}}, target: sol}).tier, 'T4');
});

test('delegate_task requires first-line metadata and uses only the supplied runtime capabilities', () => {
  const caps = capabilities();
  const first = resolveT3Selection(liveRequest, caps).candidates[0].target;
  const input = toolInput({request: liveRequest}, first);
  assert.deepEqual(validateT3ToolInput(input, caps).target, first);
  assert.throws(() => validateT3ToolInput({...input, task: `Run tests.\n${input.task}`}, capabilities()), /Start the task/);
  assert.throws(() => validateT3ToolInput({...input, task: 'AI Office delegation: {'}, capabilities()), /Invalid.*JSON/);
  assert.throws(() => validateT3ToolInput(toolInput([]), capabilities()), /accepts only/);
  assert.throws(() => validateT3ToolInput(toolInput({request: liveRequest, capabilities: caps}), {providers: []}), /accepts only/);
  for (const legacy of [request, {...request, routing: {policyVersion: 1, role: 'TestExecutor'}}]) {
    assert.throws(() => validateT3ToolInput(toolInput({request: legacy}), caps), /requires request.routing.policyVersion: 2/);
  }
  for (const invalid of [undefined, '', 'fixture-1']) {
    const invalidRequest = {...liveRequest, routing: {...liveRequest.routing, assignmentId: invalid}};
    assert.throws(() => validateT3ToolInput(toolInput({request: invalidRequest}, first), caps), /assignmentId.*UUID v4/);
  }
  assert.throws(() => validateT3ToolInput(input, {providers: []}), /No eligible/);
  assert.throws(() => validateT3ToolInput(toolInput({request: liveRequest}, {...first, options: {}}), caps),
    /exact providerInstanceId, model and options/);
  assert.throws(() => validateT3ToolInput(toolInput({request: liveRequest}, {...first, driverKind: 'codex'}), caps),
    /exact providerInstanceId, model and options/);
});

test('version 2 enforces the highest ranked exact target across all eligible host providers', () => {
  const request = liveRequest;
  const {routing} = request;
  const caps = capabilities();
  const {candidates: [first, second, third], routing: {allowedProviderInstanceIds}} = resolveT3Selection(request, caps);
  assert.equal(new Set([first, second, third].map(candidate => candidate.driverKind)).size, 3);
  const run = (metadata, chosen = first.target) => validateT3ToolInput(toolInput(metadata, chosen), caps);
  assert.equal(first.driverKind, 'claudeAgent');
  assert.deepEqual(run({request}).target, haiku);
  assert.throws(() => run({request}, second.target), /first ranked/);
  const nextAssignment = {...request, routing: {...routing, assignmentId: '00000000-0000-4000-8000-000000000002'}};
  assert.deepEqual(run({request: nextAssignment}, luna).target, luna);
  assert.throws(() => run({request: nextAssignment}, haiku), /first ranked/);
  assert.throws(() => run({request, fallback: {tier: 'T1', reason: 'free form'}}, second.target), /accepts only/);
  for (const ids of [[], ['codex-main'], [...allowedProviderInstanceIds, 'unknown']]) {
    assert.throws(() => run({request: {...request, routing: {...routing, allowedProviderInstanceIds: ids}}}),
      /must match the provider IDs/);
  }
  const attempts = [{tier: first.tier, target: first.target, reason: 'unavailable', executionState: 'before_start',
    evidence: 'The provider refused the call during startup.'}];
  const retried = {...request, routing: {...routing, attempts}};
  assert.deepEqual(run({request: retried}, second.target).target, second.target);
  assert.throws(() => run({request: retried}, first.target), /exact providerInstanceId/);
  caps.providers.find(provider => provider.providerInstanceId === second.target.providerInstanceId).runtimeModes =
    ['approval-required'];
  assert.throws(() => run({request: retried}, second.target), /exact providerInstanceId/);
  assert.deepEqual(run({request: retried}, third.target).target, third.target);
});

test('a live evidenced restriction preserves operator scope and selects only the requested provider', t => {
  t.after(() => { delete process.env[operatorScopeKey]; });
  const caps = capabilities();
  const request = {...liveRequest, providerInstanceId: 'claude-team'};
  const providerRestriction = {kind: 'user_requested', evidence: 'User specified Claude for these tests.'};
  const run = (metadata, chosen = haiku) => validateT3ToolInput(toolInput(metadata, chosen), caps);
  assert.throws(() => run({request}), /A provider restriction requires/);
  assert.deepEqual(run({request, providerRestriction}).target, haiku);
  assert.throws(() => run({request, providerRestriction}, luna), /exact providerInstanceId/);

  process.env[operatorScopeKey] = 'codex-main';
  assert.throws(() => run({request, providerRestriction}), /provider_not_allowed/);
  const widening = {...request, routing: {...request.routing, allowedProviderInstanceIds: ['codex-main', 'claude-team']}};
  assert.throws(() => run({request: widening, providerRestriction}), /must match the provider IDs/);
  process.env[operatorScopeKey] = '';
  assert.throws(() => run({request: liveRequest}, luna), /AI_OFFICE_ALLOWED_PROVIDER_INSTANCE_IDS/);
});

test('version 2 cannot use the implementing model on review or bypass review checks with a host role', () => {
  const routing = {policyVersion: 2, role: 'Implementer', assignmentId};
  const request = {taskType: 'general_function', routing, avoidModels: []};
  const medium = {...sol, options: {reasoningEffort: 'medium'}};
  assert.throws(() => validate({request, role: 'review', target: medium}), /review routing role/);
  const review = {...request, taskType: 'general_code_review', avoidModels: [medium.model], providerInstanceId: 'codex-main'};
  assert.throws(() => validate({request: review, role: 'review', target: medium,
    providerRestriction: {kind: 'user_requested', evidence: 'User specified Codex.'}}), /implementing_provider_family/);
});

test('live reviewer guard accepts cross-company targets and rejects same-company model overrides', () => {
  const caps = capabilities();
  const routing = {policyVersion: 2, role: 'Reviewer', workSize: 'M', assignmentId};
  const request = {taskType: 'general_code_review', routing, avoidModels: ['claude-opus-5-5']};
  const run = (request, chosen) => validateT3ToolInput({...toolInput({request}, chosen), role: 'review'}, caps);
  const selected = resolveT3Selection(request, caps).candidates[0].target;
  assert.notEqual(selected.providerInstanceId, 'claude-team');
  assert.deepEqual(run(request, selected).target, selected);

  const sonnet = target('claude-team', 'claude-sonnet-5-5', 'effort', 'medium');
  const userOverride = {model: sonnet.model, evidence: 'User requested Sonnet.'};
  assert.throws(() => run({...request, userOverride}, sonnet), /implementing_provider_family/);
  assert.throws(() => run({...request, avoidModels: ['unrecognized-implementation']}, selected),
    /implementation_family_unknown/);
});

const assert = require('node:assert/strict');
const {spawnSync} = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const {resolveT3Selection} = require('./t3-model-selection.cjs');

const operatorScopeKey = 'AI_OFFICE_ALLOWED_PROVIDER_INSTANCE_IDS';
test.before(() => { delete process.env[operatorScopeKey]; });

const codexModel = (id, ...values) => ({id, options: [{id: 'reasoningEffort', values}]});
const claudeModel = (id, ...values) => ({id, options: [{id: 'effort', values}]});
const geminiModel = (id, ...values) => ({id, options: [{id: 'thought_level', values}]});
const target = (providerInstanceId, model, options) => ({providerInstanceId, model, options});

function provider(providerInstanceId, driverKind, models, overrides) {
  return {providerInstanceId, driverKind, models, canRunChildTask: true,
    canRunCrossProviderChildTask: true, constraints: [], ...overrides};
}

function capabilities() {
  return {
    inheritedProviderInstanceId: 'codex-main',
    runtimeMode: 'full-access',
    providers: [
      provider('codex-main', 'codex', [
        codexModel('gpt-6-luna', 'low', 'medium'),
        codexModel('gpt-6.2-sol', 'medium', 'high'),
        codexModel('gpt-6.2-astra', 'high'),
      ]),
      provider('claude-team', 'claudeAgent', [
        claudeModel('claude-haiku-5-5', 'low', 'medium'),
        claudeModel('claude-sonnet-5-5', 'medium'),
        claudeModel('claude-opus-5-5', 'high', 'max'),
      ]),
      provider('gemini-main', 'antigravity', [
        geminiModel('gemini-4-hydrogen', 'low', 'medium', 'high', 'xhigh'),
        geminiModel('gemini-4-carbon', 'low', 'medium', 'high'),
        geminiModel('gemini-4-neon', 'low', 'medium', 'high', 'xhigh'),
      ]),
    ],
  };
}

const resolve = (request, caps = capabilities()) => resolveT3Selection(request, caps);
const targets = result => result.candidates.map(candidate => candidate.target);

test('T1 through T5 preserve the task grade and emit the exact provider model and option', () => {
  const matrix = [
    ['git_commit', 'T1', 'gpt-6-luna', 'low', 'claude-haiku-5-5', 'low', 'gemini-4-hydrogen', 'low'],
    ['fix_import', 'T2', 'gpt-6-luna', 'medium', 'claude-haiku-5-5', 'medium', 'gemini-4-hydrogen', 'medium'],
    ['general_function', 'T3', 'gpt-6.2-sol', 'medium', 'claude-sonnet-5-5', 'medium', 'gemini-4-neon', 'low'],
    ['related_multi_file_change', 'T4', 'gpt-6.2-sol', 'high', 'claude-opus-5-5', 'high', 'gemini-4-neon', 'medium'],
    ['system_architecture_design', 'T5', 'gpt-6.2-astra', 'high', 'claude-opus-5-5', 'max', 'gemini-4-neon', 'high'],
  ];
  for (const [taskType, tier, codex, reasoningEffort, claude, effort, gemini, thoughtLevel] of matrix) {
    const result = resolve({taskType, role: 'Explorer'});
    assert.equal(result.selectedTier, tier, taskType);
    assert.equal(result.decision, 'fixed_mapping', taskType);
    assert.ok(result.candidates.every(candidate => candidate.tier === tier && candidate.rationale), taskType);
    assert.deepEqual(targets(result), [
      target('codex-main', codex, {reasoningEffort}),
      target('claude-team', claude, {effort}),
      target('gemini-main', gemini, {thought_level: thoughtLevel}),
    ], taskType);
  }
});

test('task preference orders candidates without removing same-tier fallback options', () => {
  for (const taskType of ['find_file_or_code', 'find_symbol_usage']) {
    const result = resolve({taskType});
    assert.equal(result.selectedTier, 'T2');
    assert.deepEqual(targets(result).map(candidate => candidate.providerInstanceId), [
      'gemini-main', 'codex-main', 'claude-team',
    ]);
  }
  for (const taskType of ['general_code_review', 'general_technical_documentation']) {
    const result = resolve({taskType});
    assert.equal(result.selectedTier, 'T3');
    assert.deepEqual(targets(result).map(candidate => candidate.providerInstanceId), [
      'claude-team', 'codex-main', 'gemini-main',
    ]);
  }
});

test('planning and requirement work prefers exact profiles by task type across roles', () => {
  const sonnet = target('claude-team', 'claude-sonnet-5-5', {effort: 'medium'});
  const opus = target('claude-team', 'claude-opus-5-5', {effort: 'high'});
  const matrix = [
    ['simple_execution_plan', 'T2', target('codex-main', 'gpt-6-luna', {reasoningEffort: 'medium'})],
    ['implementation_plan', 'T3', sonnet],
    ['requirements_gap_review', 'T3', sonnet],
    ['task_dependency_analysis', 'T3', target('codex-main', 'gpt-6.2-sol', {reasoningEffort: 'medium'})],
    ['complex_requirements_analysis', 'T4', opus],
    ['detailed_feature_design', 'T4', opus],
    ['wide_change_strategy', 'T5', target('gemini-main', 'gemini-4-neon', {thought_level: 'high'})],
    ['complex_requirement_conflict_resolution', 'T5', target('codex-main', 'gpt-6.2-astra', {reasoningEffort: 'high'})],
  ];
  for (const [taskType, tier, preferred] of matrix) {
    const result = resolve({taskType, role: 'Planner'});
    assert.deepEqual(result, resolve({taskType, role: 'Questioner'}), taskType);
    assert.equal(result.selectedTier, tier, taskType);
    assert.equal(result.decision, 'fixed_mapping', taskType);
    assert.deepEqual(result.candidates.map(candidate => candidate.tier), [tier, tier, tier], taskType);
    assert.deepEqual(targets(result)[0], preferred, taskType);
  }
});

test('an exact provider instance limits selection and tied profiles favor the inherited instance', () => {
  const caps = capabilities();
  const anotherCodex = {...caps.providers[0], providerInstanceId: 'codex-team'};
  caps.providers.unshift(anotherCodex);
  const request = {taskType: 'general_function'};
  assert.deepEqual(targets(resolve(request, caps)).slice(0, 2).map(candidate => candidate.providerInstanceId),
    ['codex-main', 'codex-team']);
  assert.deepEqual(targets(resolve({...request, providerInstanceId: 'codex-team'}, caps)), [
    target('codex-team', 'gpt-6.2-sol', {reasoningEffort: 'medium'}),
  ]);
  assert.deepEqual(targets(resolve({...request, providerInstanceId: 'codex'}, caps)), []);
});

test('target permissions and explicitly advertised runtime modes both gate candidates', () => {
  const caps = capabilities();
  caps.providers[0].canRunCrossProviderChildTask = false;
  caps.providers[1].canRunCrossProviderChildTask = false;
  caps.providers[2].runtimeModes = ['approval-required'];
  const request = {taskType: 'git_commit'};
  assert.deepEqual(targets(resolve(request, caps)), [target('codex-main', 'gpt-6-luna', {reasoningEffort: 'low'})]);
  caps.providers[2].runtimeModes.push(caps.runtimeMode);
  delete caps.inheritedProviderInstanceId;
  assert.deepEqual(targets(resolve(request, caps)), [target('gemini-main', 'gemini-4-hydrogen', {thought_level: 'low'})]);
  caps.providers[2].canRunChildTask = false;
  assert.deepEqual(targets(resolve(request, caps)), []);
});

test('unlisted models, mismatched model IDs, and unadvertised effort values are ineligible', () => {
  const caps = capabilities();
  caps.providers[0].models = [
    {id: 'gpt-6.2-sol', label: 'GPT used for this task', options: [{id: 'effort', values: ['high']}]},
    codexModel('GPT-6.2-SOL', 'high'), codexModel('other-model', 'high'),
  ];
  caps.providers[1].models = [claudeModel('claude-opus-5-5', 'max')];
  caps.providers[2].omittedModels = 4;
  caps.providers[2].models = [{id: 'other-model', label: 'gemini-4-neon'}];
  const result = resolve({taskType: 'related_multi_file_change'}, caps);
  assert.equal(result.selectedTier, 'T4');
  assert.deepEqual(targets(result), []);
});

test('a Gemini reasoning profile requires the exact advertised option and choice', () => {
  const caps = capabilities();
  const request = {taskType: 'related_multi_file_change', providerInstanceId: 'gemini-main'};
  for (const options of [undefined, [{id: 'thoughtLevel', values: ['medium']}],
    [{id: 'thought_level', values: ['MEDIUM']}], [{id: 'thought_level', values: 'medium', default: 'medium'}],
    [{id: 'thought_level', values: ['high']}]]) {
    caps.providers[2].models = [{id: 'gemini-4-neon', options}];
    assert.deepEqual(targets(resolve(request, caps)), [], JSON.stringify(options));
  }
});

test('an assessed profile without an effort sends an explicit empty options object', () => {
  const caps = capabilities();
  const model = 'gemini-4-carbon';
  const policy = {profiles: [{driverKind: 'antigravity', model, tier: 'T4', rationale: 'Fixture without effort'}]};
  const request = {taskType: 'related_multi_file_change'};
  assert.deepEqual(targets(resolveT3Selection(request, caps, policy)), [target('gemini-main', model, {})]);
  const userOverride = {model, reasoning_effort: 'high', evidence: 'User chose an explicit effort'};
  assert.deepEqual(targets(resolveT3Selection({...request, userOverride}, caps, policy)), []);
});

test('explicit model, effort, and tier keep shared override precedence', () => {
  const taskType = 'git_commit';
  const model = 'claude-opus-5-5';
  const evidence = 'User chose Opus';
  const exact = resolve({taskType, userOverride: {model, reasoning_effort: 'max', evidence}});
  assert.equal(exact.baseTier, 'T1');
  assert.equal(exact.selectedTier, 'T5');
  assert.equal(exact.decision, 'user_override');
  assert.deepEqual(targets(exact), [target('claude-team', model, {effort: 'max'})]);
  const grade = resolve({taskType, userOverride: {tier: 'T4', evidence}});
  assert.deepEqual(grade.candidates.map(candidate => candidate.tier), ['T4', 'T4', 'T4']);
  assert.deepEqual(targets(resolve({taskType, userOverride: {model, tier: 'T3', evidence}})), []);
  assert.deepEqual(targets(resolve({taskType, userOverride: {model, reasoning_effort: 'ultra', evidence}})), []);
  const gemini = resolve({taskType, userOverride: {model: 'gemini-4-neon', reasoning_effort: 'medium', evidence}});
  assert.equal(gemini.selectedTier, 'T4');
  assert.deepEqual(targets(gemini), [target('gemini-main', 'gemini-4-neon', {thought_level: 'medium'})]);
  assert.deepEqual(targets(resolve({taskType,
    userOverride: {model: 'gemini-4-hydrogen', reasoning_effort: 'xhigh', evidence},
  })), []);
});

test('model-only overrides retain the minimum executable grade and exact overrides may lower it', () => {
  const evidence = 'User chose the model';
  const sol = 'gpt-6.2-sol';
  const opus = 'claude-opus-5-5';
  for (const [taskType, userOverride, expected] of [
    ['system_architecture_design', {model: sol}, []],
    ['git_status', {model: opus}, [target('claude-team', opus, {effort: 'high'})]],
    ['general_function', {model: sol}, [target('codex-main', sol, {reasoningEffort: 'medium'})]],
    ['system_architecture_design', {model: sol, tier: 'T3'}, [target('codex-main', sol, {reasoningEffort: 'medium'})]],
    ['system_architecture_design', {model: sol, reasoning_effort: 'high'}, [target('codex-main', sol, {reasoningEffort: 'high'})]],
  ]) {
    assert.deepEqual(targets(resolve({taskType, userOverride: {...userOverride, evidence}})), expected);
  }
});

test('minimum tier is chosen across all executable provider instances after hard filters', () => {
  const caps = capabilities();
  const model = 'gpt-6.2-sol';
  const request = {taskType: 'general_function', userOverride: {model, evidence: 'User named Sol'}};
  caps.providers[0].models = [codexModel(model, 'high')];
  const backup = provider('codex-backup', 'codex', [codexModel(model, 'medium')]);
  caps.providers.push(backup);
  assert.deepEqual(targets(resolve(request, caps)), [target('codex-backup', model, {reasoningEffort: 'medium'})]);
  backup.canRunCrossProviderChildTask = false;
  assert.deepEqual(targets(resolve(request, caps)), [target('codex-main', model, {reasoningEffort: 'high'})]);
  backup.canRunCrossProviderChildTask = true;
  caps.providers[0].models = [codexModel(model, 'medium', 'high')];
  const retry = {...request, retryTier: 'T4', excludedProviderInstanceIds: ['codex-backup']};
  assert.deepEqual(targets(resolve(retry, caps)), [target('codex-main', model, {reasoningEffort: 'high'})]);
});

test('avoiding a model changes its rank and preserves it as a fallback', () => {
  const request = {taskType: 'deep_important_code_review'};
  const sol = target('codex-main', 'gpt-6.2-sol', {reasoningEffort: 'high'});
  const opus = target('claude-team', 'claude-opus-5-5', {effort: 'high'});
  const normal = targets(resolve(request));
  assert.deepEqual(normal[0], sol);
  const avoid = {...request, avoidModels: [sol.model]};
  const ordered = targets(resolve(avoid));
  assert.deepEqual(ordered[0], opus);
  assert.deepEqual(ordered, [...normal.filter(item => item.model !== sol.model), sol]);
  assert.deepEqual(targets(resolve({...avoid, providerInstanceId: 'codex-main'})), [sol]);
});

test('empty T3 selections distinguish policy, provider, runtime and tier exclusions', () => {
  const caps = capabilities();
  const taskType = 'system_architecture_design';
  const evidence = 'User requested the exact profile';
  const check = (request, reason) => {
    const result = resolve(request, caps);
    assert.deepEqual(result.candidates, []);
    assert.ok(result.exclusions.some(item => item.reason === reason), reason);
    const executable = resolve({taskType: request.taskType, providerInstanceId: request.providerInstanceId}, caps).candidates;
    for (const alternative of result.alternatives) {
      assert.ok(executable.some(({tier, target}) => alternative.tier === tier && alternative.model === target.model &&
        alternative.providerInstanceId === target.providerInstanceId &&
        alternative.reasoning_effort === Object.values(target.options)[0]), JSON.stringify(alternative));
    }
    if (executable.length) assert.ok(result.alternatives.length);
  };
  check({taskType, userOverride: {model: 'unassessed-model', evidence}}, 'not_in_policy');
  const opus = {model: 'claude-opus-5-5', reasoning_effort: 'xhigh', evidence};
  check({taskType, userOverride: opus}, 'not_in_policy');
  const status = resolve({taskType: 'git_status', userOverride: opus}, caps);
  assert.deepEqual(status.candidates, []);
  assert.ok(status.exclusions.some(item => item.reason === 'not_in_policy'));
  assert.deepEqual(status.alternatives.filter(item => item.model === opus.model), [
    {model: opus.model, tier: 'T4', reasoning_effort: 'high', providerInstanceId: 'claude-team'},
  ]);
  check({taskType, userOverride: {model: 'gpt-6.2-sol', evidence}}, 'tier_too_low');
  const request = {taskType, providerInstanceId: 'claude-team', userOverride: {model: 'claude-opus-5-5', evidence}};
  caps.providers[1].canRunChildTask = false;
  check(request, 'provider_unavailable');
  caps.providers[1].canRunChildTask = true;
  caps.providers[1].models = [claudeModel('claude-opus-5-5', 'high')];
  check(request, 'runtime_unsupported');
});

test('quota exclusions keep the attempted tier and respect an explicit provider or model', () => {
  const taskType = 'related_multi_file_change';
  const request = {taskType, excludedProviderInstanceIds: ['codex-main'], retryTier: 'T4'};
  assert.deepEqual(targets(resolve(request)), [
    target('claude-team', 'claude-opus-5-5', {effort: 'high'}),
    target('gemini-main', 'gemini-4-neon', {thought_level: 'medium'}),
  ]);
  assert.deepEqual(targets(resolve({...request, providerInstanceId: 'codex-main'})), []);
  const override = {model: 'gpt-6.2-sol', evidence: 'User chose this model'};
  assert.deepEqual(targets(resolve({...request, userOverride: override})), []);

  const caps = capabilities();
  caps.providers.shift();
  const backup = provider('codex-backup', 'codex', [codexModel('gpt-6.2-sol', 'medium', 'high')]);
  caps.providers.push(backup);
  const retry = resolve({...request, userOverride: override}, caps);
  assert.deepEqual(targets(retry), [target('codex-backup', 'gpt-6.2-sol', {reasoningEffort: 'high'})]);
  assert.equal(retry.selectedTier, 'T4');
  const explicitEffort = {...override, reasoning_effort: 'medium'};
  assert.deepEqual(targets(resolve({...request, userOverride: explicitEffort}, caps)), []);
  backup.models = [codexModel('gpt-6.2-sol', 'medium')];
  assert.deepEqual(targets(resolve({...request, userOverride: override}, caps)), []);
  assert.throws(() => resolve({...request, userOverride: override, retryTier: undefined}, caps), /requires both/);
  assert.throws(() => resolve({taskType, retryTier: 'T4'}), /requires both/);
});

test('shared classification retains composite, high-risk, similar-task, and promotion decisions', () => {
  const composite = {taskTypes: ['git_commit', 'related_multi_file_change']};
  assert.throws(() => resolve(composite), /must be split/);
  assert.equal(resolve({...composite, compositeReason: 'context_continuity'}).selectedTier, 'T4');

  const taskType = 'general_bug_fix';
  const risk = {taskType: 'deep_security_analysis', evidence: 'Authentication boundary'};
  assert.equal(resolve({taskType, risk}).selectedTier, 'T5');
  const promotion = {previousTaskType: taskType, previousTier: 'T3', tier: 'T4', reason: 'result_error',
    evidence: 'Previous result mishandled the empty case', reusedResult: false};
  assert.equal(resolve({taskType, promotion}).selectedTier, 'T4');
  assert.throws(() => resolve({taskType, promotion: {...promotion, reason: 'usage_balance'}}), /permitted reason/);
  assert.equal(resolve({taskType: 'new_task', similarTaskType: 'find_file_or_code'}).selectedTier, 'T2');
});

test('CLI accepts JSON files and a standard input envelope', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-office-t3-selection-'));
  const requestFile = path.join(dir, 'request.json');
  const capabilitiesFile = path.join(dir, 'capabilities.json');
  t.after(() => {
    fs.unlinkSync(requestFile);
    fs.unlinkSync(capabilitiesFile);
    fs.rmdirSync(dir);
  });
  const request = {taskType: 'general_function'};
  const caps = capabilities();
  const script = path.join(__dirname, 't3-model-selection.cjs');
  const cli = (args, input, env = process.env) =>
    spawnSync(process.execPath, [script, ...args], {input, env, encoding: 'utf8'});
  fs.writeFileSync(requestFile, '\uFEFF' + JSON.stringify(request));
  fs.writeFileSync(capabilitiesFile, JSON.stringify(caps));

  const files = cli([requestFile, capabilitiesFile]);
  assert.equal(files.status, 0, files.stderr);
  const stdin = cli(['-'], JSON.stringify({request, capabilities: caps}));
  assert.equal(stdin.status, 0, stdin.stderr);
  assert.deepEqual(JSON.parse(files.stdout), resolve(request, caps));
  assert.equal(stdin.stdout, files.stdout);
  const invalid = cli(['-'], JSON.stringify({request, capabilities: {}}));
  assert.equal(invalid.status, 1);
  assert.match(invalid.stderr, /Invalid T3 provider capabilities/);
  const scoped = cli(['-'], JSON.stringify({request: v2('general_function', 'Implementer'), capabilities: caps}),
    {...process.env, [operatorScopeKey]: 'claude-team'});
  assert.equal(scoped.status, 0, scoped.stderr);
  assert.deepEqual(JSON.parse(scoped.stdout).routing.allowedProviderInstanceIds, ['claude-team']);
});

const assignmentId = (sequence = 1) => '00000000-0000-4000-8000-' + sequence.toString(16).padStart(12, '0');
const v2 = (taskType, role, routing = {}, request = {}) => ({
  taskType, ...request, routing: {policyVersion: 2, role, assignmentId: assignmentId(), ...routing},
});
const deniedBeforeStart = (candidate, reason) => ({
  tier: candidate.tier, target: candidate.target, executionState: 'before_start', reason, evidence: 'Provider receipt #1',
});

test('version 2 scores only the classified tier with configurable job weights, task fit and neutral unknown signals', () => {
  const impl = v2('general_function', 'Implementer');
  const planning = v2('general_function', 'Planner');
  const result = resolve(impl);
  assert.equal(result.routing.assignmentId, impl.routing.assignmentId);
  assert.deepEqual(result.routing.allowedProviderInstanceIds, ['claude-team', 'codex-main', 'gemini-main']);
  assert.deepEqual(result.candidates.map(candidate => candidate.target.providerInstanceId).sort(),
    result.routing.allowedProviderInstanceIds);
  assert.ok(result.candidates.find(candidate => candidate.driverKind === 'codex').scoreBreakdown.roleFit > 0);
  assert.ok(resolve(planning).candidates.find(candidate => candidate.driverKind === 'claudeAgent').scoreBreakdown.roleFit > 0);
  for (const candidate of result.candidates) {
    assert.equal(candidate.score, Object.values(candidate.scoreBreakdown).reduce((sum, value) => sum + value));
    assert.equal(candidate.scoreBreakdown.load, 0);
    assert.equal(candidate.scoreBreakdown.quota, 0);
  }
  for (const [size, workTier] of Object.entries({XS: 'T1', S: 'T2', M: 'T3', L: 'T4', XL: 'T5'})) {
    const result = resolve(v2('run_tests', 'TestExecutor', {workSize: size}));
    assert.equal(result.routing.workTier, workTier);
    assert.ok(result.candidates.every(candidate => candidate.tier === 'T1'));
  }
  for (const taskType of ['find_file_or_code', 'find_symbol_usage']) {
    const search = resolve(v2(taskType, 'Explorer')).candidates.find(candidate => candidate.driverKind === 'antigravity');
    assert.deepEqual(search.target, target('gemini-main', 'gemini-4-hydrogen', {thought_level: 'medium'}));
    assert.ok(search.scoreBreakdown.taskFit > 0);
  }
  const policy = structuredClone(require('../config/t3-model-policy.json'));
  policy.routing.taskWeights.general_function = {roleFit: 0, context: 100, toolUse: 0, speed: 0, efficiency: 0};
  const reweighted = resolveT3Selection(impl, capabilities(), policy);
  assert.deepEqual(targets(reweighted), targets(result));
  const scores = Object.fromEntries(reweighted.candidates.map(candidate => [candidate.driverKind, candidate.score]));
  assert.equal(scores.antigravity, scores.claudeAgent);
  assert.ok(scores.claudeAgent > scores.codex);
});

test('a Carbon override requires an assessed policy profile as well as runtime support', () => {
  const model = 'gemini-4-carbon';
  const request = v2('related_multi_file_change', 'Implementer', {}, {
    userOverride: {model, reasoning_effort: 'high', evidence: 'User requested Carbon high'},
  });
  const result = resolve(request);
  assert.deepEqual(result.candidates, []);
  assert.ok(result.exclusions.some(item => item.model === model && item.reason === 'not_in_policy'));

  const policy = structuredClone(require('../config/t3-model-policy.json'));
  policy.profiles.push({driverKind: 'antigravity', model, tier: 'T4',
    reasoning: {id: 'thought_level', value: 'high'}, rationale: 'Assessed Carbon profile'});
  const configured = resolveT3Selection(request, capabilities(), policy);
  assert.equal(configured.selectedTier, 'T4');
  assert.deepEqual(targets(configured), [target('gemini-main', model, {thought_level: 'high'})]);
});

test('version 2 requires a canonical assignment ID and complete positive provider weights', () => {
  for (const invalid of [undefined, null, 1, '', 'assignment-1', assignmentId() + '\n',
    '00000000-0000-1000-8000-000000000001', '00000000-0000-4000-7000-000000000001',
    assignmentId(0xab).toUpperCase()]) {
    assert.throws(() => resolve(v2('run_tests', 'TestExecutor', {assignmentId: invalid})), /assignmentId.*UUID v4/);
  }

  const request = v2('run_tests', 'TestExecutor');
  const policy = structuredClone(require('../config/t3-model-policy.json'));
  for (const invalid of [undefined, 0, -1, Infinity, '35']) {
    policy.routing.providerWeights.codex = invalid;
    assert.throws(() => resolveT3Selection(request, capabilities(), policy), /provider weights/);
  }
});

test('first assignments follow provider weights independently of instance count and renormalize among eligible providers', () => {
  const allProviders = capabilities();
  const reduced = {...allProviders, providers: allProviders.providers.filter(item => item.driverKind !== 'antigravity')};
  const extra = {...allProviders, providers: [...allProviders.providers,
    {...allProviders.providers[0], providerInstanceId: 'codex-backup'}]};
  const allCounts = {codex: 0, claudeAgent: 0, antigravity: 0};
  const reducedCounts = {codex: 0, claudeAgent: 0};
  const sample = 2500;
  for (let sequence = 1; sequence <= sample; sequence++) {
    const request = v2('general_function', 'Implementer', {assignmentId: assignmentId(sequence)});
    const all = resolve(request, allProviders).candidates;
    const fewer = resolve(request, reduced).candidates;
    assert.equal(resolve(request, extra).candidates[0].driverKind, all[0].driverKind);
    assert.deepEqual(fewer, all.filter(candidate => candidate.driverKind !== 'antigravity'));
    allCounts[all[0].driverKind]++;
    reducedCounts[fewer[0].driverKind]++;
  }
  const assertShares = (counts, shares) => {
    for (const [driver, share] of Object.entries(shares)) {
      assert.ok(Math.abs(counts[driver] / sample - share) < 0.03, driver + ': ' + counts[driver] + '/' + sample);
    }
  };
  assertShares(allCounts, {codex: 0.35, claudeAgent: 0.40, antigravity: 0.25});
  assertShares(reducedCounts, {codex: 35 / 75, claudeAgent: 40 / 75});
});

test('instances of the same provider use score to decide the best exact target', () => {
  const caps = capabilities();
  caps.providers.push({...caps.providers[0], providerInstanceId: 'codex-backup'});
  const request = v2('general_function', 'Implementer', {providerSignals: [
    {providerInstanceId: 'codex-main', remainingQuotaPercent: 20, loadPercent: 80, evidence: 'Observed capacity'},
    {providerInstanceId: 'codex-backup', remainingQuotaPercent: 80, loadPercent: 20, evidence: 'Observed capacity'},
  ]});
  const [first, second] = resolve(request, caps).candidates.filter(candidate => candidate.driverKind === 'codex');
  assert.equal(first.target.providerInstanceId, 'codex-backup');
  assert.ok(first.score > second.score);
  assert.equal(second.target.providerInstanceId, 'codex-main');
});

test('T5 architecture tasks use Opus max as the Claude candidate even when Fable is advertised', () => {
  const caps = capabilities();
  const claude = caps.providers.find(item => item.driverKind === 'claudeAgent');
  const model = 'claude-fable-5-2';
  claude.models.push(claudeModel(model, 'xhigh'));
  const opus = target('claude-team', 'claude-opus-5-5', {effort: 'max'});
  const userOverride = {model, reasoning_effort: 'xhigh', evidence: 'User requested the exact profile'};
  for (const [taskType, role] of [
    ['core_architecture_change', 'Implementer'],
    ['project_wide_redesign', 'Specialist'],
  ]) {
    for (const request of [{taskType}, v2(taskType, role)]) {
      const result = resolve(request, caps);
      assert.equal(result.selectedTier, 'T5');
      assert.deepEqual(targets(result).filter(candidate => candidate.providerInstanceId === 'claude-team'), [opus]);
      assert.ok(targets(result).some(candidate => candidate.providerInstanceId === 'codex-main'));
      assert.ok(targets(result).every(candidate => candidate.model !== model));

      const override = resolve({...request, userOverride}, caps);
      assert.deepEqual(override.candidates, []);
      assert.ok(override.exclusions.some(item => item.model === model && item.reason === 'not_in_policy'));
    }
  }
});

test('ties ignore inventory order and inherited provider and rank the same exact target deterministically', () => {
  const caps = capabilities();
  const extra = {...caps.providers[0], providerInstanceId: 'codex-backup'};
  caps.providers.push(extra);
  const request = v2('general_function', 'Implementer');
  const result = targets(resolve(request, caps));
  const policy = structuredClone(require('../config/t3-model-policy.json'));
  policy.profiles.reverse();
  caps.providers.reverse();
  caps.inheritedProviderInstanceId = extra.providerInstanceId;
  assert.deepEqual(targets(resolveT3Selection(request, caps, policy)), result);
});

test('host scope accounts for each provider capability and remains independent of a task restriction', () => {
  const caps = capabilities();
  const [codex, claude, gemini] = caps.providers;
  codex.canRunCrossProviderChildTask = false;
  claude.runtimeModes = ['approval-required'];
  gemini.canRunCrossProviderChildTask = false;
  caps.providers.push(
    provider('unknown-kind', 'unsupported', []),
    {...codex, providerInstanceId: 'disabled', canRunChildTask: false},
    {...codex, providerInstanceId: 'missing-models', canRunCrossProviderChildTask: true, models: null},
    {...codex, providerInstanceId: 'unassessed-models', canRunCrossProviderChildTask: true,
      models: [codexModel('unassessed-model', 'medium')]},
    {...codex, providerInstanceId: 'codex-backup', canRunCrossProviderChildTask: true},
  );
  const request = v2('general_function', 'Implementer', {}, {providerInstanceId: 'codex-main'});
  const result = resolve(request, caps);
  assert.deepEqual(result.routing.allowedProviderInstanceIds, ['codex-backup', 'codex-main']);
  assert.deepEqual(result.candidates.map(candidate => candidate.target.providerInstanceId), ['codex-main']);
  assert.deepEqual(Object.fromEntries(result.routing.providerExclusions.map(({providerInstanceId, reason}) =>
    [providerInstanceId, reason])), {
    'claude-team': 'provider_runtime_unavailable',
    'gemini-main': 'provider_cross_provider_disabled',
    'unknown-kind': 'provider_unsupported_driver',
    disabled: 'provider_child_tasks_disabled',
    'missing-models': 'provider_models_unavailable',
    'unassessed-models': 'provider_models_unavailable',
    'codex-backup': 'provider_not_requested',
  });
});

test('the optional request assertion must match the full capability and operator scope', t => {
  t.after(() => { delete process.env[operatorScopeKey]; });
  const request = v2('general_function', 'Implementer');
  const assertScope = allowedProviderInstanceIds => resolve({...request, routing: {...request.routing,
    allowedProviderInstanceIds}});
  const all = ['gemini-main', 'codex-main', 'claude-team'];
  assert.deepEqual(assertScope(all), resolve(request));
  for (const ids of [[], ['codex-main'], [...all, 'offline'], ['unknown', ...all.slice(1)]]) {
    assert.throws(() => assertScope(ids), /must match the provider IDs/);
  }
  assert.throws(() => assertScope([...all, 'codex-main']), /distinct non-empty/);

  process.env[operatorScopeKey] = ' claude-team, temporarily-offline ';
  const scoped = assertScope(['claude-team']);
  assert.deepEqual(scoped.routing.allowedProviderInstanceIds, ['claude-team']);
  assert.deepEqual(scoped.candidates.map(candidate => candidate.target.providerInstanceId), ['claude-team']);
  assert.ok(scoped.routing.providerExclusions.some(exclusion =>
    exclusion.providerInstanceId === 'codex-main' && exclusion.reason === 'provider_not_allowed'));
  assert.throws(() => assertScope(all), /must match the provider IDs/);
  process.env[operatorScopeKey] = 'temporarily-offline';
  assert.deepEqual(assertScope([]).candidates, []);
  for (const configured of ['', ' ', 'codex-main,', 'codex-main, codex-main', 'invalid id']) {
    process.env[operatorScopeKey] = configured;
    assert.throws(() => resolve(request), /AI_OFFICE_ALLOWED_PROVIDER_INSTANCE_IDS/);
  }
});

test('scope, observed capacity and review independence narrow the eligible runtime capabilities', () => {
  const signal = {providerInstanceId: 'codex-main', remainingQuotaPercent: 15, loadPercent: 90, evidence: 'Capacity readout'};
  const request = v2('general_function', 'Implementer', {providerSignals: [signal]});
  const codex = resolve(request).candidates.find(candidate => candidate.driverKind === 'codex');
  assert.ok(codex.scoreBreakdown.quota < 0 && codex.scoreBreakdown.load < 0);
  const caps = capabilities();
  caps.providers[0].canRunChildTask = false;
  assert.deepEqual(resolve(request, caps).routing.allowedProviderInstanceIds, ['claude-team', 'gemini-main']);
  const zero = {...request.routing, providerSignals: [{...signal, remainingQuotaPercent: 0}]};
  const quotaResult = resolve({...request, routing: zero});
  assert.ok(quotaResult.routing.allowedProviderInstanceIds.includes('codex-main'));
  assert.ok(quotaResult.candidates.every(candidate => candidate.target.providerInstanceId !== 'codex-main'));
  for (const patch of [{loadPercent: -1}, {remainingQuotaPercent: 101}, {loadPercent: '80'}, {evidence: ' '}]) {
    assert.throws(() => resolve({...request, routing: {...request.routing, providerSignals: [{...signal, ...patch}]}}), /signals/);
  }
  const review = v2('deep_important_code_review', 'Reviewer',
    {workSize: 'XL', implementationProviderInstanceIds: ['codex-main']}, {avoidModels: ['gpt-6-luna']});
  assert.equal(resolve(review).routing.reviewCoverage, 'independent_family');
  assert.ok(resolve(review).candidates.every(c => c.target.providerInstanceId !== 'codex-main'));
  const backup = {...caps.providers[0], canRunChildTask: true, providerInstanceId: 'codex-backup'};
  caps.providers = [backup];
  const excluded = resolve(review, caps);
  assert.equal(excluded.routing.reviewCoverage, 'no_eligible_target');
  assert.deepEqual(excluded.candidates, []);
  assert.ok(excluded.exclusions.some(item =>
    item.providerInstanceId === 'codex-backup' && item.reason === 'implementing_provider_family'));
  assert.throws(() => resolve(v2('deep_important_code_review', 'Reviewer', {workSize: 'XL'}, {avoidModels: []})),
    /implementationProviderInstanceIds/);
});

test('Reviewer and classified code review require a different company at small and medium sizes', () => {
  const caps = capabilities();
  const claude = caps.providers.find(item => item.driverKind === 'claudeAgent');
  caps.providers.push({...claude, providerInstanceId: 'claude-backup'});
  const requests = [
    v2('general_code_review', 'Reviewer', {workSize: 'S'}, {avoidModels: ['claude-opus-5-5']}),
    v2('deep_important_code_review', 'Reviewer', {workSize: 'M'}, {avoidModels: ['claude-opus-5-5']}),
    v2('general_code_review', 'QA', {workSize: 'M', implementationProviderInstanceIds: ['claude-team']}, {avoidModels: []}),
    v2('unregistered_review', 'Implementer', {workSize: 'XS', implementationProviderInstanceIds: ['claude-team']},
      {similarTaskType: 'general_code_review', avoidModels: []}),
    v2('general_function', 'Reviewer', {workSize: 'L', implementationProviderInstanceIds: ['claude-team']}, {avoidModels: []}),
  ];
  for (const request of requests) {
    const result = resolve(request, caps);
    assert.equal(result.routing.reviewCoverage, 'independent_family');
    assert.ok(result.routing.allowedProviderInstanceIds.includes('claude-backup'));
    assert.ok(result.candidates.length > 0);
    assert.ok(result.candidates.every(candidate => candidate.driverKind !== 'claudeAgent'));
  }
});

test('review resolves runtime model evidence and blocks only when supplied evidence identifies no company', () => {
  const caps = capabilities();
  const claude = caps.providers.find(item => item.driverKind === 'claudeAgent');
  const model = 'runtime-only-implementation';
  claude.models.push(claudeModel(model, 'high'));
  const review = v2('general_code_review', 'Reviewer', {workSize: 'M'}, {avoidModels: [model]});

  const known = resolve(review, caps);
  assert.equal(known.routing.reviewCoverage, 'independent_family');
  assert.ok(known.candidates.every(candidate => candidate.driverKind !== 'claudeAgent'));

  const unknownInstance = {...review.routing, implementationProviderInstanceIds: ['gone']};
  const partial = resolve({...review, routing: unknownInstance}, caps);
  assert.deepEqual(targets(partial), targets(known));

  for (const unavailable of [review, {...review, routing: unknownInstance, avoidModels: []}]) {
    const unresolved = resolve(unavailable);
    assert.equal(unresolved.routing.reviewCoverage, 'implementation_family_unknown');
    assert.deepEqual(unresolved.candidates, []);
    assert.ok(unresolved.exclusions.every(item => item.reason === 'implementation_family_unknown'));
  }
  const human = resolve({...review, avoidModels: []});
  assert.equal(human.routing.reviewCoverage, 'implementation_family_unknown');
  assert.ok(human.candidates.length > 0);
});

test('QA verification retains same-family fallback and XL coverage on non-review tasks', () => {
  const caps = capabilities();
  const [codex] = caps.providers;
  caps.providers = [codex, {...codex, providerInstanceId: 'codex-backup'}];
  const review = v2('general_function', 'QA',
    {workSize: 'XL', implementationProviderInstanceIds: ['codex-main']}, {avoidModels: ['gpt-6-luna']});
  const result = resolve(review, caps);
  assert.equal(result.routing.reviewCoverage, 'same_family_only');
  assert.deepEqual(targets(result), [target('codex-backup', 'gpt-6.2-sol', {reasoningEffort: 'medium'})]);
  const medium = {...review, routing: {...review.routing, workSize: 'M'}};
  assert.equal(resolve(medium, caps).routing.reviewCoverage, null);
  assert.equal(resolve(medium, caps).candidates.length, 2);
});

test('QA XL prefers an independent provider even when the weighted order favors the implementing provider', () => {
  const caps = capabilities();
  const request = v2('general_function', 'Implementer');
  const [first, second, third] = resolve(request, caps).candidates;
  const implementingProvider = caps.providers.find(item => item.providerInstanceId === first.target.providerInstanceId);
  const backupId = implementingProvider.providerInstanceId + '-backup';
  caps.providers.push({...implementingProvider, providerInstanceId: backupId});
  const qa = v2('general_function', 'QA',
    {workSize: 'XL', implementationProviderInstanceIds: [implementingProvider.providerInstanceId]}, {avoidModels: []});
  const result = resolve(qa, caps);
  assert.equal(result.routing.reviewCoverage, 'independent_family');
  assert.deepEqual(targets(result), [second.target, third.target, {...first.target, providerInstanceId: backupId}]);
});

test('attempts enforce exact targets, scoped failures, terminal outcomes and the three-call limit', () => {
  const request = v2('general_function', 'Implementer');
  const [first, second, third] = resolve(request).candidates;
  const quota = deniedBeforeStart(first, 'quota');
  const withAttempts = (...attempts) => ({...request, routing: {...request.routing, attempts}});
  const afterQuota = resolve(withAttempts(quota));
  assert.equal(afterQuota.selectedTier, 'T3');
  assert.ok(afterQuota.routing.allowedProviderInstanceIds.includes(first.target.providerInstanceId));
  assert.equal(afterQuota.routing.assignmentId, request.routing.assignmentId);
  assert.deepEqual(targets(afterQuota), [second.target, third.target]);
  const failure = deniedBeforeStart(afterQuota.candidates[0], 'unavailable');
  const last = resolve(withAttempts(quota, failure));
  assert.equal(last.candidates.length, 1);
  assert.deepEqual(last.routing.attempts, [quota, failure]);
  assert.throws(() => resolve(withAttempts(quota, failure, deniedBeforeStart(last.candidates[0], 'unavailable'))), /limit/);
  assert.throws(() => resolve(withAttempts(quota, quota)), /repeats/);
  assert.throws(() => resolve(withAttempts({...quota, reason: 'permission_denied'})), /Stop routing/);
  for (const executionState of ['partial', 'unknown']) {
    assert.throws(() => resolve(withAttempts({...quota, executionState})), /Stop routing/);
  }
  const inexactTarget = {...quota.target, options: {...quota.target.options, unsupportedOption: true}};
  assert.throws(() => resolve(withAttempts({...quota, target: inexactTarget})), /assessed exact/);
  const caps = capabilities();
  const winningProvider = caps.providers.find(item => item.providerInstanceId === first.target.providerInstanceId);
  const backupId = winningProvider.providerInstanceId + '-backup';
  caps.providers.push({...winningProvider, providerInstanceId: backupId});
  assert.deepEqual(targets(resolve(withAttempts(quota), caps)), [
    {...first.target, providerInstanceId: backupId}, second.target, third.target,
  ]);
});

test('a version 2 promotion requires a matching evidenced insufficient result and only raises one tier', () => {
  const request = v2('general_bug_fix', 'Debugger');
  const previous = resolve(request).candidates[0];
  const attempt = {...deniedBeforeStart(previous, 'insufficient_result'), executionState: 'completed'};
  const promotion = {previousTaskType: request.taskType, previousTier: 'T3', tier: 'T4', reason: 'result_error',
    evidence: 'Prior fix left an observed failing case.', reusedResult: false};
  const promoted = {...request, promotion, routing: {...request.routing, attempts: [attempt]}};
  assert.equal(resolve(promoted).selectedTier, 'T4');
  assert.throws(() => resolve({...promoted, routing: request.routing}), /prior attempt/);
  assert.throws(() => resolve({...promoted, routing: {...request.routing, attempts: [deniedBeforeStart(previous, 'quota')]}}),
    /tier change/);
  const second = resolve(promoted).candidates[0];
  const retry = resolve({...promoted, routing: {...request.routing, attempts: [attempt, deniedBeforeStart(second, 'unavailable')]}});
  assert.equal(retry.selectedTier, 'T4');
});

const assert = require('node:assert/strict');
const {spawnSync} = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const {resolveT3Selection} = require('./t3-model-selection.cjs');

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
    ['general_function', 'T3', 'gpt-6.2-sol', 'medium', 'claude-sonnet-5-5', 'medium', 'gemini-4-hydrogen', 'high'],
    ['related_multi_file_change', 'T4', 'gpt-6.2-sol', 'high', 'claude-opus-5-5', 'high', 'gemini-4-carbon', 'high'],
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
  caps.providers[2].models = [{id: 'other-model', label: 'gemini-4-carbon'}];
  const result = resolve({taskType: 'related_multi_file_change'}, caps);
  assert.equal(result.selectedTier, 'T4');
  assert.deepEqual(targets(result), []);
});

test('a Gemini reasoning profile requires the exact advertised option and choice', () => {
  const caps = capabilities();
  const request = {taskType: 'related_multi_file_change', providerInstanceId: 'gemini-main'};
  for (const options of [undefined, [{id: 'thoughtLevel', values: ['high']}],
    [{id: 'thought_level', values: ['HIGH']}], [{id: 'thought_level', values: 'high', default: 'high'}]]) {
    caps.providers[2].models = [{id: 'gemini-4-carbon', options}];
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
  const gemini = resolve({taskType, userOverride: {model: 'gemini-4-carbon', reasoning_effort: 'high', evidence}});
  assert.deepEqual(targets(gemini), [target('gemini-main', 'gemini-4-carbon', {thought_level: 'high'})]);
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
  check({taskType, userOverride: {model: 'claude-fable-5-2', evidence}}, 'not_in_policy');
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
    target('gemini-main', 'gemini-4-carbon', {thought_level: 'high'}),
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
  const cli = (args, input) => spawnSync(process.execPath, [script, ...args], {input, encoding: 'utf8'});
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
});

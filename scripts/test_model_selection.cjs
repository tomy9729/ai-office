const assert = require('node:assert/strict');
const {spawnSync} = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const policy = require('../references/model-policy.json');
const {loadInventory, resolveSelection, validateSelection, validateAntigravitySelection} = require('./model-selection.cjs');
const {claude, antigravity} = require('./portable-office-models.json');

const inventory = loadInventory();
const resolve = request => resolveSelection(request, inventory);
const pair = (model, reasoning_effort) => ({model, reasoning_effort});

test('specification examples and all fixed task IDs keep their assigned tier', () => {
  const examples = {
    T1: ['git_commit', 'git_push', 'specified_code_delete', 'literal_bulk_replace', 'run_tests'],
    T2: ['find_file_or_code', 'find_symbol_usage', 'simple_css_change', 'fix_import', 'simple_execution_plan'],
    T3: ['patterned_api_integration', 'simple_ui_component', 'general_unit_test', 'requirements_gap_review'],
    T4: ['related_multi_file_change', 'long_code_or_document_analysis', 'meaningful_code_comment',
      'complex_git_conflict_resolution', 'complex_state_management'],
    T5: ['system_architecture_design', 'core_architecture_change', 'core_algorithm_design',
      'ai_office_operations_design', 'ai_office_model_policy_redesign', 'complex_requirement_conflict_resolution'],
  };
  for (const [tier, ids] of Object.entries(examples)) {
    for (const taskType of ids) assert.equal(resolve({taskType}).selectedTier, tier, taskType);
  }
  assert.deepEqual(Object.values(policy.taskTypes).map(tasks => Object.keys(tasks).length), [22, 23, 23, 27, 17]);
  const seen = new Set();
  for (const [tier, tasks] of Object.entries(policy.taskTypes)) {
    for (const taskType of Object.keys(tasks)) {
      assert.equal(seen.has(taskType), false, taskType);
      seen.add(taskType);
      const selection = resolve({taskType});
      assert.equal(selection.baseTier, tier, taskType);
      assert.equal(selection.selectedTier, tier, taskType);
      assert.equal(selection.decision, 'fixed_mapping', taskType);
      assert.equal(selection.unregisteredTask, null, taskType);
      assert.ok(selection.candidates.length > 0, taskType);
    }
  }
});

test('mixed tasks can be resolved independently or explicitly kept together', () => {
  const tasks = ['git_commit', 'find_file_or_code', 'general_function',
    'meaningful_code_comment', 'system_architecture_design'];
  assert.deepEqual(tasks.map(taskType => resolve({taskType}).selectedTier), ['T1', 'T2', 'T3', 'T4', 'T5']);
  assert.throws(() => resolve({taskTypes: tasks}), /must be split/);
  assert.throws(() => resolve({taskTypes: tasks, compositeReason: 'convenience'}), /must be split/);
  const together = resolve({taskTypes: tasks, compositeReason: 'context_continuity'});
  assert.equal(together.selectedTier, 'T5');
  assert.equal(together.decision, 'composite');
  assert.equal(together.taskType, 'system_architecture_design');
  assert.deepEqual(together.taskTypes, tasks);
  assert.equal(together.compositeReason, 'context_continuity');
  assert.equal(resolve({taskTypes: ['git_commit', 'git_push']}).selectedTier, 'T1');
  assert.equal(resolve({taskTypes: ['ai_office_operations_design', 'core_algorithm_design']}).selectedTier, 'T5');
});

test('file count, role, and selected model do not change a fixed task tier', () => {
  assert.equal(resolve({taskType: 'literal_bulk_replace', fileCount: 30}).selectedTier, 'T1');
  assert.equal(resolve({taskType: 'complex_business_logic', fileCount: 1}).selectedTier, 'T4');
  assert.equal(resolve({taskType: 'find_file_or_code', role: 'Explorer'}).selectedTier, 'T2');
  assert.equal(resolve({taskType: 'long_code_or_document_analysis', role: 'Explorer'}).selectedTier, 'T4');
  assert.equal(resolve({taskType: 'run_tests', role: 'QA'}).selectedTier, 'T1');
  assert.equal(resolve({taskType: 'detailed_feature_test_design', role: 'QA'}).selectedTier, 'T4');
});

test('unknown tasks stay visible and may use a similar registered mapping or T3', () => {
  const taskType = 'new_work_type';
  const fallback = resolve({taskType});
  assert.equal(fallback.selectedTier, 'T3');
  assert.equal(fallback.decision, 'unregistered_default');
  assert.equal(fallback.unregisteredTask, taskType);

  const similar = resolve({taskType, similarTaskType: 'find_symbol_usage'});
  assert.equal(similar.selectedTier, 'T2');
  assert.equal(similar.decision, 'similar_mapping');
  assert.equal(similar.unregisteredTask, taskType);
  assert.equal(similar.similarTaskType, 'find_symbol_usage');
  assert.throws(() => resolve({taskType: 'git_commit', similarTaskType: 'general_function'}), /single unregistered/);
  assert.throws(() => resolve({taskType, similarTaskType: 'made_up'}), /registered type/);

  const composite = resolve({taskTypes: [taskType, 'another_new_type', 'git_push'], compositeReason: 'split_overhead'});
  assert.equal(composite.selectedTier, 'T3');
  assert.deepEqual(composite.unregisteredTasks, [taskType, 'another_new_type']);
});

test('an explicit user override takes precedence over high-risk and fixed mapping', () => {
  const taskType = 'general_code_review';
  const risk = {taskType: 'deep_security_analysis', evidence: 'Critical authentication boundary in scope'};
  const highRisk = resolve({taskType, risk});
  assert.equal(highRisk.decision, 'high_risk');
  assert.equal(highRisk.baseTier, 'T3');
  assert.equal(highRisk.selectedTier, 'T5');
  assert.throws(() => resolve({taskType, risk: {...risk, evidence: ' '}}), /evidence/);
  assert.throws(() => resolve({taskType, risk: {...risk, taskType: 'core_algorithm_design'}}), /listed task type/);

  const tierOverride = {tier: 'T2', evidence: 'User requested a T2 first pass'};
  const override = validateSelection({taskType, risk, userOverride: tierOverride}, pair('gpt-6-luna', 'medium'));
  assert.equal(override.decision, 'user_override');
  assert.equal(override.baseTier, 'T3');
  assert.equal(override.selectedTier, 'T2');

  const modelOverride = {model: 'gpt-6-luna', evidence: 'User explicitly named Luna'};
  const preview = resolve({taskType, risk, userOverride: modelOverride});
  assert.equal(preview.selectedTier, null);
  assert.deepEqual(preview.candidates, []);
  assert.ok(preview.exclusions.some(item => item.reason === 'tier_too_low'));
  assert.throws(() => validateSelection({taskType, risk, userOverride: modelOverride}, pair('gpt-6-luna', 'low')),
    /No supported assessed profile/);
  const exact = {...modelOverride, reasoning_effort: 'low'};
  assert.equal(validateSelection({taskType, risk, userOverride: exact}, pair('gpt-6-luna', 'low')).selectedTier, 'T1');
  assert.throws(() => resolve({taskType, userOverride: {tier: 'T2'}}), /user request evidence/);
  assert.throws(() => validateSelection(
    {taskType, userOverride: {...modelOverride, tier: 'T4'}}, pair('gpt-6-luna', 'medium')
  ), /No supported assessed profile/);
  assert.throws(() => validateSelection(
    {taskType, userOverride: {...modelOverride, model: 'gpt-6.2-sol', reasoning_effort: 'ultra'}},
    pair('gpt-6.2-sol', 'ultra')
  ), /No supported assessed profile/);
});

test('a model-only override keeps every executable profile at the lowest qualifying tier', () => {
  const request = (taskType, model) => ({taskType, userOverride: {model, evidence: 'User named the model'}});
  const sol = resolve(request('general_function', 'gpt-6.2-sol'));
  assert.equal(sol.selectedTier, 'T3');
  assert.deepEqual(sol.candidates.map(item => item.reasoning_effort).sort(), ['low', 'medium']);
  assert.deepEqual(resolve(request('system_architecture_design', 'gpt-6.2-sol')).candidates, []);

  const opus = resolveSelection(request('git_status', 'opus'), claude);
  assert.equal(opus.selectedTier, 'T4');
  assert.deepEqual(opus.candidates.map(item => item.reasoning_effort), ['high']);
  for (const [taskType, tier] of [['fix_import', 'T3'], ['system_architecture_design', 'T5']]) {
    const selection = request(taskType, 'pro');
    assert.deepEqual(resolveSelection(selection, antigravity).candidates.map(item => item.tier), [tier]);
    assert.equal(validateAntigravitySelection(selection, 'pro').selectedTier, tier);
  }
  assert.throws(() => validateAntigravitySelection(request('general_function', 'flash'), 'flash'), /ineligible/);
});

test('native exclusions explain missing policy, insufficient tier and missing runtime effort', () => {
  const runtime = structuredClone(claude);
  runtime.runtime.supported.opus = ['max'];
  for (const [taskType, model, effort, reason] of [
    ['deep_important_code_review', 'unknown', undefined, 'not_in_policy'],
    ['git_status', 'opus', 'low', 'not_in_policy'],
    ['system_architecture_design', 'sonnet', undefined, 'tier_too_low'],
    ['git_status', 'opus', 'high', 'runtime_unsupported'],
  ]) {
    const userOverride = {model, reasoning_effort: effort, evidence: 'User requested this profile'};
    const result = resolveSelection({taskType, userOverride}, runtime);
    assert.deepEqual(result.candidates, []);
    assert.ok(result.exclusions.some(item => item.reason === reason), reason);
    const expected = resolveSelection({taskType}, runtime).candidates.map(({tier, model, reasoning_effort}) =>
      ({tier, model, reasoning_effort}));
    if (model === 'opus') expected.push({tier: 'T5', ...pair('opus', 'max')});
    assert.deepEqual(result.alternatives, expected);
  }
});

test('one model can cover adjacent tiers, and missing candidates never silently change tier', () => {
  const onlyLuna = structuredClone(inventory);
  onlyLuna.runtime.supported = {'gpt-6-luna': ['low', 'medium']};
  assert.deepEqual(resolveSelection({taskType: 'git_commit'}, onlyLuna).candidates.map(item => item.reasoning_effort), ['low']);
  assert.deepEqual(resolveSelection({taskType: 'find_file_or_code'}, onlyLuna).candidates.map(item => item.reasoning_effort), ['medium']);
  const missing = resolveSelection({taskType: 'related_multi_file_change'}, onlyLuna);
  assert.equal(missing.selectedTier, 'T4');
  assert.deepEqual(missing.candidates, []);
  assert.throws(() => validateSelection({taskType: 'related_multi_file_change'}, pair('gpt-6-luna', 'medium'), onlyLuna),
    /No supported assessed profile/);
});

test('inventory refresh admits new assessed supported models and removes stale profiles', () => {
  const refreshed = structuredClone(inventory);
  const taskType = 'related_multi_file_change';
  const model = 'test-new-model';
  refreshed.runtime.supported[model] = ['medium'];
  assert.equal(resolveSelection({taskType}, refreshed).candidates.some(item => item.model === model), false);

  refreshed.assessment.profiles.push({...pair(model, 'medium'), tier: 'T4', rationale: 'Reviewed fixture profile'});
  assert.equal(validateSelection({taskType}, pair(model, 'medium'), refreshed).model, model);
  assert.equal(resolveSelection({taskType}, refreshed).baseTier, 'T4');

  delete refreshed.runtime.supported['gpt-6.2-sol'];
  assert.throws(() => validateSelection({taskType}, pair('gpt-6.2-sol', 'high'), refreshed), /ineligible/);
  refreshed.runtime.supported[model] = ['low'];
  assert.throws(() => validateSelection({taskType}, pair(model, 'medium'), refreshed), /ineligible/);
});

test('a retry promotion needs objective evidence and a permitted reason', () => {
  const taskType = 'general_bug_fix';
  const retry = {
    previousTaskType: taskType,
    previousTier: 'T3',
    tier: 'T4',
    reason: 'result_error',
    evidence: 'Produced an incorrect value for the zero-item case',
    reusedResult: false,
  };
  const approved = validateSelection({taskType, promotion: retry}, pair('gpt-6.2-sol', 'high'));
  assert.equal(approved.decision, 'promotion');
  assert.equal(approved.baseTier, 'T3');
  assert.equal(approved.selectedTier, 'T4');
  assert.deepEqual(approved.promotion, retry);
  for (const reason of Object.keys(policy.promotionReasons)) {
    assert.equal(resolve({taskType, promotion: {...retry, reason}}).selectedTier, 'T4');
  }
  for (const reason of Object.keys(policy.promotionExcludedReasons)) {
    assert.throws(() => resolve({taskType, promotion: {...retry, reason}}), /permitted reason/, reason);
  }
  assert.throws(() => resolve({taskType, promotion: {...retry, evidence: ' '}}), /evidence/);
  assert.throws(() => resolve({taskType, promotion: {...retry, reusedResult: 'false'}}), /reuse decision/);
  assert.throws(() => resolve({taskType, promotion: {...retry, tier: 'T2'}}), /must raise/);
  assert.throws(() => resolve({taskType, promotion: {...retry, tier: 'T5'}}), /requires reclassification/);

  const next = resolve({taskType: 'system_architecture_design', promotion: {
    ...retry, previousTier: 'T3', tier: 'T5', reason: 'structural_design',
    evidence: 'A cross-boundary dependency requires reworking the core architecture',
  }});
  assert.equal(next.decision, 'reclassification');
  assert.equal(next.selectedTier, 'T5');
});

test('a model-only override uses the promotion as a minimum even when its exact tier is unavailable', () => {
  const runtime = structuredClone(claude);
  runtime.runtime.supported.opus = ['max'];
  const taskType = 'general_bug_fix';
  const promotion = {previousTaskType: taskType, previousTier: 'T3', tier: 'T4', reason: 'result_error',
    evidence: 'Previous result mishandled empty input', reusedResult: false};
  const request = {taskType, promotion, userOverride: {model: 'opus', evidence: 'User named Opus'}};
  const result = resolveSelection(request, runtime);
  assert.equal(result.selectedTier, 'T5');
  assert.deepEqual(result.candidates.map(item => item.reasoning_effort), ['max']);
  const lower = {...request, userOverride: {model: 'sonnet', evidence: 'User named Sonnet'}};
  assert.deepEqual(resolveSelection(lower, runtime).candidates, []);
  assert.throws(() => validateSelection(lower, pair('sonnet', 'high'), runtime), /No supported assessed profile/);
});

test('a normal delegation requires the exact assessed model and runtime effort pair', () => {
  const request = {taskType: 'meaningful_code_comment'};
  assert.equal(validateSelection(request, pair('gpt-6.2-sol', 'high')).selectedTier, 'T4');
  assert.throws(() => validateSelection(request, pair('gpt-6.2-sol', 'medium')), /ineligible/);
  assert.throws(() => validateSelection(request, pair('gpt-6.1-terra', 'xhigh')), /ineligible/);
  assert.throws(() => validateSelection({taskType: 'git_commit'}, pair('gpt-6.2-sol', 'high')), /ineligible/);
  assert.throws(() => validateSelection(request, {model: 'gpt-6.2-sol'}), /explicit model and reasoning_effort/);
});

test('CLI displays eligible profiles and rejects ineligible execution across process boundaries', t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-office-selection-test-'));
  const fixture = path.join(directory, 'selection.json');
  t.after(() => {
    fs.unlinkSync(fixture);
    fs.rmdirSync(directory);
  });
  const script = path.join(__dirname, 'model-selection.cjs');
  const cli = command => spawnSync(process.execPath, [script, command, fixture], {encoding: 'utf8'});
  const taskType = 'git_commit';
  fs.writeFileSync(fixture, JSON.stringify({taskType, ...pair('gpt-6-luna', 'low')}));
  const candidates = cli('candidates');
  assert.equal(candidates.status, 0, candidates.stderr);
  assert.equal(JSON.parse(candidates.stdout).selectedTier, 'T1');
  const accepted = cli('validate');
  assert.equal(accepted.status, 0, accepted.stderr);
  assert.equal(JSON.parse(accepted.stdout).model, 'gpt-6-luna');
  fs.writeFileSync(fixture, JSON.stringify({taskType, ...pair('gpt-6.2-sol', 'high')}));
  const rejected = cli('validate');
  assert.equal(rejected.status, 1);
  assert.match(rejected.stderr, /ineligible/);
});

const assert = require('node:assert/strict');
const {spawnSync} = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const policy = require('../config/model-policy.json');
const {loadInventory, resolveSelection, validateSelection, validateAntigravitySelection} = require('./model-selection.cjs');
const {claude, antigravity} = require('../config/portable-office-models.json');
const office = require('./workflow/office.cjs');
const workflowPolicy = require('../config/workflow-policy.json');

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
  assert.equal(opus.selectedTier, 'T3');
  assert.deepEqual(opus.candidates.map(item => item.reasoning_effort), ['low']);
  for (const [taskType, tier] of [['fix_import', 'T3'], ['system_architecture_design', 'T5']]) {
    const selection = request(taskType, 'pro');
    assert.deepEqual(resolveSelection(selection, antigravity).candidates.map(item => item.tier), [tier]);
    assert.equal(validateAntigravitySelection(selection, 'pro').selectedTier, tier);
  }
  assert.throws(() => validateAntigravitySelection(request('general_function', 'flash'), 'flash'), /ineligible/);
});

test('native exclusions explain missing policy, insufficient tier and missing runtime effort', () => {
  const runtime = structuredClone(claude);
  runtime.runtime.supported.opus = ['high'];
  for (const [taskType, model, effort, reason] of [
    ['deep_important_code_review', 'unknown', undefined, 'not_in_policy'],
    ['git_status', 'opus', 'max', 'not_in_policy'],
    ['system_architecture_design', 'sonnet', undefined, 'tier_too_low'],
    ['git_status', 'opus', 'medium', 'runtime_unsupported'],
  ]) {
    const userOverride = {model, reasoning_effort: effort, evidence: 'User requested this profile'};
    const result = resolveSelection({taskType, userOverride}, runtime);
    assert.deepEqual(result.candidates, []);
    assert.ok(result.exclusions.some(item => item.reason === reason), reason);
    const expected = resolveSelection({taskType}, runtime).candidates.map(({tier, model, reasoning_effort}) =>
      ({tier, model, reasoning_effort}));
    if (model === 'opus') expected.push({tier: 'T5', ...pair('opus', 'high')});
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
  runtime.runtime.supported.opus = ['high'];
  const taskType = 'general_bug_fix';
  const promotion = {previousTaskType: taskType, previousTier: 'T3', tier: 'T4', reason: 'result_error',
    evidence: 'Previous result mishandled empty input', reusedResult: false};
  const request = {taskType, promotion, userOverride: {model: 'opus', evidence: 'User named Opus'}};
  const result = resolveSelection(request, runtime);
  assert.equal(result.selectedTier, 'T5');
  assert.deepEqual(result.candidates.map(item => item.reasoning_effort), ['high']);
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

const request = (workTier, fields = {}) => ({
  workTier, methodKnown: true, acceptanceKnown: true,
  workVersion: 'diff-2', planVersion: 'plan-2', ...fields,
});
const row = (actor, version = 'diff-2', fields = {}) => ({actor, version, status: 'pass', proof: 'observed', ...fields});
const ids = result => result.gates.map(gate => gate.id);
const pr = row('main', 'diff-2', {prId: '123', sourceBranch: 'topic', targetBranch: 'main'});
const baseEvidence = {
  investigation: [row('explorer', 'plan-2')],
  plan: [row('planner', 'plan-2')],
  approval: [row('User', 'plan-2')],
  implementation: [row('implementer')],
  review: [row('reviewer')],
  test_plan: [row('test-planner')],
  test: [row('executor')],
  qa: [row('qa')],
  integration: [row('main')],
  pr: [pr],
};

function evidenceEvents(input, evidence) {
  const events = {};
  const gates = [...ids(office.plan(input)), ...workflowPolicy.recording];
  for (const id of gates) {
    if (!evidence[id]) continue;
    const after = (workflowPolicy.steps[id].prerequisites ?? []).flatMap(prior =>
      (events[prior] ?? []).filter(event => event.status === 'pass').map(event => event.eventId));
    events[id] = evidence[id].map((event, index) => ({eventId: id + '-' + index, after, ...event}));
  }
  return events;
}

function finish(input, evidence, recording) {
  return office.complete({request: input, evidence: evidenceEvents(input, evidence), recording});
}


test('every development size has the same workflow and formal plan', () => {
  const expected = ['investigation','plan','approval','implementation','review','test_plan','test','qa','integration','pr'];
  for (const workSize of ['XS','S','M','L','XL', undefined]) {
    const result = office.plan({workSize, methodKnown: true, acceptanceKnown: true});
    assert.deepEqual(ids(result), expected);
    assert.equal(result.plannerGate, 'READY_REQUIRED');
  }
});

test('plan-only investigates and plans without execution, writes or a new ticket', () => {
  const result = office.plan(request('T5', {mode: 'plan', coreChange: true}));
  assert.deepEqual(ids(result), ['investigation', 'plan', 'approval']);
  assert.equal(result.ticketRequired, false);
  assert.equal(result.executionAllowed, false);
  assert.throws(() => office.stage({id: 'implementation', request: result.request}), /not active/);
});

test('Planner can resolve pending decisions while approval and implementation wait', () => {
  const blocked = request('T1', {unresolvedDecisions: ['retention']});
  assert.equal(office.plan(blocked).plannerGate, 'NEED_INFO');
  assert.equal(finish(blocked, baseEvidence).work_status, 'BLOCKED');
  const evidence = evidenceEvents(blocked, baseEvidence);
  const result = office.stage({id: 'plan', request: blocked, evidence, assignments: [{
    role: 'Planner', tier: 'T3', model: 'candidate',
    receipt: {stage: 'plan', role: 'Planner', model: 'candidate', agentId: 'planner'},
  }]});
  assert.equal(result.status, 'READY');
  const approval = office.stage({id: 'approval', request: blocked, evidence});
  assert.equal(approval.status, 'BLOCKED');
  assert.ok(approval.pending.includes('planner_gate'));
});

test('implementation requires explicit user approval after the current plan', () => {
  const input = request('T3');
  const evidence = evidenceEvents(input, baseEvidence);
  const assignment = {role: 'Implementer', tier: 'T3', model: 'candidate',
    receipt: {stage: 'implementation', role: 'Implementer', model: 'candidate', agentId: 'implementer'}};
  const enter = (actual, planRequest = input) => office.stage({
    id: 'implementation', request: planRequest, evidence: actual, assignments: [assignment],
  });
  assert.equal(office.plan(input).executionAllowed, false);
  assert.equal(enter(evidence).status, 'READY');
  const [approved] = evidence.approval;
  for (const approval of [[], [{...approved, actor: 'Main'}], [{...approved, after: []}]]) {
    const actual = {...evidence, approval};
    assert.deepEqual(enter(actual).pending, ['approval']);
    assert.ok(office.complete({request: input, evidence: actual}).unfinished.some(gate => gate.step === 'approval'));
  }
  const revised = request('T3', {planVersion: 'plan-3'});
  const revisedEvidence = {...evidence,
    plan: [{...evidence.plan[0], version: 'plan-3'}],
    investigation: [{...evidence.investigation[0], version: 'plan-3'}],
  };
  assert.deepEqual(enter(revisedEvidence, revised).pending, ['approval']);
  revisedEvidence.approval = [{...approved, version: 'plan-3'}];
  assert.equal(enter(revisedEvidence, revised).status, 'READY');
});

test('project mandatory checks precede QA and need current evidence', () => {
  const input = request('T1', {requiredChecks: ['lint']});
  const order = ids(office.plan(input));
  assert.ok(order.indexOf('project_checks') > order.indexOf('test'));
  assert.ok(order.indexOf('project_checks') < order.indexOf('qa'));
  const evidence = {...baseEvidence, project_checks: [row('executor', 'diff-2', {check: 'lint'})]};
  assert.equal(finish(input, evidence).status, 'COMPLETED');
  evidence.project_checks[0].version = 'diff-1';
  assert.ok(finish(input, evidence).unfinished.some(gate => gate.step === 'qa'));
});

test('completion rejects stale evidence and the same actor at two stages', () => {
  const input = request('T1');
  for (const [id, invalid] of [
    ['plan', row('explorer', 'plan-2')],
    ['review', row('implementer')],
    ['test_plan', row('test-planner', 'diff-1')],
    ['test', row('test-planner')],
    ['qa', row('executor')],
  ]) {
    const result = finish(input, {...baseEvidence, [id]: [invalid]});
    assert.ok(result.unfinished.some(gate => gate.step === id));
  }
  assert.equal(finish(input, baseEvidence).status, 'COMPLETED');
});

test('stage requires accepted predecessors and a matching distinct role receipt', () => {
  const input = request('T5');
  const evidence = evidenceEvents(input, baseEvidence);
  const assignment = {role: 'Reviewer', tier: 'T3', model: 'candidate',
    receipt: {stage: 'review', role: 'Reviewer', model: 'candidate', agentId: 'reviewer'}};
  const enter = (assignments, actual = evidence) => office.stage({id: 'review', request: input, evidence: actual, assignments});
  assert.equal(enter([assignment]).status, 'READY');
  assert.deepEqual(enter([assignment], {}).pending, ['implementation']);
  assert.deepEqual(enter([{...assignment, receipt: {...assignment.receipt, agentId: 'explorer'}}]).pending, ['Reviewer']);
  assert.deepEqual(enter([{...assignment, receipt: {...assignment.receipt, model: 'wrong'}}]).pending, ['Reviewer']);
  assert.throws(() => enter([{...assignment, role: 'Implementer'}]), /stage role/);
  const stale = {...evidence, qa: [{...evidence.qa[0], actor: 'reviewer', version: 'diff-1'}]};
  assert.equal(enter([assignment], stale).status, 'READY');
});

test('non-pilot stages retain multiple distinct assignments and all results flow to later stages', () => {
  const input = request('T5');
  const evidence = evidenceEvents(input, {...baseEvidence, review: [row('reviewer-1'), row('reviewer-2')]});
  const assignment = agentId => ({role: 'Reviewer', tier: 'T3', model: 'candidate',
    receipt: {stage: 'review', role: 'Reviewer', model: 'candidate', agentId}});
  const first = assignment('reviewer-1');
  const second = assignment('reviewer-2');
  const enter = assignments => office.stage({id: 'review', request: input, evidence, assignments});
  assert.equal(enter([first, second]).status, 'READY');
  assert.ok(enter([first, first]).pending.includes('Reviewer'));
  assert.equal(office.complete({request: input, evidence}).status, 'COMPLETED');

  const missingReview = {...evidence, test_plan: [{...evidence.test_plan[0], after: [evidence.review[0].eventId]}]};
  const incomplete = office.complete({request: input, evidence: missingReview});
  assert.equal(incomplete.unfinished.some(step => step.step === 'review'), false);
  assert.ok(incomplete.unfinished.some(step => step.step === 'test_plan'));
  const reused = {role: 'TestPlanner', tier: 'T3', model: 'candidate',
    receipt: {stage: 'test_plan', role: 'TestPlanner', model: 'candidate', agentId: 'reviewer-2'}};
  assert.ok(office.stage({id: 'test_plan', request: input, evidence, assignments: [reused]}).pending.includes('TestPlanner'));
  assert.equal(office.stage({id: 'approval', request: input, evidence, assignments: 'ignored'}).status, 'READY');
  assert.equal(office.stage({id: 'integration', request: input, evidence, assignments: [{}, {}]}).status, 'READY');
});

test('legacy host-unknown Explorer and TestExecutor stages keep multiple distinct assignments', () => {
  const input = request('T5');
  for (const [id, role, version, next] of [
    ['investigation', 'Explorer', 'plan-2', 'plan'], ['test', 'TestExecutor', 'diff-2', 'qa'],
  ]) {
    const evidence = evidenceEvents(input, {...baseEvidence, [id]: [row('agent-1', version), row('agent-2', version)]});
    const assignment = agentId => ({role, tier: 'T3', model: 'candidate',
      receipt: {stage: id, role, model: 'candidate', agentId}});
    const first = assignment('agent-1');
    const enter = assignments => office.stage({id, request: input, evidence, assignments});
    assert.equal(enter([first, assignment('agent-2')]).status, 'READY');
    assert.ok(enter([first, first]).pending.includes(role));
    assert.equal(office.complete({request: input, evidence}).status, 'COMPLETED');
    const missingAfter = {...evidence, [next]: [{...evidence[next][0],
      after: evidence[next][0].after.filter(eventId => eventId !== evidence[id][1].eventId)}]};
    assert.ok(office.complete({request: input, evidence: missingAfter}).unfinished.some(step => step.step === next));
  }
});

test('completion rejects missing joins and does not accept replayed event IDs', () => {
  const input = request('T5');
  const current = evidenceEvents(input, baseEvidence);
  const replayed = {...current, review: [{...current.review[0], eventId: current.implementation[0].eventId}]};
  assert.ok(office.complete({request: input, evidence: replayed}).unfinished.some(gate => gate.step === 'review'));
  const tooEarly = {...current, review: [{...current.review[0], after: []}]};
  assert.ok(office.complete({request: input, evidence: tooEarly}).unfinished.some(gate => gate.step === 'review'));
});

test('rework caps and repeated blockers prevent execution', () => {
  const input = request('T5', {rework: {stage: 'implementation', implementationRounds: 2, remainingBlocker: true}});
  assert.equal(office.plan(input).stopRework, true);
  assert.equal(office.plan(input).executionAllowed, false);
  assert.equal(office.complete({request: input}).status, 'BLOCKED');
  input.rework.implementationRounds = 1;
  assert.equal(office.plan(input).stopRework, false);
  input.rework.repeatedWithoutEvidence = true;
  assert.equal(office.plan(input).stopRework, true);
});

test('Core commit, push and authorized PR evidence are completion steps', () => {
  const input = request('T1', {coreChange: true});
  assert.deepEqual(ids(office.plan(input)).slice(-3), ['commit', 'push', 'pr']);
  assert.deepEqual(finish(input, baseEvidence).unfinished.map(gate => gate.step),
    ['commit', 'push', 'pr']);
  assert.throws(() => office.plan(request('T1', {prRequired: false})), /prNotApplicableReason/);
  assert.equal(office.plan(request('T1', {prRequired: false, prNotApplicableReason: 'No external review required'}))
    .gates.some(gate => gate.id === 'pr'), false);
});

test('recording failure preserves completed work and follows configured recording scope', t => {
  const input = request('T1');
  assert.equal(finish(input, baseEvidence).recording_status, 'NOT_APPLICABLE');
  const evidence = {...baseEvidence, report: [row('main')], index: [row('main')],
    decision: [row('main')], dashboard: [row('main', undefined, {status:'blocked'})]};
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'office-report-'));
  t.after(() => fs.rmSync(workspace, {recursive: true, force: true}));
  const reportPath = path.join('Reports', '2026', '12', 'AO-1-work.md');
  fs.mkdirSync(path.dirname(path.join(workspace, reportPath)), {recursive: true});
  fs.writeFileSync(path.join(workspace, reportPath), '---\nticket: AO-1\n---\n# Work\n');
  const recording = {workspace, ticket: 'AO-1', reportPath, decisionRequired: true};
  const result = finish(input, evidence, recording);
  assert.equal(result.work_status, 'COMPLETED');
  assert.equal(result.recording_status, 'BLOCKED');
  assert.equal(result.status, 'BLOCKED');
  assert.deepEqual(result.recordingPending.map(gate => gate.step), ['dashboard']);

  evidence.dashboard.push(row('main', undefined, {status: 'skipped'}));
  evidence.dashboard.push(row('main'));
  assert.equal(finish(input, evidence, recording).status, 'BLOCKED');
  evidence.dashboard.push(row('main', undefined, {resolves: ['dashboard-0']}));
  assert.equal(finish(input, evidence, recording).status, 'COMPLETED');
});

test('completion requires a matching report even with a blank workspace override', t => {
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'office-report-'));
  t.after(() => fs.rmSync(workspace, {recursive: true, force: true}));
  const reportPath = path.join('Reports', '2026', '12', 'AO-1-work.md');
  const file = path.join(workspace, reportPath);
  fs.mkdirSync(path.dirname(file), {recursive: true});
  const input = request('T1', {settings: {project: {ai_office_workspace: workspace}}});
  const evidence = {...baseEvidence, report: [row('main')], index: [row('main')], dashboard: [row('main')]};
  const recording = {workspace: ' ', ticket: 'AO-1', reportPath};
  assert.equal(finish(input, evidence, recording).recording_status, 'PARTIAL');
  fs.writeFileSync(file, '---\nticket: AO-2\n---\n');
  assert.equal(finish(input, evidence, recording).status, 'PARTIAL');
  fs.writeFileSync(file, '---\nticket: AO-1\n---\n');
  assert.equal(finish(input, evidence, recording).status, 'COMPLETED');
  assert.equal(finish(input, evidence, {...recording, reportPath: '../outside.md'}).status, 'PARTIAL');
  const events = evidenceEvents(input, baseEvidence);
  assert.equal(office.stage({id: 'approval', request: input, evidence: events}).status, 'READY');
});

test('skills load only the baseline and triggered entries, covering eleven canonical paths', () => {
  assert.deepEqual(office.skills().load.map(item => item.name), ['office-core', 'office-communication']);
  const result = office.skills({needs: ['work','delegation','review','testing','recording','completion','maintenance']});
  assert.equal(result.load.length, 11);
  assert.ok(result.load.every(item => item.path === 'skills/' + item.name + '/SKILL.md'));
});

test('settings honor project scope, workspace alias, timezone and user-request updates', () => {
  const config = office.settings({user: {ai_office_workspace: 'user-root', report_timezone: 'Asia/Seoul'},
    project: {report_repository: 'project-root'}});
  assert.equal(config.workspace, 'project-root');
  assert.equal(config.workspaceKey, 'report_repository');
  assert.equal(config.reportTimezone, 'Asia/Seoul');
  assert.equal(config.updateAllowed, false);
  assert.equal(office.settings({updateRequested: true}).updateAllowed, true);
  const preferred = office.settings({project: {ai_office_workspace: 'primary', report_repository: 'alias'}});
  assert.equal(preferred.workspace, 'primary');
  assert.equal(preferred.reportTimezone, 'UTC');
});

test('native workflow chooses its highest ordered supported pair and remains compatible with the spawn validator', () => {
  const modelRequest = {taskType: 'general_function'};
  const inventory = loadInventory();
  const first = office.select({request: modelRequest, inventory}).selected;
  delete inventory.runtime.supported[first.model];
  const result = office.select({request: modelRequest, inventory});
  assert.notEqual(result.selected.model, first.model);
  assert.deepEqual(result.selected, result.best);
  assert.equal(validateSelection(modelRequest, result.selected, inventory).model, result.selected.model);
  const exception = {...result.candidates.at(-1), reason: 'Task fit', evidence: 'Verified context requirement'};
  assert.deepEqual(office.select({request: modelRequest, inventory, exception}).selected, result.candidates.at(-1));
  assert.throws(() => office.select({request: modelRequest, inventory, exception: {...first, reason:'x', evidence:'y'}}),
    /cannot override eligibility/);
});

test('native retries require known outcomes and retain the tier', () => {
  const modelRequest = {taskType: 'git_commit'};
  const first = office.select({request: modelRequest}).selected;
  const attempt = {...first, executionState: 'before_start', reason: 'unavailable', evidence: 'Host denied execution'};
  const next = office.select({request: modelRequest, attempts: [attempt]});
  assert.equal(next.selected.tier, first.tier);
  assert.notDeepEqual(next.selected, first);
  assert.throws(() => office.select({request: modelRequest, attempts: [{...attempt, executionState: 'unknown'}]}),
    /unknown execution/);
});

test('follow-up reuse validates selected model, reasoning, role, scope and independent evidence', () => {
  const selection = office.select({request: {taskType: 'general_code_review'}});
  const required = {role: 'Reviewer', scope: 'public contract'};
  const existing = {...required, ...selection.selected, independent: true, configurationEvidence: 'Runtime metadata',
    independenceEvidence: 'Different author'};
  assert.equal(office.reuse({selection, existing, required}).reuse, true);
  assert.equal(office.reuse({selection, existing: {...existing, independent:false}, required}).reuse, false);
  assert.equal(office.reuse({selection, existing: {...existing, scope:'different work'}, required}).reuse, false);
});

test('T3 review selects only the ranked cross-company candidate and the CLI emits JSON', () => {
  const provider = (providerInstanceId, driverKind, id, option, value) => ({
    providerInstanceId, driverKind, canRunChildTask: true, canRunCrossProviderChildTask: true, constraints: [],
    models: [{id, options: [{id: option, values: [value]}]}],
  });
  const modelRequest = {taskType: 'general_code_review', avoidModels: ['gpt-6.2-sol'], routing: {
    policyVersion: 2, role: 'Reviewer', assignmentId: '12345678-1234-4123-8123-123456789abc',
    workSize: 'M', implementationProviderInstanceIds: ['codex-main'],
  }};
  const capabilities = {inheritedProviderInstanceId: 'codex-main', runtimeMode: 'full-access', providers: [
    provider('codex-main', 'codex', 'gpt-6.2-sol', 'reasoningEffort', 'medium'),
    provider('claude-team', 'claudeAgent', 'claude-sonnet-5-5', 'effort', 'medium'),
  ]};
  const input = {request: modelRequest, host: 't3', capabilities};
  const run = spawnSync(process.execPath, [path.join(__dirname, 'workflow', 'office.cjs'), 'select'], {
    input: JSON.stringify(input), encoding: 'utf8',
  });
  assert.equal(run.status, 0, run.stderr);
  const result = JSON.parse(run.stdout);
  assert.equal(result.routing.reviewCoverage, 'independent_family');
  assert.equal(result.selected.target.providerInstanceId, 'claude-team');
  assert.deepEqual(result.selected, result.candidates[0]);
});

test('completion preserves pre-version blockers and rejects pass evidence for an unconfirmed version', () => {
  for (const [gate, input] of [
    ['implementation', request('T1', {workVersion: undefined})],
    ['plan', request('T3', {mode: 'plan', planVersion: undefined})],
  ]) {
    const blocked = {eventId: 'before-version', status: 'blocked', proof: 'Required access unavailable'};
    const allegedPass = {eventId: 'unconfirmed-pass', status: 'pass', actor: 'assignee', version: 'unconfirmed',
      proof: 'An unconfirmed work result', resolves: [blocked.eventId]};
    const evidence = {[gate]: [blocked, allegedPass]};
    const result = office.complete({request: input, evidence});
    assert.equal(result.work_status, 'BLOCKED');
    assert.ok(result.unfinished.some(failure => failure.step === gate && failure.reason === 'blocked'));
    const unsupported = office.complete({request: input, evidence: {[gate]: [allegedPass]}});
    assert.equal(unsupported.work_status, 'PARTIAL');
    assert.ok(unsupported.unfinished.some(failure => failure.step === gate && failure.reason === 'missing_or_stale_evidence'));
  }

  const input = request('T1');
  const evidence = {...baseEvidence, implementation: [
    {eventId: 'before-version', status: 'blocked', proof: 'Required access unavailable'},
    row('implementer'),
  ]};
  assert.equal(finish(input, evidence).work_status, 'BLOCKED');
  evidence.implementation.splice(1, 1, row('implementer', 'diff-2', {resolves: ['before-version']}));
  assert.equal(finish(input, evidence).work_status, 'COMPLETED');
});

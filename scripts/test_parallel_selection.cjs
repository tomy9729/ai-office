'use strict';

const assert = require('node:assert/strict');
const {test} = require('node:test');
const {spawnSync} = require('node:child_process');
const path = require('node:path');

process.env.AI_OFFICE_ROUTING_MODE = 'legacy';
const {parallel} = require('./workflow/parallel.cjs');
const policy = require('../config/parallel-policy.json');
const {selectionFromTaskName} = require('./spawn-task-selection.cjs');

const claim = (id, mode = 'read', kind = 'path') => ({kind, id, mode, evidence: 'inspected resource'});
const explorer = (id, input = id) => ({
  taskId: id, role: 'Explorer', workType: 'find_file_or_code', state: 'queued',
  eligible: true, eligibilityEvidence: 'distinct investigation question', operation: 'find', input,
  scopeEvidence: 'observed path and scope', claims: [claim('/repo/' + id)], dependsOn: [],
  taskNameBase: 'explorer_find_' + id, model: {request: {taskType: 'find_file_or_code'}},
});
const request = (tasks = [explorer('a'), explorer('b')], host = 'codex') => ({
  schemaVersion: 1, runId: 'run-1', version: 'revision-1', stage: 'investigation', host,
  authorization: {version: 'revision-1', evidence: 'assignment accepted', prerequisitesEvidence: 'stage ready',
    noOtherStageActive: true},
  slots: {available: 3, evidence: 'runtime free slots'}, tasks,
});
const testTask = id => ({
  ...explorer(id), role: 'TestExecutor', workType: 'run_tests', operation: 'run_case',
  taskNameBase: 'test_executor_run_' + id, model: {request: {taskType: 'run_tests'}},
  claims: [claim('/tmp/output/' + id, 'exclusive')], caseIds: ['TP-' + id],
});
function testRequest(host = 'codex') {
  const tasks = [testTask('a'), testTask('b')];
  return {...request(tasks, host), stage: 'test', testPlan: {
    id: 'plan-1', version: 'plan-v1', approvalVersion: 'plan-v1', workVersion: 'revision-1',
    approvalEvidence: 'approved plan', reviewEvidence: 'review passed', order: ['TP-a', 'TP-b'],
    cases: tasks.map(task => ({id: task.caseIds[0], claims: structuredClone(task.claims),
      isolationEvidence: 'isolated output and process'})),
    parallelGroups: [{id: 'group-1', caseIds: ['TP-a', 'TP-b'], evidence: 'approved parallel group'}],
    repetitions: [],
  }};
}
const ids = tasks => tasks.map(task => task.taskId);
const reason = (result, id) => result.queued.find(task => task.taskId === id)?.reasons ?? [];

test('all roles describe proposed capacity and authority, while only two are enabled', () => {
  assert.deepEqual(Object.keys(policy.roles).sort(), ['Main', 'Explorer', 'Planner', 'Debugger', 'Implementer',
    'Reviewer', 'TestPlanner', 'TestExecutor', 'QA', 'Specialist'].sort());
  for (const role of Object.values(policy.roles)) {
    assert.ok(role.kinds.length && role.modes.length && role.limits && role.authority && role.evidence);
    assert.ok(Number.isInteger(role.capacity.default) && Number.isInteger(role.capacity.initial) &&
      Number.isInteger(role.capacity.upper) && role.capacity.default <= role.capacity.upper &&
      role.capacity.initial <= role.capacity.upper);
    assert.ok(role.model.selection && role.model.preference && role.model.independence);
  }
  assert.deepEqual(Object.keys(policy.roles).filter(role => policy.roles[role].enabled), ['Explorer', 'TestExecutor']);
  assert.equal(policy.maxActiveWorkers, 2);
});

test('both enabled roles choose at most two deterministically on every native host', () => {
  for (const host of policy.hosts) {
    for (const input of [request([explorer('c'), explorer('a'), explorer('b')], host), testRequest(host)]) {
      const result = parallel(input);
      assert.deepEqual(ids(result.active), ['a', 'b']);
      assert.deepEqual(result, parallel(input));
      if (input.stage === 'investigation') assert.deepEqual(ids(result.queued), ['c']);
      for (const selected of result.active) {
        const args = selected.hostArguments;
        const name = host === 'codex' ? args.task_name : args.promptFirstLine.slice('AI Office task: '.length);
        assert.equal(selectionFromTaskName(name).taskType, input.stage === 'test' ? 'run_tests' : 'find_file_or_code');
        if (host === 'codex') {
          assert.equal(args.fork_turns, 'none');
          assert.equal(args.reasoning_effort, selected.selection.selected.reasoning_effort);
        } else if (host === 'claude') {
          assert.equal(args.effort, selected.selection.selected.reasoning_effort);
        } else {
          assert.ok(args.TypeName.endsWith('-' + selected.selection.selected.model));
          assert.equal(Object.hasOwn(args, 'effort'), false);
        }
      }
    }
  }
});

test('disabled roles and T3 keep the previous route without requiring pilot evidence', () => {
  const disabled = {...explorer('a'), role: 'Implementer'};
  const input = {...request([disabled]), authorization: undefined, slots: undefined};
  assert.deepEqual(reason(parallel(input), 'a'), ['role_not_enabled_for_stage']);
  const t3 = parallel({...input, host: 't3', stage: 'test'});
  assert.equal(t3.mode, 'existing_route');
  assert.deepEqual(reason(t3, 'a'), ['host_not_enabled']);
  assert.throws(() => parallel(request([explorer('same'), explorer('same')])), /distinct stable taskId/);
});

test('slot observations, running work and stage authority are mandatory', () => {
  let input = request();
  input.slots = undefined;
  assert.equal(parallel(input).active.length, 0);
  assert.ok(reason(parallel(input), 'a').includes('slots_unverified'));
  input.slots = {available: 0, evidence: 'runtime full'};
  assert.ok(reason(parallel(input), 'a').includes('slots_unavailable'));
  input.slots.available = 1;
  assert.deepEqual(ids(parallel(input).active), ['a']);
  input.slots.available = 4;
  input.tasks[0].state = 'running';
  input.tasks[0].observation = {version: input.version, evidence: 'host accepted'};
  assert.deepEqual(ids(parallel(input).active), ['b']);
  input.tasks[0].observation.version = 'stale';
  assert.equal(parallel(input).active.length, 0);
  assert.ok(reason(parallel(input), 'b').includes('running_work_unverified'));
  input.tasks[0].observation.version = input.version;
  input.authorization.noOtherStageActive = false;
  assert.ok(reason(parallel(input), 'b').includes('stage_authorization_unverified'));
});

test('known cost includes preparation and integration without dropping required work', () => {
  const input = request();
  input.estimate = {serialSeconds: 300, parallelExecutionSeconds: 200, preparationSeconds: 20,
    integrationSeconds: 30, evidence: 'observed timings'};
  let result = parallel(input);
  assert.deepEqual(ids(result.active), ['a']);
  assert.deepEqual(reason(result, 'b'), ['parallel_savings_below_threshold']);
  assert.equal(result.mode, 'serial');
  input.estimate.integrationSeconds = 20;
  assert.deepEqual(ids(parallel(input).active), ['a', 'b']);
  input.estimate.serialSeconds = 500;
  input.estimate.parallelExecutionSeconds = 410;
  input.estimate.integrationSeconds = 0;
  assert.equal(parallel(input).active.length, 1);
  input.estimate = {serialSeconds: 200};
  assert.ok(reason(parallel(input), 'b').includes('estimate_unverified'));
  input.purpose = 'required_validation';
  input.purposeEvidence = 'explicit requirement';
  assert.deepEqual(ids(parallel(input).active), ['a', 'b']);
});

test('scope, dependencies and shared hierarchical resources fail closed', () => {
  let input = request();
  input.tasks[1].dependsOn = ['a'];
  assert.ok(reason(parallel(input), 'b').includes('dependencies_pending'));
  input.tasks[0].state = 'completed';
  input.tasks[0].result = {status: 'pass', version: input.version, evidence: 'observed completion'};
  assert.deepEqual(ids(parallel(input).active), ['b']);
  input.tasks[0].result.status = 'fail';
  assert.ok(reason(parallel(input), 'b').includes('dependencies_pending'));
  input = request();
  input.tasks[1].claims = [];
  assert.ok(reason(parallel(input), 'b').includes('claims_unverified'));
  input.tasks[1].role = 'TestExecutor';
  assert.ok(reason(parallel(input), 'b').includes('role_not_enabled_for_stage'));

  input = testRequest();
  input.tasks[0].claims = [claim('/tmp/shared', 'exclusive')];
  input.tasks[1].claims = [claim('/tmp/shared/subdir', 'exclusive')];
  input.testPlan.cases.forEach((item, index) => { item.claims = structuredClone(input.tasks[index].claims); });
  assert.ok(reason(parallel(input), 'b').includes('resource_conflict'));
  input.tasks[1].claims = [claim('same-browser', 'exclusive', 'resource')];
  input.tasks[0].claims = [claim('same-browser', 'read', 'resource')];
  input.testPlan.cases.forEach((item, index) => { item.claims = structuredClone(input.tasks[index].claims); });
  assert.ok(reason(parallel(input), 'b').includes('resource_conflict'));
});

test('explicit eligibility and task-specific model requirements cannot be silently weakened', () => {
  const input = request();
  input.tasks[0].eligible = false;
  assert.ok(reason(parallel(input), 'a').includes('eligibility_unverified'));
  input.tasks[0].eligible = true;
  input.tasks[0].model.request.userOverride = {model: 'unavailable-model', evidence: 'user_request'};
  assert.ok(reason(parallel(input), 'a').includes('model_unavailable'));
  delete input.tasks[0].model.request.userOverride;
  input.tasks[0].model.request.requirements = {tools: ['browser']};
  assert.ok(reason(parallel(input), 'a').includes('model_requirements_unverified'));
  input.tasks[0].model.request.requirements = {preferences: {speed: 1}};
  assert.ok(ids(parallel(input).active).includes('a'));
  input.tasks[0].model.request.taskType = 'run_tests';
  assert.ok(reason(parallel(input), 'a').includes('model_request_unverified'));
});

test('test plan approval, version, all case claims and explicit parallel groups are required', () => {
  const input = testRequest();
  input.testPlan.approvalVersion = 'old';
  assert.ok(reason(parallel(input), 'a').includes('test_plan_or_isolation_unverified'));
  input.testPlan.approvalVersion = input.testPlan.version;
  input.testPlan.cases[0].isolationEvidence = '';
  assert.ok(reason(parallel(input), 'a').includes('test_plan_or_isolation_unverified'));
  input.testPlan.cases[0].isolationEvidence = 'isolated';
  input.testPlan.parallelGroups = [];
  assert.deepEqual(ids(parallel(input).active), ['a']);
  assert.ok(reason(parallel(input), 'b').includes('test_order_pending'));
  input.tasks[0].state = 'completed';
  input.tasks[0].result = {status: 'pass', version: input.version, evidence: 'observed'};
  assert.deepEqual(ids(parallel(input).active), ['b']);
  input.testPlan.cases[0].claims = [claim('/different', 'exclusive')];
  assert.ok(reason(parallel(input), 'b').includes('test_plan_or_isolation_unverified'));
});

test('duplicate actions need authorized read-only corroboration or a planned repetition', () => {
  let input = request([explorer('a', 'same'), explorer('b', 'same')]);
  assert.ok(reason(parallel(input), 'b').includes('duplicate_action'));
  for (const task of input.tasks) task.repeat = {kind: 'corroboration', group: 'check-1', evidence: 'approved'};
  assert.deepEqual(ids(parallel(input).active), ['a', 'b']);
  delete input.tasks[0].repeat.evidence;
  assert.ok(reason(parallel(input), 'b').includes('duplicate_action'));

  input = testRequest();
  for (const task of input.tasks) {
    task.input = 'same';
    task.repeat = {kind: 'planned_repetition', group: 'repeat-1', evidence: 'approved'};
  }
  assert.ok(reason(parallel(input), 'b').includes('duplicate_action'));
  input.testPlan.repetitions.push({id: 'repeat-1', caseIds: ['TP-a', 'TP-b'], evidence: 'approved repetition'});
  assert.deepEqual(ids(parallel(input).active), ['a', 'b']);
});

test('CLI exposes the same selector and preserves all task IDs', () => {
  const input = request([explorer('c'), explorer('b'), explorer('a')]);
  const result = spawnSync(process.execPath, [path.join(__dirname, 'workflow/office.cjs'), 'parallel'], {
    input: JSON.stringify(input), encoding: 'utf8',
  });
  assert.equal(result.status, 0, result.stderr);
  const output = JSON.parse(result.stdout);
  assert.deepEqual(ids(output.active), ['a', 'b']);
  assert.deepEqual(ids(output.queued), ['c']);
});

test('model group policy verifies controlled profiles across tasks and serial waves', () => {
  const input = request();
  input.modelPolicy = {mode: 'same_required', evidence: 'controlled comparison'};
  let result = parallel(input);
  assert.deepEqual(ids(result.active), ['a', 'b']);
  assert.equal(result.modelPolicy.mixed, false);
  assert.ok(result.modelPolicy.profile.model);
  input.modelPolicy.profile = result.modelPolicy.profile;
  input.tasks[0].state = 'running';
  input.tasks[0].observation = {version: input.version, evidence: 'accepted'};
  input.tasks[0].modelObservation = {...result.modelPolicy.profile, version: input.version, evidence: 'host settings'};
  result = parallel(input);
  assert.deepEqual(ids(result.active), ['b']);
  input.tasks[0].modelObservation.model = 'different';
  assert.equal(parallel(input).active.length, 0);
  assert.ok(reason(parallel(input), 'b').includes('same_required_profile_unavailable'));

  const mismatch = request();
  mismatch.modelPolicy = {mode: 'same_required', evidence: 'controlled comparison'};
  mismatch.tasks[1].workType = 'existing_flow_analysis';
  mismatch.tasks[1].model.request.taskType = 'existing_flow_analysis';
  result = parallel(mismatch);
  assert.equal(result.active.length, 0);
  assert.ok(reason(result, 'a').includes('same_required_profile_unavailable'));
  assert.ok(reason(result, 'b').includes('same_required_profile_unavailable'));
});

test('model independence is explicit, and mixed choices are disclosed', () => {
  const input = request();
  input.tasks[0].model.request.userOverride = {model: 'gpt-6-luna', evidence: 'request_a'};
  input.tasks[1].model.request.userOverride = {model: 'gpt-5.6-luna', evidence: 'request_b'};
  let result = parallel(input);
  assert.equal(result.modelPolicy.mode, 'same_preferred');
  assert.equal(result.modelPolicy.mixed, true);
  input.modelPolicy = {mode: 'independent', evidence: 'distinct models required'};
  assert.deepEqual(ids(parallel(input).active), ['a', 'b']);
  input.tasks[1].model.request.userOverride.model = 'gpt-6-luna';
  result = parallel(input);
  assert.equal(result.active.length, 0);
  assert.ok(reason(result, 'a').includes('independent_model_unverified'));
  input.modelPolicy = {mode: 'per_task'};
  assert.deepEqual(ids(parallel(input).active), ['a', 'b']);
});

test('an already running or completed duplicate blocks an earlier sorted task', () => {
  const input = request([explorer('a', 'same'), explorer('b', 'same')]);
  input.tasks[1].state = 'running';
  input.tasks[1].observation = {version: input.version, evidence: 'accepted'};
  assert.ok(reason(parallel(input), 'a').includes('duplicate_action'));
  input.tasks[1].state = 'completed';
  input.tasks[1].result = {status: 'pass', version: input.version, evidence: 'finished'};
  assert.ok(reason(parallel(input), 'a').includes('duplicate_action'));
  for (const task of input.tasks) task.repeat = {kind: 'corroboration', group: 'check-1', evidence: 'approved'};
  assert.deepEqual(ids(parallel(input).active), ['a']);
});

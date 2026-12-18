'use strict';
const assert = require('node:assert/strict');
const {spawn} = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const office = require('./workflow/office.cjs');

function isolated(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'office-run-'));
  const previous = process.env.AI_OFFICE_RUN_STATE_DIRECTORY;
  process.env.AI_OFFICE_RUN_STATE_DIRECTORY = dir;
  t.after(() => {
    if (previous === undefined) delete process.env.AI_OFFICE_RUN_STATE_DIRECTORY;
    else process.env.AI_OFFICE_RUN_STATE_DIRECTORY = previous;
    fs.rmSync(dir, {recursive: true, force: true});
  });
  return dir;
}
const request = fields => ({runId: 'run-1', taskStages: ['investigation'], planVersion: 'p1', workVersion: 'w1',
  prRequired: false, prNotApplicableReason: 'No PR', ...fields});
const register = (req, id, ids, evidence = {}) => office.stage({id, request: req, action: 'register',
  tasks: ids.map(taskId => ({taskId})), evidence});
const assignment = (id, role, taskId, actor, attempt = 1, assignmentId = taskId + '-routing') =>
  ({taskId, attempt, assignmentId, role, tier: 'T3', model: 'candidate',
    receipt: {stage: id, role, model: 'candidate', agentId: actor, receiptId: taskId + '-receipt-' + attempt}});
const receive = (req, id, item, evidence = {}) =>
  office.stage({id, request: req, action: 'receipt', assignment: item, evidence});
const result = (taskId, actor, eventId, fields = {}) =>
  ({taskId, actor, eventId, attempt: 1, version: 'p1', status: 'pass', proof: 'observed',
    receiptId: taskId + '-receipt-' + (fields.attempt ?? 1), ...fields});
const missing = (req, evidence, step = 'investigation') =>
  office.complete({request: req, evidence}).unfinished.some(item => item.step === step);

test('registered tasks execute in serial waves and every current receipt must produce its own result', t => {
  isolated(t);
  const req = request();
  office.plan(req);
  assert.equal(register(req, 'investigation', ['a', 'b']).status, 'READY');
  const aReceipt = assignment('investigation', 'Explorer', 'a', 'shared');
  const bReceipt = assignment('investigation', 'Explorer', 'b', 'shared');
  assert.notEqual(aReceipt.receipt.receiptId, bReceipt.receipt.receiptId);
  for (const receiptId of [undefined, '', 'x'.repeat(257)]) {
    assert.equal(receive(req, 'investigation', {...aReceipt, receipt: {...aReceipt.receipt, receiptId}}).status, 'BLOCKED');
  }
  assert.equal(receive(req, 'investigation', aReceipt).status, 'READY');
  assert.equal(receive(req, 'investigation', aReceipt).status, 'READY');
  const duplicate = {...bReceipt, receipt: {...bReceipt.receipt, receiptId: aReceipt.receipt.receiptId}};
  assert.throws(() => receive(req, 'investigation', duplicate), /immutable run record/);
  assert.throws(() => receive(req, 'investigation', {...aReceipt, attempt: 2}), /immutable run record/);
  assert.equal(office.stage({id: 'investigation', request: req}).status, 'BLOCKED');
  const a = result('a', 'shared', 'event-a');
  assert.equal(missing(req, {investigation: [a]}), true);
  assert.equal(receive(req, 'investigation', bReceipt).status, 'READY');
  assert.equal(office.stage({id: 'investigation', request: req, assignments: [aReceipt, bReceipt]}).status, 'READY');
  assert.equal(office.stage({id: 'investigation', request: req, assignments: [duplicate]}).status, 'BLOCKED');
  const b = result('b', 'shared', 'event-b');
  assert.equal(missing(req, {investigation: [a, b]}), false);
  for (const invalid of [
    {...b, actor: 'unknown'}, {...b, attempt: 2}, {...b, version: 'p0'}, {...b, proof: ''},
    {...b, taskId: 'unregistered'}, {...b, eventId: a.eventId},
    {...b, receiptId: a.receiptId}, {...b, receiptId: undefined},
  ]) assert.equal(missing(req, {investigation: [a, invalid]}), true);
  assert.throws(() => register(req, 'investigation', ['a']), /immutable run record/);
  assert.throws(() => receive(req, 'investigation', assignment('investigation', 'Explorer', 'b', 'shared', 1, 'a-routing')),
    /immutable run record/);
});

test('rejected receipt conflicts do not consume a host receipt ID', t => {
  isolated(t);
  const req = request();
  office.plan(req);
  register(req, 'investigation', ['a', 'b']);
  const first = assignment('investigation', 'Explorer', 'a', 'shared');
  const retry = assignment('investigation', 'Explorer', 'a', 'shared', 2);
  const other = assignment('investigation', 'Explorer', 'b', 'shared');
  assert.equal(receive(req, 'investigation', first).status, 'READY');

  const beforeRetryConflict = office.plan(req).runRevision;
  assert.throws(() => receive(req, 'investigation', {...retry, attempt: 1}), /immutable run record/);
  assert.equal(office.plan(req).runRevision, beforeRetryConflict);
  assert.equal(receive(req, 'investigation', retry).status, 'READY');

  const beforeAssignmentConflict = office.plan(req).runRevision;
  assert.throws(() => receive(req, 'investigation', {...other, assignmentId: first.assignmentId}), /immutable run record/);
  assert.equal(office.plan(req).runRevision, beforeAssignmentConflict);
  assert.equal(receive(req, 'investigation', other).status, 'READY');
  assert.equal(missing(req, {investigation: [
    result('a', 'shared', 'a-pass', {attempt: 2}), result('b', 'shared', 'b-pass'),
  ]}), false);
});

test('retries use consecutive registered attempts and failures resolve only within the same task', t => {
  isolated(t);
  const req = request();
  office.plan(req);
  register(req, 'investigation', ['a', 'b']);
  receive(req, 'investigation', assignment('investigation', 'Explorer', 'a', 'old'));
  receive(req, 'investigation', assignment('investigation', 'Explorer', 'b', 'other'));
  assert.throws(() => receive(req, 'investigation', assignment('investigation', 'Explorer', 'a', 'new', 3)), /consecutively/);
  receive(req, 'investigation', assignment('investigation', 'Explorer', 'a', 'new', 2));
  const oldFail = result('a', 'old', 'old-fail', {status: 'fail'});
  const fresh = result('a', 'new', 'fresh', {attempt: 2, resolves: ['old-fail']});
  const b = result('b', 'other', 'b-pass');
  assert.equal(missing(req, {investigation: [result('a', 'old', 'stale-pass'), b]}), true);
  assert.equal(missing(req, {investigation: [oldFail, fresh, b, oldFail]}), false);
  assert.equal(missing(req, {investigation: [oldFail, {...fresh, resolves: []}, {...b, resolves: ['old-fail']}]}), true);
  assert.equal(missing(req, {investigation: [{...fresh, resolves: []}, {...oldFail, eventId: 'late-fail'}, b]}), false);
});

test('blocked registration has no effect, later work version reuses plan tasks, and old versions cannot return', t => {
  isolated(t);
  const initial = request({taskStages: ['investigation', 'test'], workVersion: undefined});
  office.plan(initial);
  register(initial, 'investigation', ['explore']);
  receive(initial, 'investigation', assignment('investigation', 'Explorer', 'explore', 'explorer'));
  const req = {...initial, workVersion: 'w1'};
  office.plan(req);
  assert.throws(() => office.complete({request: initial}), /current planVersion and workVersion/);
  assert.equal(register(req, 'test', ['premature']).status, 'BLOCKED');
  const pass = (eventId, actor, version, after = []) => ({eventId, actor, version, after, status: 'pass', proof: 'observed'});
  const evidence = {
    investigation: [result('explore', 'explorer', 'investigate')],
    plan: [pass('plan', 'planner', 'p1', ['investigate'])],
    approval: [pass('approval', 'User', 'p1', ['plan'])],
    implementation: [pass('implementation', 'implementer', 'w1', ['approval'])],
    review: [pass('review', 'reviewer', 'w1', ['implementation'])],
    test_plan: [pass('test-plan', 'test-planner', 'w1', ['review'])],
  };
  assert.equal(register(req, 'test', ['first', 'second'], evidence).status, 'READY');
  assert.equal(receive(req, 'test', assignment('test', 'TestExecutor', 'first', 'executor'), evidence).status, 'READY');
  assert.equal(office.stage({id: 'test', request: req, evidence}).status, 'BLOCKED');
  assert.equal(receive(req, 'test', assignment('test', 'TestExecutor', 'second', 'executor'), evidence).status, 'READY');
  assert.equal(office.stage({id: 'test', request: req, evidence}).status, 'READY');
  const testRows = [
    result('first', 'executor', 'test-first', {version: 'w1', after: ['test-plan']}),
    result('second', 'executor', 'test-second', {version: 'w1', after: ['test-plan']}),
  ];
  assert.equal(missing(req, {...evidence, test: testRows}, 'test'), false);
  const next = {...req, workVersion: 'w2'};
  office.plan(next);
  assert.equal(missing(next, {...evidence, test: testRows}, 'test'), true);
  assert.throws(() => office.plan(req), /cannot be reactivated/);
  assert.throws(() => office.stage({id: 'test', request: req, evidence}), /current planVersion and workVersion/);
});

test('run intent cannot be weakened and modern evidence cannot fall back', t => {
  isolated(t);
  const req = request();
  const planned = office.plan(req);
  assert.throws(() => office.plan({...req, taskStages: []}), /immutable run record/);
  assert.throws(() => office.plan({...req, recordable: false}), /immutable run record/);
  assert.throws(() => office.complete({request: {...req, taskStages: []}}), /original required gates and taskStages/);
  const {runId, taskStages, ...legacy} = req;
  assert.equal(missing(legacy, {investigation: [result('a', 'explorer', 'event')]}), true);
  assert.throws(() => office.complete({plan: {...planned, request: legacy}}), /markers conflict/);
  const host = assignment('investigation', 'Explorer', 'a', 'agent');
  delete host.receipt.receiptId;
  assert.equal(office.stage({id: 'investigation', request: legacy, assignments: [host, host]}).status, 'BLOCKED');
  assert.equal(office.stage({id: 'investigation', request: legacy, assignments: [host]}).status, 'READY');
});

test('modern runs cannot omit pilot stages to submit multiple untracked assignments or results', t => {
  isolated(t);
  const req = request({taskStages: []});
  office.plan(req);
  const pass = (eventId, actor, version, after = []) => ({eventId, actor, version, after, status: 'pass', proof: 'observed'});
  const evidence = {
    investigation: [pass('investigate', 'explorer', 'p1')],
    plan: [pass('plan', 'planner', 'p1', ['investigate'])],
    approval: [pass('approval', 'User', 'p1', ['plan'])],
    implementation: [pass('implementation', 'implementer', 'w1', ['approval'])],
    review: [pass('review', 'reviewer', 'w1', ['implementation'])],
    test_plan: [pass('test-plan', 'test-planner', 'w1', ['review'])],
  };
  for (const [id, role, version, after] of [
    ['investigation', 'Explorer', 'p1', []], ['test', 'TestExecutor', 'w1', ['test-plan']],
  ]) {
    const actual = {...evidence, [id]: [pass(id + '-a', 'agent-a', version, after), pass(id + '-b', 'agent-b', version, after)]};
    const host = agentId => ({role, tier: 'T3', model: 'candidate',
      receipt: {stage: id, role, model: 'candidate', agentId}});
    assert.throws(() => office.stage({id, request: req, evidence: actual,
      assignments: [host('agent-a'), host('agent-b')]}), /single assignment/);
    assert.equal(missing(req, actual, id), true);
    const modernRow = result('unregistered', 'agent-a', 'modern-row', {version, after});
    assert.equal(missing(req, {...evidence, [id]: [modernRow]}, id), true);
  }
});

test('concurrent CLI receipts preserve both independent tasks', async t => {
  const state = isolated(t);
  const req = request();
  office.plan(req);
  register(req, 'investigation', ['a', 'b']);
  const cli = item => new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(__dirname, 'workflow', 'office.cjs'), 'stage', '-'],
      {env: {...process.env, AI_OFFICE_RUN_STATE_DIRECTORY: state}, windowsHide: true});
    let stdout = '', stderr = '';
    child.stdout.on('data', chunk => { stdout += chunk; });
    child.stderr.on('data', chunk => { stderr += chunk; });
    child.on('error', reject);
    child.on('close', code => code === 0 ? resolve(JSON.parse(stdout)) : reject(new Error(stderr)));
    child.stdin.end(JSON.stringify({id: 'investigation', request: req, action: 'receipt', assignment: item}));
  });
  const results = await Promise.all([
    cli(assignment('investigation', 'Explorer', 'a', 'first')),
    cli(assignment('investigation', 'Explorer', 'b', 'second')),
  ]);
  assert.ok(results.every(item => item.status === 'READY'));
  assert.equal(office.stage({id: 'investigation', request: req}).status, 'READY');
});

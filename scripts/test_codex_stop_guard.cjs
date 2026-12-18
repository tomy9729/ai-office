'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {inspect} = require('./codex-stop-guard.cjs');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'office-stop-'));
try {
  fs.writeFileSync(path.join(dir, 'AGENTS.md'), '- ai_office_workspace: ' + dir + '\n');
  const transcript = path.join(dir, 'session.jsonl');
  const row = {type: 'event_msg', payload: {type: 'item_completed', turn_id: 'turn1', item: {type: 'CommandExecution', exit_code: 0, command: ['node "scripts/workflow/office.cjs" plan -'], aggregated_output: JSON.stringify({mode: 'execution', ticketRequired: true, request: {mode: 'execution'}}, null, 2) + '\nAdditional shell output\n'}}};
  fs.writeFileSync(transcript, JSON.stringify(row) + '\n');
  const input = {cwd: dir, turn_id: 'turn1', transcript_path: transcript};
  assert.equal(inspect(input).decision, 'block');
  assert.deepEqual(inspect({...input, turn_id: 'turn2'}), {});
  assert.deepEqual(inspect({...input, stop_hook_active: true}), {});
  const ticket = 'AO-20261216-001';
  const reportPath = 'Reports/2026/12/AO-20261216-001-test.md';
  const receipt = {workspace: dir, ticket, reportPath};
  const complete = {...row, payload: {...row.payload, item: {...row.payload.item,
    command: ['node "scripts/workflow/office.cjs" complete evidence.json'],
    aggregated_output: JSON.stringify({recording_status: 'COMPLETED', recordingReceipt: receipt}),
  }}};
  fs.appendFileSync(transcript, JSON.stringify(complete) + '\n');
  assert.equal(inspect(input).decision, 'block');
  fs.mkdirSync(path.dirname(path.join(dir, reportPath)), {recursive: true});
  fs.writeFileSync(path.join(dir, reportPath), '---\nticket: ' + ticket + '\n---\n# Report\n');
  fs.appendFileSync(transcript, '{');
  assert.deepEqual(inspect(input), {});
  const agents = path.join(dir, 'AGENTS.md');
  const legacyWorkspace = path.join(dir, 'legacy-workspace');
  fs.writeFileSync(agents, '- ai_office_workspace: ' + dir + '\n- report_repository: ' + legacyWorkspace + '\n');
  assert.deepEqual(inspect(input), {});
  fs.writeFileSync(agents, '- report_repository: ' + legacyWorkspace + '\n- ai_office_workspace: ' + dir + '\n');
  assert.deepEqual(inspect(input), {});
  const nested = path.join(dir, 'nested');
  fs.mkdirSync(nested);
  fs.writeFileSync(agents, '- ai_office_workspace: ' + legacyWorkspace + '\n');
  fs.writeFileSync(path.join(nested, 'AGENTS.md'), '- report_repository: ' + dir + '\n');
  assert.deepEqual(inspect({...input, cwd: nested}), {});
  fs.writeFileSync(path.join(nested, 'AGENTS.md'), '- report_repository: ""\n');
  const pendingTranscript = path.join(dir, 'pending.jsonl');
  fs.writeFileSync(pendingTranscript, JSON.stringify(row) + '\n');
  assert.deepEqual(inspect({...input, cwd: nested, transcript_path: pendingTranscript}), {});
  fs.writeFileSync(agents, '- ai_office_workspace: ' + dir + '\n');
  fs.appendFileSync(transcript, '\n' + JSON.stringify(row) + '\n');
  assert.equal(inspect(input).decision, 'block');
} finally { fs.rmSync(dir, {recursive: true, force: true}); }

const office = require('./workflow/office.cjs');
const state = fs.mkdtempSync(path.join(os.tmpdir(), 'office-stop-run-'));
const oldState = process.env.AI_OFFICE_RUN_STATE_DIRECTORY;
process.env.AI_OFFICE_RUN_STATE_DIRECTORY = path.join(state, 'runs');
try {
  const workspace = path.join(state, 'workspace');
  fs.mkdirSync(workspace, {recursive: true});
  fs.writeFileSync(path.join(workspace, 'AGENTS.md'), '- ai_office_workspace: ' + workspace + '\n');
  const transcript = path.join(state, 'transcript.jsonl');
  const request = {runId: 'run-one', taskStages: [], development: false, recordable: true, prRequired: false,
    workVersion: 'w1', settings: {project: {ai_office_workspace: workspace}}};
  const ticket = 'AO-20261216-001';
  const reportPath = 'Reports/2026/12/AO-20261216-001-test.md';
  fs.mkdirSync(path.dirname(path.join(workspace, reportPath)), {recursive: true});
  fs.writeFileSync(path.join(workspace, reportPath), '---\nticket: ' + ticket + '\n---\n# Report\n');
  const pass = (eventId, after = [], version) => ({eventId, after, version, actor: 'main', status: 'pass', proof: 'observed'});
  const evidence = {
    integration: [pass('integration', [], 'w1')],
    report: [pass('report')],
    index: [pass('index', ['report'])],
    dashboard: [pass('dashboard', ['index'])],
  };
  const planned = office.plan(request);
  const completed = office.complete({request, evidence, recording: {workspace, ticket, reportPath}});
  assert.equal(completed.status, 'COMPLETED');
  const item = (action, output, turn = 'turn1') => ({type: 'event_msg', payload: {type: 'item_completed', turn_id: turn,
    item: {type: 'CommandExecution', exit_code: 0, command: ['node scripts/workflow/office.cjs ' + action + ' -'],
      aggregated_output: JSON.stringify(output)}}});
  const set = rows => fs.writeFileSync(transcript, rows.map(row => JSON.stringify(row)).join('\n') + '\n');
  const input = {cwd: workspace, turn_id: 'turn1', transcript_path: transcript};
  const planRow = item('plan', planned);
  const completeRow = item('complete', completed);
  const legacy = {recording_status: 'COMPLETED', recordingReceipt: completed.recordingReceipt};
  for (const wrong of [
    legacy, {...completed, runId: 'other-run'}, {...completed, workVersion: 'w0'},
    {...completed, status: 'PARTIAL'}, {...completed, runRevision: '0'.repeat(64)},
  ]) {
    set([planRow, item('complete', wrong)]);
    assert.equal(inspect(input).decision, 'block');
  }
  set([completeRow, planRow]);
  assert.equal(inspect(input).decision, 'block');
  set([planRow, item('plan', {ticketRequired: true, request: {}}), item('complete', legacy)]);
  assert.equal(inspect(input).decision, 'block');
  set([planRow, completeRow]);
  assert.deepEqual(inspect(input), {});

  const next = {...request, workVersion: 'w2'};
  const nextPlan = office.plan(next);
  assert.equal(inspect(input).decision, 'block');
  set([planRow]);
  assert.deepEqual(inspect({...input, turn_id: 'turn2'}), {});
  set([planRow, item('plan', {ticketRequired: false, mode: 'plan', request: {mode: 'plan'}}, 'turn2')]);
  assert.deepEqual(inspect({...input, turn_id: 'turn2'}), {});
  set([planRow, item('plan', {ticketRequired: true, request: {}}, 'turn2'), item('complete', legacy, 'turn2')]);
  assert.equal(inspect({...input, turn_id: 'turn2'}).decision, 'block');
  const nextEvidence = {...evidence, integration: [pass('integration-next', [], 'w2')]};
  const nextComplete = office.complete({request: next, evidence: nextEvidence, recording: {workspace, ticket, reportPath}});
  set([planRow, item('plan', nextPlan, 'turn2'), item('complete', nextComplete, 'turn2')]);
  assert.deepEqual(inspect({...input, turn_id: 'turn2'}), {});

  const otherWorkspace = path.join(state, 'other-workspace');
  fs.mkdirSync(path.dirname(path.join(otherWorkspace, reportPath)), {recursive: true});
  fs.writeFileSync(path.join(otherWorkspace, reportPath), '---\nticket: ' + ticket + '\n---\n# Report\n');
  const firstRequest = {...request, runId: 'parallel-first'};
  const secondRequest = {...request, runId: 'parallel-second',
    settings: {project: {ai_office_workspace: otherWorkspace}}};
  const readOnlyRequest = {...request, runId: 'parallel-read-only', mode: 'plan', recordable: false};
  const firstPlan = office.plan(firstRequest);
  const secondPlan = office.plan(secondRequest);
  const readOnlyPlan = office.plan(readOnlyRequest);
  const firstComplete = office.complete({request: firstRequest, evidence, recording: {workspace, ticket, reportPath}});
  const secondComplete = office.complete({request: secondRequest, evidence,
    recording: {workspace: otherWorkspace, ticket, reportPath}});
  const p1 = item('plan', firstPlan), p2 = item('plan', secondPlan);
  const c1 = item('complete', firstComplete), c2 = item('complete', secondComplete);

  set([p1, item('plan', readOnlyPlan), item('complete', legacy)]);
  assert.equal(inspect(input).decision, 'block');
  set([p1, p2, c2]);
  assert.equal(inspect(input).decision, 'block');
  set([p1, p2, c2, item('complete', {...firstComplete, recordingReceipt: secondComplete.recordingReceipt})]);
  assert.equal(inspect(input).decision, 'block');
  set([p1, p2, c2, c1]);
  assert.deepEqual(inspect(input), {});

  set([item('plan', firstPlan, 'turn0'), item('plan', readOnlyPlan, 'turn0'), item('complete', legacy)]);
  assert.equal(inspect(input).decision, 'block');
  set([item('plan', firstPlan, 'turn0'), item('plan', secondPlan, 'turn0'),
    item('complete', secondComplete, 'turn0'), item('complete', legacy)]);
  assert.equal(inspect(input).decision, 'block');
  set([item('plan', firstPlan, 'turn0'), item('plan', readOnlyPlan)]);
  assert.deepEqual(inspect(input), {});
  set([item('plan', firstPlan, 'turn0'), p2, c2]);
  assert.equal(inspect(input).decision, 'block');
  set([item('plan', firstPlan, 'turn0'), p2, c2, c1]);
  assert.deepEqual(inspect(input), {});

  const malformed = {...firstPlan, request: {...firstPlan.request, runId: 'conflicting-run'}};
  set([p1, item('plan', malformed), c1]);
  assert.equal(inspect(input).decision, 'block');
  set([p1, item('plan', malformed), p1, c1]);
  assert.deepEqual(inspect(input), {});
} finally {
  if (oldState === undefined) delete process.env.AI_OFFICE_RUN_STATE_DIRECTORY;
  else process.env.AI_OFFICE_RUN_STATE_DIRECTORY = oldState;
  fs.rmSync(state, {recursive: true, force: true});
}

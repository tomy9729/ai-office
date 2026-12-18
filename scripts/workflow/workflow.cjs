'use strict';

const defaults = require('../../config/defaults.json');
const skillPolicy = require('../../config/skill-policy.json');
const workflow = require('../../config/workflow-policy.json');
const parallelPolicy = require('../../config/parallel-policy.json');
const {object, nonEmpty, assert, distinctStrings} = require('./input.cjs');
const {verifiedReport} = require('./report.cjs');
const runState = require('./run-state.cjs');

function settings({user = {}, project = {}, localTimeZone, updateRequested = false, ponytailMode} = {}) {
  for (const scope of [user, project]) assert(object(scope), 'Settings scopes must be objects');
  const from = (scope, keys) => {
    for (const key of keys) {
      if (scope[key] === undefined) continue;
      assert(nonEmpty(scope[key]), key + ' must be a non-empty string');
      return {key, value: scope[key]};
    }
  };
  const resolve = keys => {
    const local = from(project, keys);
    if (local) return {...local, source: 'project'};
    const global = from(user, keys);
    if (global) return {...global, source: 'user'};
    return null;
  };
  const workspace = resolve(defaults.workspaceKeys);
  const timeZone = resolve([defaults.timezoneKey]);
  const reportTimezone = timeZone?.value ?? localTimeZone ?? defaults.timezoneFallback;
  try {
    new Intl.DateTimeFormat('en', {timeZone: reportTimezone});
  } catch {
    throw new Error('Invalid report timezone');
  }
  assert(typeof updateRequested === 'boolean', 'updateRequested must be boolean');
  return {
    workspace: workspace?.value ?? defaults.workspace,
    workspaceSource: workspace?.source ?? null,
    workspaceKey: workspace?.key ?? null,
    reportTimezone,
    timezoneSource: timeZone?.source ?? (localTimeZone == null ? 'default' : 'host'),
    ponytailMode: ponytailMode ?? defaults.ponytailMode,
    updateAllowed: updateRequested,
    updateTrigger: defaults.updateTrigger,
  };
}

function skills({skills = [], needs = []} = {}) {
  distinctStrings(skills, 'skills');
  distinctStrings(needs, 'needs');
  assert(skills.every(name => Object.hasOwn(skillPolicy.skills, name)), 'Unknown skill');
  assert(needs.every(need => Object.hasOwn(skillPolicy.triggers, need)), 'Unknown skill trigger');
  const names = [...new Set([...skillPolicy.baseline, ...skills, ...needs.flatMap(need => skillPolicy.triggers[need])])];
  return {load: names.map(name => ({name, path: skillPolicy.skills[name]}))};
}

function buildPlan(request) {
  assert(object(request), 'Plan request must be an object');
  const {mode = 'execution', development = true, workSize, methodKnown = false, acceptanceKnown = false,
    unresolvedDecisions = [], requiredChecks = [], testingRequired = false, prRequired = development,
    prNotApplicableReason, coreChange = false, rework = {}, workVersion, planVersion} = request;
  let {workTier} = request;
  for (const name of ['development', 'methodKnown', 'acceptanceKnown', 'testingRequired', 'prRequired', 'coreChange']) {
    assert(request[name] === undefined || typeof request[name] === 'boolean', name + ' must be boolean');
  }
  assert(['plan', 'execution'].includes(mode), 'mode must be plan or execution');
  if (workSize !== undefined) {
    assert(Object.hasOwn(workflow.workSize, workSize), 'Unknown workSize');
    assert(workTier === undefined || workTier === workflow.workSize[workSize], 'workSize and workTier conflict');
    workTier = workflow.workSize[workSize];
  }
  if (workTier !== undefined) {
    assert(Object.values(workflow.workSize).includes(workTier), 'Unknown legacy workTier');
  }
  distinctStrings(unresolvedDecisions, 'unresolvedDecisions');
  distinctStrings(requiredChecks, 'requiredChecks');
  assert(object(rework), 'rework must be an object');
  assert(workVersion === undefined || nonEmpty(workVersion), 'workVersion must be a non-empty string');
  assert(planVersion === undefined || nonEmpty(planVersion), 'planVersion must be a non-empty string');
  if (request.runId !== undefined) {
    assert(nonEmpty(request.runId) && request.runId.length <= 256, 'runId must be a non-empty string of at most 256 characters');
    distinctStrings(request.taskStages, 'taskStages');
  } else {
    assert(request.taskStages === undefined, 'taskStages requires a runId');
  }

  assert(!coreChange || development, 'A Core change must be classified as development');
  const gates = development ? [...workflow.development] :
    (request.recordable || testingRequired || requiredChecks.length ? ['integration'] : []);
  const formalPlan = mode === 'plan' || gates.includes('plan') || (development && !(methodKnown && acceptanceKnown));
  if (formalPlan && !gates.includes('plan')) gates.unshift('plan');
  if ((testingRequired || requiredChecks.length) && !gates.includes('test')) {
    gates.splice(gates.indexOf('integration'), 0, 'test_plan', 'test');
  }
  if (requiredChecks.length) gates.splice(gates.indexOf('test') + 1, 0, 'project_checks');
  if (coreChange) gates.push('commit', 'push');
  if (prRequired) gates.push('pr');
  if (development && mode === 'execution' && !prRequired) {
    assert(nonEmpty(prNotApplicableReason), 'A skipped PR requires prNotApplicableReason');
  }

  const {planRounds = 0, implementationRounds = 0, remainingBlocker = false,
    repeatedWithoutEvidence = false, blocking = true} = rework;
  for (const count of [planRounds, implementationRounds]) {
    assert(Number.isInteger(count) && count >= 0, 'Rework rounds must be nonnegative integers');
  }
  for (const value of [remainingBlocker, repeatedWithoutEvidence, blocking]) {
    assert(typeof value === 'boolean', 'Rework flags must be boolean');
  }
  const {planLimit, implementationLimit} = workflow.rework;
  const stopRework = remainingBlocker && (repeatedWithoutEvidence ||
    (rework.stage === 'plan' && planRounds >= planLimit) ||
    (rework.stage === 'implementation' && implementationRounds >= implementationLimit));
  const waiting = unresolvedDecisions.length > 0;
  const plannerGate = waiting ? 'NEED_INFO' : formalPlan ? 'READY_REQUIRED' : 'PLANNER_PASS';
  const activeGates = mode === 'plan' ? [...workflow.planOnly] : gates;
  if (request.runId !== undefined) {
    assert(request.taskStages.every(id => activeGates.includes(id) && !['Main', 'User'].includes(workflow.steps[id]?.role)),
      'taskStages must identify active delegated stages');
  }
  return {
    request,
    mode,
    ...(request.runId !== undefined && {runId: request.runId, runSchemaVersion: runState.schemaVersion,
      planVersion: planVersion ?? null, workVersion: workVersion ?? null}),
    workTier: workTier ?? null,
    plannerGate,
    unresolvedDecisions,
    gates: activeGates.map(id => ({id, ...workflow.steps[id], ...(id === 'project_checks' ? {checks: requiredChecks} : {})})),
    // Development execution is authorized by stage() using approval evidence.
    executionAllowed: mode === 'execution' && !activeGates.includes('approval') && !waiting && !stopRework,
    stopRework,
    workOutcome: stopRework ? (blocking ? 'BLOCKED' : 'PARTIAL') : null,
    ticketRequired: mode === 'execution' && (request.recordable ?? development),
    prNotApplicableReason: prRequired ? null : prNotApplicableReason ?? null,
  };
}

function plan(request) {
  const result = buildPlan(request);
  if (result.runId) return runState.withRun(result.runId, directory => {
    runState.activate(directory, result);
    return {...result, runRevision: runState.fingerprint(directory)};
  });
  return result;
}

function evaluateCompletion({request, plan: priorPlan, evidence = {}, recording = {}} = {}, {workOnly = false, directory} = {}) {
  assert((request !== undefined) !== (priorPlan !== undefined), 'Provide exactly one plan or request');
  assert(object(evidence) && object(recording), 'evidence and recording must be objects');
  const result = buildPlan(request ?? priorPlan.request);
  if (result.runId) runState.verify(directory, result);
  const planRequest = result.request;
  const unfinished = [];
  const accepted = new Map();
  const developmentActors = new Set();
  const evidenceRows = id => {
    const rows = evidence[id] ?? [];
    assert(Array.isArray(rows), 'Evidence for ' + id + ' must be an array');
    return rows;
  };
  const seenEvents = new Set();
  const validate = gates => {
    const active = new Set(gates.map(gate => gate.id));
    for (const gate of gates) {
      const expectedVersion = gate.version === 'plan' ? planRequest.planVersion :
        gate.version === 'work' ? planRequest.workVersion : undefined;
      const separateRole = planRequest.development !== false &&
        workflow.development.includes(gate.id) && !['Main', 'User'].includes(gate.role);
      const dependentActors = separateRole ? developmentActors :
        new Set((accepted.get(gate.independentOf) ?? []).map(row => row.actor));
      const prerequisites = (gate.prerequisites ?? []).filter(id => active.has(id));
      const predecessorsPassed = prerequisites.every(id => accepted.has(id));
      const precedingEvents = prerequisites.flatMap(id => (accepted.get(id) ?? []).map(row => row.eventId));
      const tracked = planRequest.taskStages?.includes(gate.id);
      const pilot = result.runId && parallelPolicy.roles[gate.role]?.enabled && parallelPolicy.roles[gate.role].stage === gate.id;
      const manifest = tracked && nonEmpty(expectedVersion) ? runState.manifest(directory, gate.id, expectedVersion) : null;
      const attempts = new Map((manifest?.taskIds ?? []).map(taskId =>
        [taskId, runState.attempts(directory, gate.id, expectedVersion, taskId)]));
      assert([...attempts.values()].every(history => history.every(receipt => receipt.role === gate.role)),
        'Task receipts require the stage role');
      const successes = new Map();
      const holds = new Map();
      for (const row of evidenceRows(gate.id)) {
        assert(object(row) && nonEmpty(row.eventId), 'Evidence for ' + gate.id + ' requires an eventId');
        const initialEvent = !seenEvents.has(row.eventId);
        seenEvents.add(row.eventId);
        if (!initialEvent || !tracked && (row.taskId !== undefined || row.attempt !== undefined)) continue;
        const currentVersion = !gate.version || (nonEmpty(expectedVersion) && row.version === expectedVersion);
        const key = gate.checks ? row.check : tracked ? row.taskId : row.actor;
        if (tracked) {
          const history = attempts.get(row.taskId);
          const receipt = history?.find(item => item.attempt === row.attempt);
          if (!currentVersion || !nonEmpty(row.proof) || !receipt || receipt.agentId !== row.actor ||
            receipt.receiptId !== row.receiptId) continue;
          if (row.status === 'pass' && history.at(-1).attempt !== row.attempt) continue;
          if (['blocked', 'fail'].includes(row.status) && history.at(-1).attempt !== row.attempt &&
            successes.has(row.taskId)) continue;
        }
        if (row.status === 'blocked' || row.status === 'fail') {
          if (!currentVersion && expectedVersion !== undefined && row.version != null) continue;
          holds.set(row.eventId, row);
          successes.delete(key);
          continue;
        }
        if (!currentVersion || row.status !== 'pass' || !initialEvent || !nonEmpty(row.proof) || !predecessorsPassed) continue;
        if (gate.id === 'report' && !verifiedReport({workspace, ticket: recording.ticket, reportPath: recording.reportPath})) continue;
        if ((gate.minimum && !nonEmpty(row.actor)) || dependentActors.has(row.actor)) continue;
        if (gate.checks && !gate.checks.includes(row.check)) continue;
        if (gate.id === 'approval' && (row.actor !== 'User' || result.unresolvedDecisions.length)) continue;
        if (gate.id === 'pr' && ((!nonEmpty(row.url) && !nonEmpty(row.prId)) ||
          !nonEmpty(row.sourceBranch) || !nonEmpty(row.targetBranch))) continue;

        const {after = [], resolves = []} = row;
        distinctStrings(after, 'Evidence after');
        distinctStrings(resolves, 'Evidence resolves');
        if (!precedingEvents.every(id => after.includes(id))) continue;
        if (!resolves.every(id => holds.has(id) && (!gate.checks || holds.get(id).check === row.check) &&
          (!tracked || holds.get(id).taskId === row.taskId))) continue;
        for (const id of resolves) holds.delete(id);
        successes.set(key, row);
      }

      const dependencyPassed = gate.independentOf === undefined || accepted.has(gate.independentOf);
      const passed = dependencyPassed && predecessorsPassed && holds.size === 0 && (tracked
        ? manifest && manifest.taskIds.every(taskId => successes.has(taskId))
        : gate.checks ? gate.checks.every(check => successes.has(check)) :
          pilot ? successes.size === gate.minimum : successes.size >= gate.minimum);
      if (passed) {
        accepted.set(gate.id, [...successes.values()]);
        if (separateRole) for (const row of successes.values()) developmentActors.add(row.actor);
      }
      else unfinished.push({step: gate.id, reason: [...holds.values()].some(row => row.status === 'blocked') ? 'blocked' :
        holds.size ? 'failed' : 'missing_or_stale_evidence'});
    }
  };
  if (result.unresolvedDecisions.length) unfinished.push({step: 'planner_gate', reason: 'blocked'});
  if (result.stopRework) unfinished.push({step: 'rework', reason: result.workOutcome === 'BLOCKED' ? 'blocked' : 'failed'});
  validate(result.gates);

  const work_status = unfinished.some(step => step.reason === 'blocked') ? 'BLOCKED' :
    unfinished.length ? 'PARTIAL' : 'COMPLETED';
  const configuredWorkspace = settings(planRequest.settings).workspace;
  const workspace = nonEmpty(configuredWorkspace) ? configuredWorkspace : recording.workspace;
  const recordingApplicable = !workOnly && result.mode === 'execution' && result.ticketRequired && nonEmpty(workspace);
  const beforeRecording = unfinished.length;
  if (recordingApplicable) {
    validate(workflow.recording.filter(id => id !== 'decision' || recording.decisionRequired === true)
      .map(id => ({id, ...workflow.steps[id]})));
  }
  const recordingPending = unfinished.slice(beforeRecording);
  const recording_status = !recordingApplicable ? 'NOT_APPLICABLE' :
    recordingPending.some(step => step.reason === 'blocked') ? 'BLOCKED' :
      recordingPending.length ? 'PARTIAL' : 'COMPLETED';
  const status = work_status === 'BLOCKED' || recording_status === 'BLOCKED' ? 'BLOCKED' :
    work_status === 'PARTIAL' || recording_status === 'PARTIAL' ? 'PARTIAL' : 'COMPLETED';
  const recordingReceipt = recording_status === 'COMPLETED'
    ? {workspace, ticket: recording.ticket, reportPath: recording.reportPath}
    : null;
  return {outcome: {work_status, recording_status, status, unfinished, recordingPending, ...(recordingReceipt && {recordingReceipt})}, accepted};
}


function complete(input) {
  const request = input?.request ?? input?.plan?.request;
  const priorPlan = input?.plan;
  if (priorPlan && (priorPlan.runId !== undefined || priorPlan.runSchemaVersion !== undefined ||
    priorPlan.request?.runId !== undefined)) {
    assert(priorPlan.runSchemaVersion === runState.schemaVersion && nonEmpty(priorPlan.runId) &&
      priorPlan.runId === priorPlan.request?.runId && priorPlan.planVersion === (priorPlan.request.planVersion ?? null) &&
      priorPlan.workVersion === (priorPlan.request.workVersion ?? null), 'Plan run markers conflict with the request');
  }
  if (request?.runId !== undefined) return runState.withRun(request.runId, directory => {
    const outcome = evaluateCompletion(input, {directory}).outcome;
    return {...outcome, runId: request.runId, runSchemaVersion: runState.schemaVersion,
      planVersion: request.planVersion ?? null, workVersion: request.workVersion ?? null,
      runRevision: runState.fingerprint(directory)};
  });
  return evaluateCompletion(input).outcome;
}

function stage({id, request, evidence = {}, assignments, action, tasks, assignment} = {}) {
  const result = buildPlan(request);
  const evaluate = directory => {
    if (result.runId) runState.verify(directory, result);
    const gate = result.gates.find(step => step.id === id);
    assert(gate, 'Stage is not active for this request');
    const active = new Set(result.gates.map(step => step.id));
    const {outcome: prior, accepted} = evaluateCompletion({request, evidence}, {workOnly: true, directory});
    const blockers = new Set(prior.unfinished.map(step => step.step));
    const pending = (gate.prerequisites ?? []).filter(step => active.has(step) && blockers.has(step));
    if (result.stopRework) pending.push('rework');
    if (result.unresolvedDecisions.length && !['investigation', 'plan'].includes(id)) pending.push('planner_gate');
    const previouslyAssigned = new Set(result.gates
      .slice(0, result.gates.indexOf(gate))
      .filter(step => workflow.development.includes(step.id) && !['Main', 'User'].includes(step.role))
      .flatMap(step => (accepted.get(step.id) ?? []).map(row => row.actor)));
    const tracked = request.taskStages?.includes(id);
    const version = gate.version === 'plan' ? request.planVersion : gate.version === 'work' ? request.workVersion : undefined;
    const reply = extra => ({stage: id, ...(result.runId && {runId: result.runId, runSchemaVersion: result.runSchemaVersion}),
      executionAllowed: pending.length === 0, status: pending.length ? 'BLOCKED' : 'READY', pending, ...extra});
    const validAssignment = candidate => {
      assert(object(candidate) && candidate.role === gate.role && /^T[1-5]$/.test(candidate.tier) && nonEmpty(candidate.model),
        'Assignment requires the stage role, tier and model');
      const receipt = candidate.receipt;
      return object(receipt) && receipt.stage === id && receipt.role === candidate.role && receipt.model === candidate.model &&
        nonEmpty(receipt.agentId) && !previouslyAssigned.has(receipt.agentId) &&
        (!tracked || nonEmpty(receipt.receiptId) && receipt.receiptId.length <= 256);
    };
    if (tracked) {
      assert(nonEmpty(version), 'A registered stage requires its current version');
      let manifest = runState.manifest(directory, id, version);
      if (action === 'register') {
        assert(assignments === undefined && assignment === undefined && Array.isArray(tasks) && tasks.length >= gate.minimum &&
          tasks.every(task => object(task) && Object.keys(task).length === 1 && nonEmpty(task.taskId) && task.taskId.length <= 256),
        'Stage registration requires the complete list of taskId objects');
        const taskIds = tasks.map(task => task.taskId).sort();
        distinctStrings(taskIds, 'taskIds');
        if (!pending.length) manifest = runState.register(directory, id, version, taskIds);
        return reply({version, tasks: taskIds.map(taskId => ({taskId}))});
      }
      assert(tasks === undefined, 'tasks are only accepted when registering a stage');
      assert(manifest, 'Stage tasks must be registered before assignment');
      if (action === 'receipt') {
        assert(assignments === undefined && object(assignment) && manifest.taskIds.includes(assignment.taskId),
          'Receipt must identify a registered task');
        const history = runState.attempts(directory, id, version, assignment.taskId);
        assert(Number.isInteger(assignment.attempt) && assignment.attempt >= Math.max(1, history.length),
          'Only the current attempt or the next attempt may be registered');
        if (!validAssignment(assignment)) pending.push(gate.role);
        if (!pending.length) runState.receipt(directory, id, version, assignment);
        return reply({version, taskId: assignment.taskId, attempt: assignment.attempt});
      }
      assert(action === undefined, 'Unknown stage action');
      if (assignments !== undefined) {
        assert(Array.isArray(assignments), 'assignments must be an array');
        const ids = new Set();
        for (const candidate of assignments) {
          assert(object(candidate) && manifest.taskIds.includes(candidate.taskId) && !ids.has(candidate.taskId),
            'Assignments must identify distinct registered tasks');
          ids.add(candidate.taskId);
          const current = runState.attempts(directory, id, version, candidate.taskId).at(-1);
          if (!validAssignment(candidate) || !current || current.attempt !== candidate.attempt ||
            current.agentId !== candidate.receipt.agentId || current.receiptId !== candidate.receipt.receiptId || current.role !== candidate.role ||
            current.tier !== candidate.tier || current.model !== candidate.model ||
            current.assignmentId !== candidate.assignmentId) pending.push(candidate.taskId);
        }
      }
      for (const taskId of manifest.taskIds) {
        const current = runState.attempts(directory, id, version, taskId).at(-1);
        if (!current || previouslyAssigned.has(current.agentId)) pending.push(taskId);
      }
      return reply({version, tasks: manifest.taskIds.map(taskId => ({taskId}))});
    }
    assert(action === undefined && tasks === undefined && assignment === undefined, 'Stage actions require a declared task stage');
    if (!['Main', 'User'].includes(gate.role)) {
      const pilot = result.runId && parallelPolicy.roles[gate.role]?.enabled && parallelPolicy.roles[gate.role].stage === id;
      assert(Array.isArray(assignments) && (pilot ? assignments.length === gate.minimum : assignments.length >= gate.minimum),
        pilot ? 'Untracked stages require a single assignment' : 'Stage requires an assignment');
      const agentIds = new Set();
      for (const candidate of assignments) {
        if (!validAssignment(candidate) || agentIds.has(candidate.receipt.agentId)) pending.push(gate.role);
        else agentIds.add(candidate.receipt.agentId);
      }
    }
    return reply({});
  };
  return result.runId ? runState.withRun(result.runId, evaluate) : evaluate();
}
module.exports = {settings, skills, plan, complete, stage};

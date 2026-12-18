'use strict';

const path = require('node:path');
const policy = require('../../config/parallel-policy.json');
const {select} = require('./select.cjs');
const {taskName} = require('../spawn-task-selection.cjs');
const {assert, nonEmpty, object} = require('./input.cjs');

const unique = values => Array.isArray(values) && values.every(nonEmpty) && new Set(values).size === values.length;
const names = {Explorer: 'explorer', TestExecutor: 'test-executor'};
const modelFields = ['taskType', 'similarTaskType', 'compositeReason', 'risk', 'userOverride', 'promotion'];

function claimKey(claim) {
  if (!object(claim) || !['path', 'resource'].includes(claim.kind) || !nonEmpty(claim.id) ||
      !['read', 'exclusive'].includes(claim.mode) || !nonEmpty(claim.evidence)) return null;
  let id = claim.id.trim();
  if (claim.kind === 'path') {
    id = id.replace(/\\/g, '/');
    if ((!id.startsWith('/') && !/^[a-z]:\//i.test(id)) || /[*?\[\]]/.test(id)) return null;
    id = path.posix.normalize(id).replace(/\/$/, '') || '/';
  }
  return {kind: claim.kind, id: id.toLowerCase(), mode: claim.mode};
}

function claimsOf(task) {
  if (!object(task) || !Array.isArray(task.claims) || !task.claims.length) return null;
  const claims = task.claims.map(claimKey);
  if (claims.some(claim => !claim)) return null;
  const keys = claims.map(claim => JSON.stringify([claim.kind, claim.id]));
  return new Set(keys).size === keys.length ? claims : null;
}

function overlaps(a, b) {
  if (a.kind !== b.kind) return false;
  if (a.kind === 'resource') return a.id === b.id;
  return a.id === b.id || a.id === '/' || b.id === '/' ||
    a.id.startsWith(b.id + '/') || b.id.startsWith(a.id + '/');
}

function conflict(a, b) {
  return a.some(left => b.some(right => overlaps(left, right) &&
    (left.mode === 'exclusive' || right.mode === 'exclusive')));
}

function covers(taskClaim, caseClaim) {
  return taskClaim.kind === caseClaim.kind && overlaps(taskClaim, caseClaim) &&
    (taskClaim.kind === 'resource' || taskClaim.id === '/' || caseClaim.id === taskClaim.id ||
      caseClaim.id.startsWith(taskClaim.id + '/')) &&
    (caseClaim.mode === 'read' || taskClaim.mode === 'exclusive');
}

function testPlanValid(plan, version, tasks) {
  if (!object(plan) || !nonEmpty(plan.id) || !nonEmpty(plan.version) || plan.workVersion !== version ||
      plan.approvalVersion !== plan.version || !nonEmpty(plan.approvalEvidence) || !nonEmpty(plan.reviewEvidence) ||
      !unique(plan.order) || !plan.order.length || !Array.isArray(plan.cases) ||
      !Array.isArray(plan.parallelGroups) || !Array.isArray(plan.repetitions)) return false;
  if (!plan.cases.every(item => object(item) && nonEmpty(item.id) && nonEmpty(item.isolationEvidence) &&
      claimsOf(item)) || !unique(plan.cases.map(item => item.id)) ||
      plan.cases.length !== plan.order.length || !plan.order.every(id => plan.cases.some(item => item.id === id))) return false;
  const assigned = tasks.flatMap(task => Array.isArray(task.caseIds) ? task.caseIds : []);
  if (!tasks.every(task => unique(task.caseIds) && task.caseIds.length) || !unique(assigned) ||
      assigned.length !== plan.order.length || !plan.order.every(id => assigned.includes(id))) return false;
  if (!tasks.every(task => {
    const claims = claimsOf(task);
    return claims && task.caseIds.every((id, i, ids) =>
      (i === 0 || plan.order.indexOf(ids[i - 1]) < plan.order.indexOf(id)) &&
      claimsOf(plan.cases.find(item => item.id === id)).every(c => claims.some(t => covers(t, c))));
  })) return false;
  const validGroup = group => object(group) && nonEmpty(group.id) && nonEmpty(group.evidence) &&
    unique(group.caseIds) && group.caseIds.length >= 2 && group.caseIds.every(id => plan.order.includes(id));
  return plan.parallelGroups.every(validGroup) && unique(plan.parallelGroups.map(group => group.id)) &&
    unique(plan.parallelGroups.flatMap(group => group.caseIds)) &&
    plan.repetitions.every(validGroup) && unique(plan.repetitions.map(group => group.id));
}

function repeatAllowed(a, b, stage, plan) {
  const x = a.repeat;
  const y = b.repeat;
  if (!object(x) || !object(y) || x.kind !== y.kind || x.group !== y.group ||
      !nonEmpty(x.group) || !nonEmpty(x.evidence) || !nonEmpty(y.evidence)) return false;
  if (stage === 'investigation' && x.kind === 'corroboration') {
    return [...claimsOf(a), ...claimsOf(b)].every(claim => claim.mode === 'read');
  }
  if (stage !== 'test' || x.kind !== 'planned_repetition') return false;
  return plan.repetitions.some(group => group.id === x.group &&
    [...a.caseIds, ...b.caseIds].every(id => group.caseIds.includes(id)));
}

function parallelTestCases(a, b, plan) {
  return plan.parallelGroups.some(group => [...a.caseIds, ...b.caseIds].every(id => group.caseIds.includes(id)));
}

function hardRequirements(requirements) {
  if (requirements === undefined) return false;
  if (!object(requirements)) return true;
  const allowed = ['capabilities', 'tools', 'modalities', 'contextTokens', 'risk', 'verification', 'preferences',
    'project', 'environment', 'maxCost', 'maxLatencyMs'];
  if (Object.keys(requirements).some(key => !allowed.includes(key))) return true;
  return (requirements.tools?.length > 0 || requirements.modalities?.length > 0 ||
    requirements.contextTokens > 0 || requirements.maxCost != null || requirements.maxLatencyMs != null ||
    object(requirements.capabilities) && Object.values(requirements.capabilities).some(value => value?.minimum > 0));
}

function hostAssignment(host, task, selection) {
  const request = task.model.request;
  const pin = selection.routingDecision?.mode === 'adaptive' ? selection.routingDecision.id : null;
  const metadata = pin ? {routingDecision: pin} :
    Object.fromEntries(modelFields.filter(key => request[key] !== undefined).map(key => [key, request[key]]));
  const name = taskName(task.taskNameBase, metadata);
  const role = 'office-' + names[task.role];
  const {model, reasoning_effort} = selection.selected;
  if (host === 'codex') return {task_name: name, agent_type: role, model, reasoning_effort, fork_turns: 'none'};
  const promptFirstLine = 'AI Office task: ' + name;
  if (host === 'claude') return {subagent_type: role, model, effort: reasoning_effort, promptFirstLine};
  return {TypeName: role + '-' + model, promptFirstLine};
}

function profileOf(value, host) {
  if (!object(value) || !nonEmpty(value.model) ||
      host !== 'antigravity' && !nonEmpty(value.reasoning_effort)) return null;
  return {model: value.model, ...(host !== 'antigravity' && {reasoning_effort: value.reasoning_effort})};
}

function parallel(input = {}) {
  assert(object(input) && input.schemaVersion === 1 && nonEmpty(input.runId) && nonEmpty(input.version) &&
    nonEmpty(input.stage) && nonEmpty(input.host) && Array.isArray(input.tasks),
  'Parallel input requires schemaVersion 1, runId, version, stage, host and tasks');
  const tasks = [...input.tasks];
  assert(tasks.every(task => object(task) && nonEmpty(task.taskId)) && unique(tasks.map(task => task.taskId)),
    'Each required task needs a distinct stable taskId');
  tasks.sort((a, b) => a.taskId < b.taskId ? -1 : a.taskId > b.taskId ? 1 : 0);
  const known = new Map(tasks.map(task => [task.taskId, task]));
  const running = tasks.filter(task => task.state === 'running');
  const completed = tasks.filter(task => task.state === 'completed');
  const queued = [];
  const active = [];
  const fallback = !policy.hosts.includes(input.host) ? 'host_not_enabled' :
    !['investigation', 'test'].includes(input.stage) ? 'stage_not_enabled' : null;
  if (fallback || !tasks.some(task => policy.roles[task.role]?.enabled &&
      policy.roles[task.role].stage === input.stage)) {
    return {schemaVersion: 1, runId: input.runId, stage: input.stage, version: input.version,
      status: 'QUEUED', mode: 'existing_route', explanation: fallback ?? 'role_not_enabled_for_stage',
      active, queued: tasks.filter(task => !['running', 'completed'].includes(task.state))
        .map(task => ({taskId: task.taskId, reasons: [fallback ?? 'role_not_enabled_for_stage']})),
      running: running.map(task => ({taskId: task.taskId})),
      completed: completed.map(task => ({taskId: task.taskId, status: task.result?.status ?? null}))};
  }
  const allReasons = [];
  if (!policy.hosts.includes(input.host)) allReasons.push('host_not_enabled');
  if (!['investigation', 'test'].includes(input.stage)) allReasons.push('stage_not_enabled');
  const authorization = input.authorization;
  if (!object(authorization) || authorization.version !== input.version || !nonEmpty(authorization.evidence) ||
      !nonEmpty(authorization.prerequisitesEvidence) || authorization.noOtherStageActive !== true) {
    allReasons.push('stage_authorization_unverified');
  }
  if (!object(input.slots) || !Number.isSafeInteger(input.slots.available) || input.slots.available < 0 ||
      !nonEmpty(input.slots.evidence)) allReasons.push('slots_unverified');
  if (running.length > policy.maxActiveWorkers || running.some(task => !claimsOf(task) ||
      !object(task.observation) || task.observation.version !== input.version || !nonEmpty(task.observation.evidence))) {
    allReasons.push('running_work_unverified');
  }
  if (completed.some(task => !object(task.result) || task.result.version !== input.version ||
      !['pass', 'fail', 'blocked', 'needs_review'].includes(task.result.status) || !nonEmpty(task.result.evidence))) {
    allReasons.push('completed_work_unverified');
  }
  if (input.stage === 'test' && !testPlanValid(input.testPlan, input.version, tasks)) {
    allReasons.push('test_plan_or_isolation_unverified');
  }
  const purpose = input.purpose ?? 'speed';
  if (!['speed', 'required_validation'].includes(purpose) ||
      purpose === 'required_validation' && !nonEmpty(input.purposeEvidence)) allReasons.push('purpose_unverified');
  let serialReason = null;
  if (input.estimate !== undefined && purpose === 'speed') {
    const estimate = input.estimate;
    const values = ['serialSeconds', 'parallelExecutionSeconds', 'preparationSeconds', 'integrationSeconds'];
    if (!object(estimate) || !nonEmpty(estimate.evidence) ||
        values.some(key => !Number.isFinite(estimate[key]) || estimate[key] < 0) || estimate.serialSeconds === 0) {
      serialReason = 'estimate_unverified';
    } else {
      const savings = estimate.serialSeconds - estimate.parallelExecutionSeconds -
        estimate.preparationSeconds - estimate.integrationSeconds;
      if (savings < 60 || savings / estimate.serialSeconds < 0.2) serialReason = 'parallel_savings_below_threshold';
    }
  }
  const modelPolicy = input.modelPolicy ?? {mode: 'same_preferred'};
  const mode = modelPolicy?.mode;
  if (!object(modelPolicy) || !['same_required', 'same_preferred', 'per_task', 'independent'].includes(mode) ||
      ['same_required', 'independent'].includes(mode) && !nonEmpty(modelPolicy.evidence) ||
      modelPolicy.profile !== undefined && !profileOf(modelPolicy.profile, input.host)) {
    allReasons.push('model_policy_unverified');
  }
  const selections = new Map();
  let requiredProfile = modelPolicy?.profile && profileOf(modelPolicy.profile, input.host);
  if (!allReasons.length && ['same_required', 'independent'].includes(mode)) {
    const members = tasks.filter(task => policy.roles[task.role]?.enabled && policy.roles[task.role].stage === input.stage);
    const options = [];
    try {
      for (const task of members) {
        if (['running', 'completed'].includes(task.state)) {
          const observation = task.modelObservation;
          const profile = profileOf(observation, input.host);
          if (!profile || observation.version !== input.version || !nonEmpty(observation.evidence)) throw new Error('observation');
          options.push([profile]);
          continue;
        }
        if (!object(task.model) || !object(task.model.request) || task.model.request.taskType !== task.workType ||
            task.model.request.nativeRouting && task.model.request.nativeRouting.role !== task.role) throw new Error('request');
        const selection = selections.get(task.taskId) ?? select({...task.model, host: input.host});
        if (!selection.selected || hardRequirements(task.model.request.requirements) &&
            selection.routingDecision?.mode !== 'adaptive') throw new Error('selection');
        selections.set(task.taskId, selection);
        const fixed = task.model.exception || selection.routingDecision?.mode === 'adaptive' || selection.routingDecision?.id;
        const candidates = fixed ? [selection.selected] : selection.candidates;
        options.push(candidates.map(candidate => profileOf(candidate, input.host)).filter(Boolean));
      }
      if (mode === 'same_required') {
        const key = value => JSON.stringify(value);
        const common = options[0]?.find(profile => (!requiredProfile || key(profile) === key(requiredProfile)) &&
          options.every(values => values.some(value => key(value) === key(profile))));
        if (!common) throw new Error('common');
        requiredProfile = common;
        for (const task of members.filter(item => selections.has(item.taskId))) {
          let selection = selections.get(task.taskId);
          if (key(profileOf(selection.selected, input.host)) !== key(common)) {
            const candidate = selection.candidates.find(value => key(profileOf(value, input.host)) === key(common));
            selection = select({...task.model, host: input.host, exception: {
              model: candidate.model, reasoning_effort: candidate.reasoning_effort,
              reason: 'Common eligible profile for required comparison', evidence: modelPolicy.evidence,
            }});
            if (!selection.selected || key(profileOf(selection.selected, input.host)) !== key(common)) throw new Error('selection');
            selections.set(task.taskId, selection);
          }
        }
      } else if (new Set(options.map(values => values[0]?.model)).size !== options.length ||
          options.some(values => !values[0])) throw new Error('independence');
    } catch {
      allReasons.push(mode === 'same_required' ? 'same_required_profile_unavailable' : 'independent_model_unverified');
    }
  }
  const workerLimit = serialReason ? 1 : policy.maxActiveWorkers;
  const available = allReasons.includes('slots_unverified') ? 0 : Math.min(input.slots.available,
    Math.max(0, workerLimit - running.length));

  for (const task of tasks.filter(item => !['running', 'completed'].includes(item.state))) {
    const definition = policy.roles[task.role];
    if (!definition?.enabled || definition.stage !== input.stage) {
      queued.push({taskId: task.taskId, reasons: ['role_not_enabled_for_stage']});
      continue;
    }
    const reasons = [...allReasons];
    if (task.state !== 'queued') reasons.push('task_state_unverified');
    if (!definition?.kinds.includes(task.workType)) reasons.push('work_type_not_enabled_for_role');
    if (task.eligible !== true || !nonEmpty(task.eligibilityEvidence)) reasons.push('eligibility_unverified');
    if (!nonEmpty(task.operation) || !nonEmpty(task.input) || !nonEmpty(task.scopeEvidence)) reasons.push('scope_unverified');
    const claims = claimsOf(task);
    if (!claims || task.role === 'Explorer' && claims.some(claim => claim.mode !== 'read')) reasons.push('claims_unverified');
    if (!unique(task.dependsOn) || task.dependsOn.some(id => !known.has(id) || id === task.taskId)) {
      reasons.push('dependencies_unverified');
    } else if (task.dependsOn.some(id => known.get(id).state !== 'completed' || known.get(id).result?.status !== 'pass')) {
      reasons.push('dependencies_pending');
    }
    if (!object(task.model) || !object(task.model.request) || task.model.request.taskType !== task.workType ||
        task.model.request.taskTypes !== undefined || !nonEmpty(task.taskNameBase) ||
        task.model.request.nativeRouting && task.model.request.nativeRouting.role !== task.role) {
      reasons.push('model_request_unverified');
    }
    if (!reasons.length) {
      const earlierDuplicates = tasks.filter(other => other !== task &&
        (['running', 'completed'].includes(other.state) || other.taskId < task.taskId) &&
        other.operation === task.operation && other.input === task.input);
      if (earlierDuplicates.some(other => !claimsOf(other) || !repeatAllowed(task, other, input.stage, input.testPlan))) {
        reasons.push('duplicate_action');
      }
      if (input.stage === 'test') {
        const plan = input.testPlan;
        const pendingPrior = tasks.some(other => other !== task && other.caseIds.some(prior =>
          task.caseIds.some(id => plan.order.indexOf(prior) < plan.order.indexOf(id)) &&
          !parallelTestCases(task, other, plan) &&
          (other.state !== 'completed' || other.result.status !== 'pass')));
        if (pendingPrior) reasons.push('test_order_pending');
      }
    }
    if (!reasons.length && [...running, ...active.map(item => known.get(item.taskId))].some(other =>
      conflict(claims, claimsOf(other)))) reasons.push('resource_conflict');
    if (!reasons.length && active.length >= available) reasons.push(serialReason && running.length + active.length >= 1
      ? serialReason : 'slots_unavailable');
    if (!reasons.length) {
      try {
        const selection = selections.get(task.taskId) ?? select({...task.model, host: input.host});
        if (!selection.selected) reasons.push('model_unavailable');
        else if (hardRequirements(task.model.request.requirements) &&
          selection.routingDecision?.mode !== 'adaptive') reasons.push('model_requirements_unverified');
        else active.push({taskId: task.taskId, role: task.role, selection,
          hostArguments: hostAssignment(input.host, task, selection)});
      } catch (error) {
        reasons.push('model_selection_error: ' + error.message);
      }
    }
    if (reasons.length) queued.push({taskId: task.taskId, reasons: [...new Set(reasons)]});
  }
  const profiles = tasks.flatMap(task => {
    const selected = active.find(item => item.taskId === task.taskId)?.selection.selected;
    const observation = ['running', 'completed'].includes(task.state) && task.modelObservation?.version === input.version &&
      nonEmpty(task.modelObservation?.evidence) ? task.modelObservation : null;
    const profile = profileOf(selected ?? observation, input.host);
    return profile ? [{taskId: task.taskId, ...profile}] : [];
  });
  const mixed = new Set(profiles.map(({taskId, ...profile}) => JSON.stringify(profile))).size > 1;
  return {schemaVersion: 1, runId: input.runId, stage: input.stage, version: input.version,
    status: active.length ? 'SELECTED' : 'QUEUED', mode: serialReason ? 'serial' : 'parallel',
    explanation: serialReason ?? 'independent_work',
    modelPolicy: {mode, ...(requiredProfile && {profile: requiredProfile}), profiles,
      mixed: mixed ? true : profiles.length === tasks.length ? false : null},
    active, queued,
    running: running.map(task => ({taskId: task.taskId})),
    completed: completed.map(task => ({taskId: task.taskId, status: task.result?.status ?? null}))};
}

module.exports = {parallel};

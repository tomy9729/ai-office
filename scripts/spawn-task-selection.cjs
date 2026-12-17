'use strict';

const token = /^[a-z0-9]+(?:_[a-z0-9]+)*$/;
const fields = {
  taskType: token,
  routingDecision: /^[a-f0-9]{64}$/,
  taskTypes: [token],
  similarTaskType: token,
  compositeReason: token,
  risk: { taskType: token, evidence: token },
  userOverride: { tier: /^T[1-5]$/, model: /^[a-z0-9][a-z0-9.-]*$/, reasoning_effort: token, evidence: token },
  promotion: { previousTaskType: token, previousTier: /^T[1-5]$/, tier: /^T[1-5]$/, reason: token, evidence: token, reusedResult: Boolean },
};

function checkFields(value, schema) {
  if (schema instanceof RegExp) return typeof value === 'string' && schema.test(value);
  if (schema === Boolean) return typeof value === 'boolean';
  if (Array.isArray(schema)) return Array.isArray(value) && value.every(item => checkFields(item, schema[0]));
  return value !== null && typeof value === 'object' && !Array.isArray(value) &&
    Object.entries(value).every(([key, item]) => Object.hasOwn(schema, key) && checkFields(item, schema[key]));
}

function taskName(base, request) {
  if (typeof base !== 'string' || !token.test(base) || !checkFields(request, fields)) {
    throw new Error('Use a snake_case task name and only policy fields with non-sensitive identifiers in selection metadata.');
  }
  if (Object.keys(request).length === 1 && request.taskType) return base + '__ao_' + request.taskType;
  if (Object.keys(request).length === 1 && request.routingDecision) return base + '__aor_' + request.routingDecision;
  return base + '__aox_' + Buffer.from(JSON.stringify(request), 'utf8').toString('hex');
}

function selectionFromTaskName(name) {
  const match = typeof name === 'string' && /^([a-z0-9]+(?:_[a-z0-9]+)*)__(ao|aox|aor)_([a-z0-9_]+)$/.exec(name);
  if (!match) throw new Error('Set task_name to <base>__ao_<task_type> or use the task-name command for an exception.');
  const [, base, format, suffix] = match;
  if (format === 'ao' && token.test(suffix)) return { taskType: suffix };
  if (format === 'aor' && fields.routingDecision.test(suffix)) return { routingDecision: suffix };
  if (format === 'aox' && /^(?:[0-9a-f]{2})+$/.test(suffix)) {
    let request;
    try {
      request = JSON.parse(Buffer.from(suffix, 'hex').toString('utf8'));
    } catch {
      throw new Error('Invalid task_name selection payload.');
    }
    if (taskName(base, request) === name) return request;
  }
  throw new Error('Invalid task_name selection payload.');
}

module.exports = { taskName, selectionFromTaskName };

'use strict';

const {isDeepStrictEqual} = require('node:util');
const {resolveT3Selection} = require('./t3-model-selection.cjs');
const {taskTypes} = require('../config/model-policy.json');
const evidence = require('./routing-evidence.cjs');

const header = 'AI Office delegation: ';
const metadataFields = ['request', 'providerRestriction'];
const codeReviewTypes = ['general_code_review', 'deep_important_code_review'];
const fixedTiers = new Map(Object.entries(taskTypes).flatMap(
  ([tier, tasks]) => Object.keys(tasks).map(taskType => [taskType, tier])
));
const nonEmpty = value => typeof value === 'string' && value.trim().length > 0;
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);

function validateT3Delegation({request, capabilities, target, role, providerRestriction, fallback}) {
  const selection = resolveT3Selection(request, capabilities, undefined, {live: true});
  if (selection.routing && role === 'review' && !['Reviewer', 'QA'].includes(selection.routing.role) &&
      ![...selection.taskTypes, selection.similarTaskType].some(type => codeReviewTypes.includes(type))) {
    throw new Error('A review delegation requires a review routing role or a code review task type.');
  }
  if ((role === 'review' || selection.taskTypes.some(type => codeReviewTypes.includes(type)) ||
    codeReviewTypes.includes(selection.similarTaskType)) && !Array.isArray(request.avoidModels)) {
    throw new Error('Code review requires request.avoidModels with known implementing model IDs, or [] when none are known.');
  }
  if (request.providerInstanceId !== undefined || providerRestriction !== undefined) {
    if (request.providerInstanceId === undefined || !object(providerRestriction) ||
      !nonEmpty(providerRestriction.evidence) ||
      !(providerRestriction.kind === 'user_requested' ||
        (providerRestriction.kind === 'provider_required_tool' && nonEmpty(providerRestriction.tool)))) {
      throw new Error('A provider restriction requires providerInstanceId and evidence of a user request or required tool.');
    }
  }

  if (selection.compositeReason != null && !nonEmpty(request.compositeEvidence)) {
    throw new Error('A compositeReason requires explicit compositeEvidence.');
  }
  if (selection.unregisteredTasks.length && selection.compositeReason == null &&
    !nonEmpty(request.unregisteredTaskEvidence)) {
    throw new Error('An unregistered task classification requires unregisteredTaskEvidence.');
  }
  const {promotion} = selection;
  const previousFixedTier = fixedTiers.get(promotion?.previousTaskType);
  if (previousFixedTier && previousFixedTier !== promotion.previousTier && !nonEmpty(promotion.previousTierEvidence)) {
    throw new Error('A prior tier above the fixed classification requires promotion.previousTierEvidence.');
  }

  const {candidates} = selection;
  if (!candidates.length) {
    const exclusions = [...(selection.exclusions ?? []), ...(selection.routing?.providerExclusions ?? [])];
    const reasons = [...new Set(exclusions.map(exclusion => exclusion.reason))];
    throw new Error('No eligible T3 delegation target for the selection. ' + reasons.join(', '));
  }
  const selected = candidates.find(candidate => isDeepStrictEqual(candidate.target, target));
  if (!selected) {
    throw new Error('Use an eligible T3 delegation target with the exact providerInstanceId, model and options.');
  }

  const first = candidates[0];
  if (selection.routing) {
    if (selected !== first || fallback !== undefined) {
      throw new Error('Use the first ranked version 2 target and record prior attempts in request.routing.attempts.');
    }
    const decision = selection.routingDecision;
    const recorded = decision?.id && decision.authorized && evidence.recordGuard(decision.id, decision.mode);
    const routingEvaluationStatus = selection.routingEvaluationStatus ?? (decision?.id && !recorded ? 'unavailable' : undefined);
    return {...selected, ...(recorded && {routingDecision: {id: decision.id, mode: decision.mode}}),
      ...(routingEvaluationStatus && {routingEvaluationStatus})};
  }
  if (selected !== first || request.retryTier !== undefined) {
    if (!object(fallback) || selected.tier !== first.tier || fallback.tier !== selected.tier || !nonEmpty(fallback.reason)) {
      throw new Error('Skipping a T3 candidate or retrying requires an explicit fallback with the same tier and a reason.');
    }
  } else if (fallback !== undefined) {
    throw new Error('A T3 fallback requires a skipped candidate or a retry.');
  }
  return selected;
}

function validateT3ToolInput(toolInput, capabilities) {
  const {task, target, role} = toolInput ?? {};
  const line = typeof task === 'string' ? task.split(/\r?\n/, 1)[0] : '';
  if (!line.startsWith(header)) throw new Error('Start the task with AI Office delegation: <JSON>.');

  let metadata;
  try {
    metadata = JSON.parse(line.slice(header.length));
  } catch {
    throw new Error('Invalid AI Office delegation JSON.');
  }
  if (!object(metadata) || !Object.keys(metadata).every(key => metadataFields.includes(key))) {
    throw new Error('AI Office delegation metadata accepts only request and providerRestriction.');
  }
  if (metadata.request?.routing?.policyVersion !== 2) {
    throw new Error('Live T3 delegation requires request.routing.policyVersion: 2.');
  }
  return validateT3Delegation({...metadata, capabilities, target, role});
}

function verifyResolved(approved, actual) {
  if (!approved) return;
  const expected = approved.target;
  const confirmed = Array.isArray(actual.options) ? actual.options : [];
  const options = Object.fromEntries(confirmed.map(({id, value}) => [id, value]));
  const applies = approved.routingDecision?.mode === 'adaptive';
  if (actual.instanceId !== expected.providerInstanceId || actual.model !== expected.model ||
      !Object.entries(expected.options).every(([id, value]) => options[id] === value) ||
      applies && (confirmed.length !== Object.keys(options).length || !isDeepStrictEqual(options, expected.options))) {
    throw new Error('T3 resolved a different provider, model or reasoning option.');
  }
  if (applies) evidence.claim(approved.routingDecision.id);
}

module.exports = {validateT3Delegation, validateT3ToolInput, verifyResolved};

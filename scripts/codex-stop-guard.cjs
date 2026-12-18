'use strict';
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const {verifiedReport} = require('./workflow/report.cjs');
const runState = require('./workflow/run-state.cjs');
const {workspaceKeys} = require('../config/defaults.json');
const workspacePattern = new RegExp('^\\s*-?\\s*(' + workspaceKeys.join('|') + '):\\s*([^\\r\\n]+)\\s*$', 'gm');

function configuredWorkspace(cwd) {
  const files = [path.join(process.env.CODEX_HOME || path.join(os.homedir(), '.codex'), 'AGENTS.md')];
  const dirs = [];
  for (let dir = path.resolve(cwd);;) {
    dirs.unshift(dir);
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  files.push(...dirs.map(dir => path.join(dir, 'AGENTS.md')));
  let value;
  for (const file of files) {
    try {
      const entries = {};
      for (const match of fs.readFileSync(file, 'utf8').matchAll(workspacePattern)) entries[match[1]] = match[2].trim().replace(/^["']|["']$/g, '');
      const key = workspaceKeys.find(key => Object.hasOwn(entries, key));
      if (key !== undefined) value = entries[key];
    } catch {}
  }
  return value;
}

function commandResult(output) {
  if (typeof output !== 'string') return null;
  try { return JSON.parse(output); } catch {}
  for (const match of output.matchAll(/^\{\s*\r?\n[\s\S]*?^\}/gm)) {
    try {
      const result = JSON.parse(match[0]);
      if (typeof result?.ticketRequired === 'boolean' || typeof result?.recording_status === 'string') return result;
    } catch {}
  }
  return null;
}

function modernIdentity(output, isPlan = false) {
  if (output.runSchemaVersion !== runState.schemaVersion || typeof output.runId !== 'string' || !output.runId.trim() ||
    !(output.planVersion === null || typeof output.planVersion === 'string' && output.planVersion.trim()) ||
    !(output.workVersion === null || typeof output.workVersion === 'string' && output.workVersion.trim()) ||
    !/^[a-f0-9]{64}$/.test(output.runRevision || '') ||
    isPlan && (output.request?.runId !== output.runId || output.planVersion !== (output.request.planVersion ?? null) ||
      output.workVersion !== (output.request.workVersion ?? null))) return null;
  return {runId: output.runId, planVersion: output.planVersion, workVersion: output.workVersion};
}

function inspect(input) {
  if (input.stop_hook_active || !input.turn_id || !input.transcript_path) return {};
  let lines;
  try { lines = fs.readFileSync(input.transcript_path, 'utf8').split(/\r?\n/); } catch { return {}; }
  const fallbackWorkspace = configuredWorkspace(input.cwd || process.cwd());
  const modern = new Map();
  let legacy = null, enteredCurrent = false, relevantCurrent = false;
  const workspaceFor = output => output.request?.settings?.project?.ai_office_workspace ||
    output.request?.settings?.project?.report_repository || output.request?.settings?.user?.ai_office_workspace ||
    output.request?.settings?.user?.report_repository || fallbackWorkspace;
  const modernPlan = output => output.runId !== undefined || output.runSchemaVersion !== undefined ||
    output.request?.runId !== undefined;
  const receiptValid = (output, workspace) => {
    const receipt = output.recordingReceipt;
    return output.recording_status === 'COMPLETED' && typeof receipt?.workspace === 'string' &&
      path.resolve(receipt.workspace) === path.resolve(workspace) && verifiedReport(receipt);
  };
  const modernComplete = (output, run) => {
    const identity = modernIdentity(output);
    if (!run.identity || !identity || identity.runId !== run.identity.runId ||
      identity.planVersion !== run.identity.planVersion || identity.workVersion !== run.identity.workVersion ||
      output.status !== 'COMPLETED' || !receiptValid(output, run.workspace)) return false;
    try {
      return runState.withRun(identity.runId, directory => runState.fingerprint(directory) === output.runRevision);
    } catch { return false; }
  };
  for (const line of lines) {
    let row;
    try { row = JSON.parse(line); } catch { continue; }
    const p = row.payload;
    if (row.type !== 'event_msg' || p?.type !== 'item_completed' || p.item?.type !== 'CommandExecution' || p.item.exit_code !== 0) continue;
    const cmd = (p.item.command || []).join(' ');
    const action = /office\.cjs['"]?\s+(plan|complete)\b/.exec(cmd)?.[1];
    if (!action) continue;
    const output = commandResult(p.item.aggregated_output);
    if (!output) continue;
    const current = p.turn_id === input.turn_id;
    if (!current && enteredCurrent) continue;
    if (current) enteredCurrent = true;
    if (action === 'plan' && output.ticketRequired === true) {
      if (current) relevantCurrent = true;
      if (modernPlan(output)) {
        const identity = modernIdentity(output, true);
        const runId = identity?.runId || [output.runId, output.request?.runId]
          .find(value => typeof value === 'string' && value.trim()) || Symbol();
        modern.set(runId, {identity, workspace: workspaceFor(output)});
        if (current) legacy = null;
      } else if (current && !modern.size) {
        legacy = {workspace: workspaceFor(output), valid: false};
      }
    } else if (action === 'complete') {
      if (current && (modern.size || legacy)) relevantCurrent = true;
      const identity = modernIdentity(output);
      const run = identity && modern.get(identity.runId);
      if (run?.workspace && modernComplete(output, run)) modern.delete(identity.runId);
      else if (current && !modern.size && legacy?.workspace) legacy.valid = receiptValid(output, legacy.workspace);
    }
  }
  const pending = [...modern.values()].some(run => run.workspace) || legacy?.workspace && !legacy.valid;
  return relevantCurrent && pending ? {decision: 'block', reason: '보고가 필요한 실행 작업입니다. 현재 실행의 완료 판정과 ticket, 실제 Report를 확인하거나 불가능한 사유를 명확히 보고하세요.'} : {};
}
module.exports = {inspect};
if (require.main === module) {
  let text = ''; process.stdin.setEncoding('utf8'); process.stdin.on('data', chunk => text += chunk);
  process.stdin.on('end', () => { try { process.stdout.write(JSON.stringify(inspect(JSON.parse(text)))); } catch { process.stdout.write('{}'); } });
}

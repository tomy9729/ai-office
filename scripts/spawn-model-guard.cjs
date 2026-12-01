'use strict';

const fs = require('node:fs');
const selectionPrefix = 'AI Office selection: ';

function check(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new Error('Expected a Codex hook event object.');
  }
  if (input.hook_event_name !== 'PreToolUse' || !/^(Agent|.*spawn_agent)$/.test(input.tool_name)) {
    return;
  }

  const { message, model, reasoning_effort, fork_turns } = input.tool_input ?? {};
  if (fork_turns !== 'none') {
    throw new Error('Set fork_turns to none so spawn_agent can apply the model and reasoning effort overrides.');
  }
  const lineEnd = typeof message === 'string' ? message.indexOf('\n') : -1;
  if (lineEnd < 0 || !message.startsWith(selectionPrefix) || !message.slice(lineEnd + 1).trim()) {
    throw new Error('Start the assignment message with AI Office selection: {JSON} followed by the work context.');
  }

  let request;
  try {
    request = JSON.parse(message.slice(selectionPrefix.length, lineEnd));
  } catch {
    throw new Error('The AI Office selection header must contain one line of valid JSON.');
  }
  if (typeof request?.reason !== 'string' || !request.reason.trim()) {
    throw new Error('Include a short, concrete reason in the AI Office selection header.');
  }

  const { validateSelection } = require('./model-selection.cjs');
  validateSelection(request, { model, reasoning_effort });
}

try {
  check(JSON.parse(fs.readFileSync(0, 'utf8')));
  process.stdout.write('{}');
} catch (error) {
  process.stdout.write(JSON.stringify({
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'deny',
      permissionDecisionReason: `AI Office model selection: ${error instanceof SyntaxError ? 'Invalid hook JSON.' : error.message}`,
    },
  }));
}

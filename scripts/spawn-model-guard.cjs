'use strict';

const fs = require('node:fs');

function check(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new Error('Expected a Codex hook event object.');
  }
  if (input.hook_event_name !== 'PreToolUse' || !/^(Agent|.*spawn_agent)$/.test(input.tool_name)) {
    return;
  }

  const { task_name, model, reasoning_effort, fork_turns } = input.tool_input ?? {};
  if (fork_turns !== 'none') {
    throw new Error('Set fork_turns to none so spawn_agent can apply the model and reasoning effort overrides.');
  }
  const { selectionFromTaskName } = require('./spawn-task-selection.cjs');
  const { validateSelection } = require('./model-selection.cjs');
  validateSelection(selectionFromTaskName(task_name), { model, reasoning_effort });
}

try {
  check(JSON.parse(fs.readFileSync(0, 'utf8')));
  process.stdout.write('{}');
} catch (error) {
  process.stdout.write(JSON.stringify({
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'deny',
      permissionDecisionReason: 'AI Office model selection: ' +
        (error instanceof SyntaxError ? 'Invalid hook JSON.' : error.message),
    },
  }));
}

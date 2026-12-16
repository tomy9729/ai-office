'use strict';

const fs = require('node:fs');
const {plan, complete, skills, settings, stage} = require('./workflow.cjs');
const {select, reuse} = require('./select.cjs');
const {assert, object} = require('./input.cjs');

const commands = {plan, complete, skills, select, reuse, settings, stage};

if (require.main === module) {
  try {
    const [command, inputPath = '-', ...extra] = process.argv.slice(2);
    assert(Object.hasOwn(commands, command) && extra.length === 0,
      'Usage: node scripts/workflow/office.cjs <plan|complete|skills|select|reuse|settings|stage> [input.json|-]');
    const source = fs.readFileSync(inputPath === '-' ? 0 : inputPath, 'utf8').replace(/^\uFEFF/, '');
    const input = source.trim() ? JSON.parse(source) : {};
    assert(object(input), 'Input must be a JSON object');
    process.stdout.write(JSON.stringify(commands[command](input), null, 2) + '\n');
  } catch (error) {
    process.stderr.write(JSON.stringify({error: error.message}) + '\n');
    process.exitCode = 1;
  }
}

module.exports = commands;

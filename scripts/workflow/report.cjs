'use strict';

const fs = require('node:fs');
const path = require('node:path');
const {nonEmpty} = require('./input.cjs');

function verifiedReport({workspace, ticket, reportPath} = {}) {
  if (![workspace, ticket, reportPath].every(nonEmpty)) return false;
  try {
    const root = fs.realpathSync(workspace);
    const file = fs.realpathSync(path.resolve(root, reportPath));
    const relative = path.relative(root, file);
    if (!/^Reports[\\/]\d{4}[\\/]\d{2}[\\/][^\\/]+\.md$/i.test(relative) || !fs.statSync(file).isFile()) return false;
    const text = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
    const front = /^---\s*\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text);
    if (!front) return false;
    const matches = [...front[1].matchAll(/^ticket:\s*(.*?)\s*$/gm)];
    if (matches.length !== 1) return false;
    let value = matches[0][1];
    if (value.startsWith('"')) value = JSON.parse(value);
    else if (value.startsWith("'") && value.endsWith("'")) value = value.slice(1, -1).replace(/''/g, "'");
    return value === ticket;
  } catch {
    return false;
  }
}

module.exports = {verifiedReport};

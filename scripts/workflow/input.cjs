'use strict';

const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const nonEmpty = value => typeof value === 'string' && value.trim().length > 0;

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function distinctStrings(values, label) {
  assert(Array.isArray(values) && values.every(nonEmpty) && new Set(values).size === values.length,
    label + ' must be an array of distinct non-empty strings');
}

module.exports = {object, nonEmpty, assert, distinctStrings};

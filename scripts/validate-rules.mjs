#!/usr/bin/env node
// Check every rules file: sources, citations, "as of" dates, both languages.
// Usage: node scripts/validate-rules.mjs
import { readFileSync } from 'node:fs';
import { validateFederal, validateState } from '../js/rules-engine.js';

const dir = new URL('../rules/', import.meta.url);
const read = (p) => JSON.parse(readFileSync(new URL(p, dir), 'utf8'));
const index = read('index.json');
const federal = read(index.federal);
const problems = [...validateFederal(federal)];
for (const s of index.states) {
  const state = read(s.file);
  if (state.id !== s.id) problems.push(`${s.file}: id ${state.id} does not match index entry ${s.id}`);
  problems.push(...validateState(state, federal));
}
if (problems.length) {
  console.error(`${problems.length} problem(s):\n- ${problems.join('\n- ')}`);
  process.exit(1);
}
console.log(`Rules OK: federal baseline (${federal.rules.length} rules, ${federal.questions.length} questions) and ${index.states.length} states: ${index.states.map((s) => s.id).join(', ')}.`);

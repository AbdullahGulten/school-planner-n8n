// Adds the tokens of one run to systeem/verbruik.json, per month and model.
// Usage: node usage.js <log of n8n execute>
const fs = require('node:fs');
const path = require('node:path');

const { FILES, CLAUDE_MODEL = 'unknown' } = process.env;
const USAGE = path.join(FILES, 'systeem', 'verbruik.json');

const log = fs.readFileSync(process.argv[2], 'utf8');
const sum = (name) => [...log.matchAll(new RegExp(`"${name}":\\s*(\\d+)`, 'g'))].reduce((total, [, count]) => total + Number(count), 0);
const input = sum('promptTokens');
const output = sum('completionTokens');

if (input + output > 0) {
  const usage = fs.existsSync(USAGE) ? JSON.parse(fs.readFileSync(USAGE, 'utf8')) : {};
  const month = new Date().toLocaleDateString('en-CA').slice(0, 7);
  const model = ((usage[month] ??= {})[CLAUDE_MODEL] ??= { input: 0, output: 0 });
  model.input += input;
  model.output += output;
  fs.writeFileSync(USAGE, JSON.stringify(usage, null, 2));
}
console.log(`Tokens: ${input} in, ${output} out`);

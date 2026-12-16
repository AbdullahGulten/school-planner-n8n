// Copies the workflow from n8n on this PC to workflow.json, without keys or personal data.
// Usage: node update-workflow.mjs   (n8n must be running in Docker)
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';

const CONTAINER = process.env.N8N_CONTAINER ?? 'n8n-n8n-1';
const WORKFLOW_ID = process.env.N8N_WORKFLOW_ID ?? 'schoolplanning0001';
const TEMP_FILE = '/tmp/workflow-export.json';

const docker = (...args) =>
  execFileSync('docker', ['exec', CONTAINER, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

docker('n8n', 'export:workflow', `--id=${WORKFLOW_ID}`, `--output=${TEMP_FILE}`);
const exported = [JSON.parse(docker('cat', TEMP_FILE))].flat()[0];
docker('rm', TEMP_FILE);

// Keep only what is needed to run it. Test data and run history stay on the PC.
const { id, name, nodes, connections, settings = {} } = exported;
for (const node of nodes) {
  for (const type of Object.keys(node.credentials ?? {})) {
    if (type !== 'anthropicApi') throw new Error(`"${node.name}" uses ${type}, which run.sh does not set up yet.`);
    node.credentials[type] = { id: 'anthropicschool1', name: 'Anthropic' };
  }
}
const output = JSON.stringify({ id, name, active: false, nodes, connections, settings }, null, 2) + '\n';

const suspicious = output.match(/sk-ant-|Bearer\s+\w|[\w.+-]+@[\w-]+\.[a-z]{2,}/i);
if (suspicious) throw new Error(`Stopped: this looks like a key or e-mail address: "${suspicious[0].slice(0, 12)}..."`);

const target = new URL('workflow.json', import.meta.url);
const changed = readFileSync(target, 'utf8').replaceAll('\r\n', '\n') !== output;
if (changed) writeFileSync(target, output);
console.log(changed ? 'workflow.json updated. Next: terraform apply' : 'No changes.');

// Talks to Azure with your own `az login`. Nothing is stored on the PC.
import { exec } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { promisify } from 'node:util';

const run = promisify(exec);
const GROUP = 'rg-schoolplanner';
const SHARE = 'schoolplanning';
const SAS_HOURS = 8;

const tfvars = readFileSync(new URL('../terraform.tfvars', import.meta.url), 'utf8');
export const setting = (name) => tfvars.match(new RegExp(`^\\s*${name}\\s*=\\s*"([^"]*)"`, 'm'))?.[1];

const subscription = setting('subscription_id');
if (!/^[0-9a-f-]{36}$/i.test(subscription ?? '')) throw new Error('subscription_id is missing in terraform.tfvars.');

async function az(command, env = {}) {
  try {
    const { stdout } = await run(`az ${command} --subscription ${subscription} -o json`, { env: { ...process.env, ...env } });
    return JSON.parse(stdout);
  } catch (error) {
    if (/az login|AADSTS/i.test(error.stderr ?? '')) {
      throw new Error('Je bent niet ingelogd bij Azure. Voer az login uit en ververs de pagina.');
    }
    throw new Error(`Azure gaf een fout bij: az ${command.split(' ').slice(0, 3).join(' ')}`);
  }
}

const tokens = {}; // resource: { value, until }

async function getToken(resource) {
  if (!tokens[resource] || tokens[resource].until < Date.now()) {
    const { accessToken } = await az(`account get-access-token --resource ${resource}`);
    tokens[resource] = { value: accessToken, until: Date.now() + 4 * 60_000 };
  }
  return tokens[resource].value;
}

// --- Files ---

let share; // a promise of { url, sas, expires }, so parallel requests sign in once

async function openShare() {
  const [account] = await az(`storage account list -g ${GROUP}`);
  const [key] = await az(`storage account keys list -g ${GROUP} -n ${account.name}`);
  const expires = new Date(Date.now() + SAS_HOURS * 3_600_000);
  const sas = await az(
    `storage share generate-sas -n ${SHARE} --permissions rcwl --https-only --expiry ${expires.toISOString().slice(0, 16)}Z`,
    { AZURE_STORAGE_ACCOUNT: account.name, AZURE_STORAGE_KEY: key.value },
  );
  return { url: `${account.primaryEndpoints.file}${SHARE}`, sas, expires };
}

async function getShare() {
  if (share && (await share).expires - Date.now() < 10 * 60_000) share = undefined;
  share ??= openShare().catch((error) => {
    share = undefined;
    throw error;
  });
  return share;
}

async function fileRequest(file, query, options = {}) {
  const { url, sas } = await getShare();
  const response = await fetch(`${url}/${file}?${query ? `${query}&` : ''}${sas}`, {
    ...options,
    headers: { 'x-ms-version': '2022-11-02', ...options.headers },
  });
  if (response.status === 404 && !options.method) return undefined;
  if (!response.ok) throw new Error(`Azure Files gaf status ${response.status}.`);
  return response;
}

export async function readFile(file) {
  return (await fileRequest(file, ''))?.text();
}

export async function listFiles(folder) {
  const xml = await (await fileRequest(folder, 'restype=directory&comp=list'))?.text() ?? '';
  return [...xml.matchAll(/<File>.*?<Name>([^<]+)<\/Name>/gs)].map(([, name]) => name);
}

async function writeFile(file, text) {
  const body = Buffer.from(text);
  await fileRequest(file, '', {
    method: 'PUT',
    headers: { 'x-ms-type': 'file', 'x-ms-content-length': String(body.length) },
  });
  await fileRequest(file, 'comp=range', {
    method: 'PUT',
    headers: { 'x-ms-write': 'update', 'x-ms-range': `bytes=0-${body.length - 1}` },
    body,
  });
}

// Keeps the previous version, and checks that the new one arrived completely.
export async function replaceFile(file, backup, text) {
  const old = await readFile(file);
  if (old) await writeFile(backup, old);
  await writeFile(file, text);
  if ((await readFile(file)) !== text) throw new Error(`Opslaan is niet goed gegaan. De vorige versie staat in ${backup}.`);
}

export const hash = (text) => createHash('sha256').update(text).digest('hex');

// --- Secrets ---

let vaultUrl;

async function vaultRequest(path, options = {}) {
  vaultUrl ??= (await az(`keyvault list -g ${GROUP}`))[0].properties.vaultUri;
  const response = await fetch(`${vaultUrl}${path}?api-version=7.4`, {
    ...options,
    headers: { Authorization: `Bearer ${await getToken('https://vault.azure.net')}`, 'Content-Type': 'application/json' },
  });
  if (!response.ok) throw new Error(`Key Vault gaf status ${response.status}.`);
  return response.json();
}

// Returns { name: time of the last change }.
export async function listSecrets() {
  const { value } = await vaultRequest('secrets');
  return Object.fromEntries(value.map(({ id, attributes }) => [id.split('/').at(-1), attributes.updated * 1000]));
}

// Only for use in this server. Never send the value to the page.
export async function getSecret(name) {
  return (await vaultRequest(`secrets/${name}`)).value;
}

export async function setSecret(name, value) {
  await vaultRequest(`secrets/${name}`, { method: 'PUT', body: JSON.stringify({ value }) });
}

// --- Planner job and costs ---

async function manage(path, version, body) {
  const url = `https://management.azure.com/subscriptions/${subscription}${path}?api-version=${version}`;
  const response = await fetch(url, {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: `Bearer ${await getToken('https://management.azure.com')}`, 'Content-Type': 'application/json' },
    body: body && JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`Azure gaf status ${response.status}.`);
  return response.json();
}

const JOB = `/resourceGroups/${GROUP}/providers/Microsoft.App/jobs/job-schoolplanner`;

// The most recent run: { status, start, end }, or undefined.
export async function lastRun() {
  const { value } = await manage(`${JOB}/executions`, '2024-03-01');
  const [run] = value.map(({ properties }) => properties).sort((a, b) => b.startTime.localeCompare(a.startTime));
  return run && { status: run.status, start: run.startTime, end: run.endTime };
}

export const startRun = () => manage(`${JOB}/start`, '2024-03-01', {});

// What this month has cost so far in Azure: { amount, currency }.
export async function monthCosts() {
  const { properties } = await manage('/providers/Microsoft.CostManagement/query', '2024-08-01', {
    type: 'ActualCost',
    timeframe: 'MonthToDate',
    dataset: {
      granularity: 'None',
      aggregation: { totalCost: { name: 'Cost', function: 'Sum' } },
      filter: { dimensions: { name: 'ResourceGroup', operator: 'In', values: [GROUP, 'rg-tfstate'] } },
    },
  });
  const column = (name) => properties.columns.findIndex((item) => item.name === name);
  const [row] = properties.rows;
  return row ? { amount: row[column('Cost')], currency: row[column('Currency')] } : { amount: 0 };
}

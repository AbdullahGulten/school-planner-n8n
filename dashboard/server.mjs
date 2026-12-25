// Dashboard for the planning and the tokens. Only reachable on this PC.
// Usage: node dashboard/server.mjs   (sign in once with: az login)
import { exec } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import {
  getSecret, hash, lastRun, listFiles, listSecrets, monthCosts, readFile, replaceFile, setSecret, setting, startRun,
} from './azure.mjs';
import { pickSections, readDocx } from './docx.mjs';
import gitlab from '../gitlab.js';
import { SECRETS } from './secrets.mjs';

const PORT = Number(process.env.PORT ?? 4321);
const ADDRESS = `http://localhost:${PORT}`;
const SESSION = randomBytes(24).toString('hex');
const MAX_BODY = 20_000_000;
const TYPES = ['taak', 'toets', 'deadline', 'sprint', 'vrij'];

// Dollars per million tokens, from the Claude price list.
const PRICES = {
  'claude-haiku-5-5': { input: 0.1, output: 0.5 },
  'claude-sonnet-5-5': { input: 2, output: 10 },
  'claude-opus-5-5': { input: 4, output: 20 },
};
const COSTS_CACHE = 3_600_000; // Azure allows few cost requests and updates them a few times a day
let azureCosts = { until: 0 };

// Something the user can solve, with its HTTP status.
class UserError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function checkAgenda(agenda) {
  if (!Array.isArray(agenda?.items) || !Array.isArray(agenda.sprint?.doelen)) throw new UserError(400, 'De agenda is niet compleet.');
  const ids = new Set();
  for (const item of agenda.items) {
    if (!item.titel?.trim()) throw new UserError(400, 'Elk item heeft een titel nodig.');
    if (!TYPES.includes(item.type)) throw new UserError(400, `Onbekend soort bij "${item.titel}".`);
    if (Number.isNaN(Date.parse(item.start))) throw new UserError(400, `De datum klopt niet bij "${item.titel}".`);
    if (!item.id || ids.has(item.id)) throw new UserError(400, `Dubbel of ontbrekend id bij "${item.titel}".`);
    ids.add(item.id);
  }
}

async function readAgenda() {
  const text = await readFile('agenda.json');
  if (!text) throw new UserError(404, 'Er staat nog geen agenda.json online. Laat de planner eerst een keer draaien.');
  return { text, agenda: JSON.parse(text) };
}

const isBusy = (run) => ['Running', 'Processing'].includes(run?.status);

const api = {
  async 'GET /api/planning'() {
    const [{ text, agenda }, planningText, dates, files] = await Promise.all([
      readAgenda(), readFile('systeem/planning.json'), listSecrets(), listFiles('resultaten'),
    ]);
    const planning = planningText ? JSON.parse(planningText) : { items: [] };
    return {
      agenda,
      version: hash(text),
      calendar: planning.items.filter(({ bron }) => bron === 'DLO-kalender'),
      results: files.filter((name) => name.endsWith('.html')).sort().reverse(),
      calendarFailed: Boolean(planning.kalenderfout),
      secrets: SECRETS.map(({ name, label, help }) => ({ name, label, help, updated: dates[name] })),
    };
  },

  async 'GET /api/gitlab'() {
    const { agenda } = await readAgenda();
    if (!(await listSecrets())['gitlab-token']) return null;
    const server = { url: setting('gitlab_url') ?? 'https://gitlab.com', token: await getSecret('gitlab-token') };
    const found = await gitlab.readGitlab(agenda.semester?.gitlab, server);
    if (!found) return null;
    const short = ({ iid, title, web_url, created_at, author }) => ({ iid, title, url: web_url, since: created_at, author: author?.name });
    return {
      ...found,
      issues: found.issues.map(short),
      mergeRequests: found.mergeRequests.map(short),
      reviews: found.reviews.map(short),
    };
  },

  async 'GET /api/run'() {
    return (await lastRun()) ?? {};
  },

  async 'POST /api/run'() {
    if (isBusy(await lastRun())) throw new UserError(409, 'De planner is al bezig.');
    await startRun();
    return {};
  },

  async 'GET /api/costs'() {
    if (azureCosts.until < Date.now()) {
      azureCosts = await monthCosts()
        .then((costs) => ({ costs, until: Date.now() + COSTS_CACHE }))
        .catch((error) => ({ error: error.message, until: Date.now() + 60_000 }));
    }
    const text = await readFile('systeem/verbruik.json');
    const month = new Date().toLocaleDateString('en-CA').slice(0, 7);
    const models = Object.entries((text ? JSON.parse(text) : {})[month] ?? {});
    const claude = models.reduce((total, [model, { input, output }]) => {
      const price = PRICES[model];
      return price ? total + (input * price.input + output * price.output) / 1_000_000 : NaN;
    }, 0);
    return { azure: azureCosts.costs, claude: Number.isNaN(claude) ? null : claude, counted: Boolean(text) };
  },

  // Turns a Word file into text. Nothing is saved or sent anywhere yet.
  async 'POST /api/docx'({ data }) {
    const text = readDocx(Buffer.from(data ?? '', 'base64'));
    if (!text) throw new UserError(400, 'Dit is geen leesbaar Word-bestand (.docx).');
    return { text: pickSections(text) };
  },

  async 'PUT /api/agenda'({ agenda, version }) {
    checkAgenda(agenda);
    const current = await readAgenda();
    if (hash(current.text) !== version) throw new UserError(409, 'De agenda is ondertussen ergens anders aangepast. Ververs de pagina.');
    const text = `${JSON.stringify({ ...agenda, bijgewerkt: new Date().toLocaleDateString('en-CA') }, null, 2)}\n`;
    await replaceFile('agenda.json', 'systeem/agenda-vorige.json', text);
    return { version: hash(text) };
  },

  async 'PUT /api/secret'({ name, value }) {
    const secret = SECRETS.find((item) => item.name === name);
    if (!secret || typeof value !== 'string' || !value.trim()) throw new UserError(400, 'Vul een waarde in.');
    if (!(await listSecrets())[name]) throw new UserError(400, 'Dit onderdeel staat nog uit. Zet het eerst aan met Terraform, zie de README.');
    const { agenda } = await readAgenda();
    const problem = await secret.check(value.trim(), agenda)
      .catch(() => 'De controle is mislukt. Klopt de waarde, en heb je internet?');
    if (problem) throw new UserError(400, problem);
    await setSecret(name, value.trim());
    return { updated: Date.now() };
  },
};

async function readBody(request) {
  let body = '';
  for await (const chunk of request.setEncoding('utf8')) {
    body += chunk;
    if (body.length > MAX_BODY) throw new UserError(413, 'Te veel gegevens.');
  }
  return body ? JSON.parse(body) : {};
}

const PUBLIC = new URL('./public/', import.meta.url);
const page = (name) => readFileSync(new URL(name, PUBLIC), 'utf8');
const SCRIPTS = readdirSync(PUBLIC).filter((name) => name.endsWith('.js')).map((name) => `/${name}`);

const PAGE_RULES = "default-src 'none'; style-src 'unsafe-inline'; script-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'";
// A result has its own script inside, but cannot connect to anything.
const RESULT_RULES = "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

const server = createServer(async (request, response) => {
  const send = (status, type, body, rules = PAGE_RULES) => {
    response.writeHead(status, {
      'Content-Type': `${type}; charset=utf-8`,
      'Cache-Control': 'no-store',
      'Content-Security-Policy': rules,
    });
    response.end(body);
  };

  // Other websites in your browser must not be able to use this server.
  if (request.headers.host !== `localhost:${PORT}`) return send(403, 'text/plain', 'Forbidden');
  if (request.url === '/') return send(200, 'text/html', page('index.html').replace('__SESSION__', SESSION));
  if (SCRIPTS.includes(request.url)) return send(200, 'text/javascript', page(request.url.slice(1)));

  const result = request.url.match(/^\/resultaat\/([\w-]+\.html)$/)?.[1];
  if (result) {
    const text = await readFile(`resultaten/${result}`).catch(() => undefined);
    return text ? send(200, 'text/html', text, RESULT_RULES) : send(404, 'text/plain', 'Niet gevonden');
  }

  const action = api[`${request.method} ${request.url}`];
  if (!action) return send(404, 'text/plain', 'Not found');
  if (request.headers['x-session'] !== SESSION) return send(403, 'application/json', '{"error":"Ververs de pagina."}');
  try {
    return send(200, 'application/json', JSON.stringify(await action(await readBody(request))));
  } catch (error) {
    if (!(error instanceof UserError)) console.error(error.message);
    return send(error.status ?? 500, 'application/json', JSON.stringify({ error: error.message }));
  }
});

function openBrowser() {
  const open = { win32: 'start', darwin: 'open' }[process.platform] ?? 'xdg-open';
  if (!process.env.NO_OPEN) exec(`${open} ${ADDRESS}`);
}

// Started twice, for example with the shortcut: show the dashboard that already runs.
server.on('error', (error) => {
  if (error.code !== 'EADDRINUSE') throw error;
  console.log(`Poort ${PORT} is al in gebruik, waarschijnlijk draait het dashboard al.`);
  openBrowser();
});

server.listen(PORT, 'localhost', () => {
  process.title = 'Schoolplanner';
  console.log(`Dashboard: ${ADDRESS}   (stop met Ctrl+C)`);
  openBrowser();
});

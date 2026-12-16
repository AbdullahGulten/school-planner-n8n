// Dashboard for the planning and the tokens. Only reachable on this PC.
// Usage: node dashboard/server.mjs   (sign in once with: az login)
import { exec } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { hash, listSecrets, readFile, replaceFile, setSecret } from './azure.mjs';
import { SECRETS } from './secrets.mjs';

const PORT = Number(process.env.PORT ?? 4321);
const ADDRESS = `http://localhost:${PORT}`;
const SESSION = randomBytes(24).toString('hex');
const TYPES = ['toets', 'deadline', 'sprint', 'vrij'];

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

const api = {
  async 'GET /api/planning'() {
    const [{ text, agenda }, planningText, dates] = await Promise.all([
      readAgenda(), readFile('systeem/planning.json'), listSecrets(),
    ]);
    const planning = planningText ? JSON.parse(planningText) : { items: [] };
    return {
      agenda,
      version: hash(text),
      calendar: planning.items.filter(({ bron }) => bron === 'DLO-kalender'),
      calendarFailed: Boolean(planning.kalenderfout),
      secrets: SECRETS.map(({ name, label, help }) => ({ name, label, help, updated: dates[name] })),
    };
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
    if (body.length > 1_000_000) throw new UserError(413, 'Te veel gegevens.');
  }
  return body ? JSON.parse(body) : {};
}

const page = (name) => readFileSync(new URL(name, import.meta.url), 'utf8');

const server = createServer(async (request, response) => {
  const send = (status, type, body) => {
    response.writeHead(status, {
      'Content-Type': `${type}; charset=utf-8`,
      'Cache-Control': 'no-store',
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; script-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'",
    });
    response.end(body);
  };

  // Other websites in your browser must not be able to use this server.
  if (request.headers.host !== `localhost:${PORT}`) return send(403, 'text/plain', 'Forbidden');
  if (request.url === '/') return send(200, 'text/html', page('index.html').replace('__SESSION__', SESSION));
  if (request.url === '/app.js') return send(200, 'text/javascript', page('app.js'));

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

server.listen(PORT, 'localhost', () => {
  console.log(`Dashboard: ${ADDRESS}   (stop met Ctrl+C)`);
  const open = { win32: 'start', darwin: 'open' }[process.platform] ?? 'xdg-open';
  if (!process.env.NO_OPEN) exec(`${open} ${ADDRESS}`);
});

// Reads, checks and saves the online agenda. Used by the dashboard and by planning.mjs.
import { hash, readFile, replaceFile } from './azure.mjs';

export const TYPES = ['taak', 'toets', 'deadline', 'sprint', 'vrij'];

// Something the user can solve, with its HTTP status.
export class UserError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function checkAgenda(agenda) {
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

export async function readAgenda() {
  const text = await readFile('agenda.json');
  if (!text) throw new UserError(404, 'Er staat nog geen agenda.json online. Laat de planner eerst een keer draaien.');
  return { text, agenda: JSON.parse(text) };
}

// `version` is the hash of the text you started from. Returns the new version.
export async function saveAgenda(agenda, version) {
  checkAgenda(agenda);
  const current = await readAgenda();
  if (hash(current.text) !== version) throw new UserError(409, 'De agenda is ondertussen ergens anders aangepast. Ververs de pagina.');
  const text = `${JSON.stringify({ ...agenda, bijgewerkt: new Date().toLocaleDateString('en-CA') }, null, 2)}\n`;
  await replaceFile('agenda.json', 'systeem/agenda-vorige.json', text);
  return hash(text);
}

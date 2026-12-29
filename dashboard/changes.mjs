// Applies a list of changes to the agenda. Pure functions, so they can be tested without Azure.
import { UserError } from './agenda.mjs';

const FIELDS = ['type', 'titel', 'start', 'eind', 'details', 'onderwerpen', 'groep', 'sprint', 'bron'];
const pad = (number) => String(number).padStart(2, '0');
export const dayKey = (value) => new Date(value).toLocaleDateString('en-CA');

// "2027-01-04" or "2027-01-04 15:45", in the time of this PC. A task without a time is for the end of that day.
export function toMoment(text) {
  const [, day, time = '21:00'] = String(text).match(/^(\d{4}-\d\d-\d\d)(?:[ T](\d\d:\d\d))?$/) ?? [];
  const date = new Date(`${day}T${time}:00`);
  if (!day || Number.isNaN(date.getTime()) || dayKey(date) !== day) throw new UserError(400, `Deze datum klopt niet: ${text}`);
  const offset = -date.getTimezoneOffset();
  return `${day}T${time}:00${offset < 0 ? '-' : '+'}${pad(Math.floor(Math.abs(offset) / 60))}:${pad(Math.abs(offset) % 60)}`;
}

function values(change) {
  const unknown = Object.keys(change).filter((name) => ![...FIELDS, 'actie', 'id'].includes(name));
  if (unknown.length) throw new UserError(400, `Onbekend veld: ${unknown.join(', ')}`);
  const picked = Object.fromEntries(FIELDS.filter((name) => name in change).map((name) => [name, change[name]]));
  for (const name of ['start', 'eind']) if (picked[name]) picked[name] = toMoment(picked[name]);
  return picked;
}

function newId(titel, items) {
  const slug = titel.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40).replace(/^-|-$/g, '') || 'item';
  let id = slug;
  for (let i = 2; items.some((item) => item.id === id); i++) id = `${slug}-${i}`;
  return id;
}

// Returns the new agenda and a readable line per change. The agenda you pass in stays the same.
export function applyChanges(agenda, changes, today = new Date()) {
  const result = structuredClone(agenda);
  const lines = [];
  const show = ({ start, titel }) => `${dayKey(start)}  ${titel}`;
  for (const change of changes) {
    if (change.actie === 'toevoegen') {
      const item = { type: 'taak', details: '', onderwerpen: [], sprint: result.sprint.nummer, ...values(change) };
      if (!item.titel?.trim() || !item.start) throw new UserError(400, 'Een nieuw item heeft een titel en een datum nodig.');
      if (result.items.some((other) => other.titel === item.titel && dayKey(other.start) === dayKey(item.start))) {
        lines.push(`= ${show(item)} (staat er al)`);
        continue;
      }
      result.items.push({ id: newId(item.titel, result.items), ...item, status: 'open' });
      lines.push(`+ ${show(item)}`);
      continue;
    }
    const item = result.items.find(({ id }) => id === change.id);
    if (!item) throw new UserError(400, `Er is geen item met id "${change.id}".`);
    if (change.actie === 'aanpassen') {
      Object.assign(item, values(change));
      lines.push(`~ ${show(item)}`);
    } else if (change.actie === 'afvinken') {
      if (item.status === 'open') Object.assign(item, { status: 'klaar', afgerondOp: dayKey(today) });
      lines.push(`v ${show(item)}`);
    } else if (change.actie === 'heropenen') {
      item.status = 'open';
      delete item.afgerondOp;
      lines.push(`o ${show(item)}`);
    } else if (change.actie === 'verwijderen') {
      result.items = result.items.filter((other) => other !== item);
      lines.push(`- ${show(item)}`);
    } else throw new UserError(400, `Onbekende actie: ${change.actie}`);
  }
  return { agenda: result, lines };
}

// Small helpers for the page, text and dates.
export const $ = (id) => document.getElementById(id);

export const TYPES = { taak: 'Taak', toets: 'Toets', deadline: 'Deadline', sprint: 'Sprint', vrij: 'Vrij', afspraak: 'Afspraak' };

export function element(tag, { text, ...properties } = {}, ...children) {
  const node = Object.assign(document.createElement(tag), properties);
  if (text !== undefined) node.textContent = text;
  node.append(...children);
  return node;
}

export function say(node, text, className = '') {
  node.textContent = text;
  node.className = className;
}

export const toLines = (text) => text.split('\n').map((line) => line.trim()).filter(Boolean);

// --- Dates ---

const pad = (number) => String(number).padStart(2, '0');
const format = (options) => (value) => new Intl.DateTimeFormat('nl-NL', options).format(new Date(value));

const DAY = { weekday: 'short', day: 'numeric', month: 'long' };
export const formatDay = format({ ...DAY, weekday: 'long' });
export const formatMonth = format({ month: 'long', year: 'numeric' });
export const formatDate = format({ ...DAY, year: 'numeric' });
export const formatMoment = format({ ...DAY, year: 'numeric', hour: '2-digit', minute: '2-digit' });

// 2027-01-11, in local time.
export function dayKey(value) {
  const date = new Date(value);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function daysUntil(value) {
  return Math.round((new Date(`${dayKey(value)}T12:00`) - new Date(`${dayKey(new Date())}T12:00`)) / 86_400_000);
}

// 2027-01-11T07:00, the form that a date field uses.
export function toField(value) {
  if (!value) return '';
  const date = new Date(value);
  return `${dayKey(date)}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

// The planner sees a changed date text as a new date and would make everything again,
// so an untouched date keeps its exact text.
export function fromField(field, old) {
  if (!field) return undefined;
  if (field === toField(old)) return old;
  const offset = -new Date(field).getTimezoneOffset();
  return `${field}:00${offset < 0 ? '-' : '+'}${pad(Math.floor(Math.abs(offset) / 60))}:${pad(Math.abs(offset) % 60)}`;
}

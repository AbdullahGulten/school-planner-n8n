const $ = (id) => document.getElementById(id);
const SESSION = document.querySelector('meta[name=session]').content;
const TYPES = { toets: 'Toets', deadline: 'Deadline', sprint: 'Sprint', vrij: 'Vrij', afspraak: 'Afspraak' };
const UNSAVED = 'Je hebt wijzigingen die nog niet zijn opgeslagen.';

let agenda; // what you see
let saved; // what is online, as text
let version;
let calendar;

async function call(method, url, body) {
  const response = await fetch(url, { method, headers: { 'X-Session': SESSION }, body: body && JSON.stringify(body) });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error);
  return result;
}

// --- Small helpers ---

function element(tag, { text, ...properties } = {}, ...children) {
  const node = Object.assign(document.createElement(tag), properties);
  if (text !== undefined) node.textContent = text;
  node.append(...children);
  return node;
}

function say(node, text, className = '') {
  node.textContent = text;
  node.className = className;
}

const formatDate = (value, time = true) => new Intl.DateTimeFormat('nl-NL', {
  weekday: 'short', day: 'numeric', month: 'long', year: 'numeric', ...(time && { hour: '2-digit', minute: '2-digit' }),
}).format(new Date(value));

const pad = (number) => String(number).padStart(2, '0');

// 2027-01-11T07:00, the form that a date field uses.
function toField(value) {
  if (!value) return '';
  const date = new Date(value);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

// The planner sees a changed date text as a new date and would make everything again,
// so an untouched date keeps its exact text.
function fromField(field, old) {
  if (!field) return undefined;
  if (field === toField(old)) return old;
  const offset = -new Date(field).getTimezoneOffset();
  return `${field}:00${offset < 0 ? '-' : '+'}${pad(Math.floor(Math.abs(offset) / 60))}:${pad(Math.abs(offset) % 60)}`;
}

const toLines = (text) => text.split('\n').map((line) => line.trim()).filter(Boolean);

// --- Show ---

function itemRow(item, buttons, className = '') {
  const when = item.type === 'vrij' && item.eind
    ? `${formatDate(item.start, false)} t/m ${formatDate(item.eind, false)}`
    : formatDate(item.start);
  return element('li', { className },
    element('span', { className: 'tag', text: TYPES[item.type] ?? item.type }),
    element('div', { className: 'main' }, element('div', { text: item.titel }), element('div', { className: 'soft', text: when })),
    ...buttons);
}

function renderAgenda() {
  const items = agenda.items.toSorted((a, b) => new Date(a.start) - new Date(b.start));
  $('items').replaceChildren(...items.map((item) => {
    const open = item.status === 'open';
    const toggle = () => change(() => { item.status = open ? 'klaar' : 'open'; });
    const remove = () => change(() => { agenda.items = agenda.items.filter((other) => other !== item); });
    return itemRow(item, [
      element('button', { text: open ? 'Afvinken' : 'Heropenen', onclick: toggle }),
      element('button', { text: 'Aanpassen', onclick: () => edit(item) }),
      element('button', { text: 'Verwijderen', className: 'danger', onclick: remove }),
    ], open ? '' : 'done');
  }));
  if (!items.length) $('items').append(element('li', { className: 'soft', text: 'Nog niets gepland.' }));
}

function renderCalendar() {
  const hidden = agenda.semester.verbergen ?? [];
  const setHidden = (titles) => () => change(() => { agenda.semester.verbergen = titles; });
  const isCopied = (item) => agenda.items.some(({ bronId, bronStart }) => bronId === item.id && bronStart === item.start);
  const visible = calendar.filter((item) => !hidden.includes(item.titel) && !isCopied(item));

  $('calendar').replaceChildren(...visible.map((item) => itemRow(item, [
    element('button', { text: 'Overnemen', title: 'Zet dit in je eigen agenda, zodat je eisen kunt toevoegen', onclick: () => edit(undefined, item) }),
    element('button', { text: 'Verbergen', onclick: setHidden([...hidden, item.titel]) }),
  ])));
  $('hidden-box').hidden = hidden.length === 0;
  $('hidden').replaceChildren(...hidden.map((title) => element('li', {},
    element('div', { className: 'main', text: title }),
    element('button', { text: 'Weer tonen', onclick: setHidden(hidden.filter((other) => other !== title)) }))));
}

function render() {
  renderAgenda();
  renderCalendar();
  $('bar').hidden = JSON.stringify(agenda) === saved;
}

function change(action) {
  action();
  say($('bar-text'), UNSAVED);
  render();
}

// --- Add and edit an item ---

function showFields() {
  const type = $('form').elements.type.value;
  $('end-label').hidden = type !== 'vrij';
  $('details-label').hidden = type === 'vrij';
  $('topics-label').hidden = type !== 'toets';
}

// Without `item` this makes a new one, filled with the DLO item `example` if there is one.
function edit(item, example) {
  const source = item ?? example ?? { type: 'deadline' };
  const fields = $('form').elements;
  $('dialog-title').textContent = item ? 'Item aanpassen' : 'Item toevoegen';
  fields.type.value = source.type === 'afspraak' ? 'deadline' : source.type;
  fields.titel.value = source.titel ?? '';
  fields.start.value = toField(source.start);
  fields.eind.value = toField(source.eind);
  fields.details.value = source.details ?? '';
  fields.onderwerpen.value = (source.onderwerpen ?? []).join('\n');
  showFields();

  $('form').onsubmit = () => {
    const type = fields.type.value;
    const values = {
      type,
      titel: fields.titel.value.trim(),
      start: fromField(fields.start.value, source.start),
      eind: type === 'vrij' ? fromField(fields.eind.value, source.eind) : undefined,
      details: fields.details.value.trim(),
      onderwerpen: toLines(fields.onderwerpen.value),
    };
    change(() => {
      if (item) return Object.assign(item, values);
      const slug = values.titel.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40);
      return agenda.items.push({
        id: `${slug}-${Date.now().toString(36)}`,
        ...values,
        status: 'open',
        ...(example && { bron: 'DLO', bronId: example.id, bronStart: example.start }),
      });
    });
  };
  $('dialog').showModal();
}

// --- Semester and sprint ---

function findField(input) {
  const path = input.dataset.field.split('.');
  const key = path.pop();
  return { parent: path.reduce((object, name) => (object[name] ??= {}), agenda), key };
}

function fillFields() {
  for (const input of document.querySelectorAll('[data-field]')) {
    const { parent, key } = findField(input);
    const value = parent[key] ?? '';
    input.value = Array.isArray(value) ? value.join('\n') : value;
  }
}

function readField(input) {
  const { parent, key } = findField(input);
  const { kind } = input.dataset;
  change(() => {
    if (kind === 'lines') parent[key] = toLines(input.value);
    else if (kind === 'number') parent[key] = Number(input.value) || undefined;
    else parent[key] = input.value;
  });
}

// --- Tokens ---

function secretForm({ name, label, help, updated }) {
  const input = element('input', { type: 'password', autocomplete: 'off', placeholder: 'Nieuwe waarde plakken', disabled: !updated });
  const button = element('button', { text: 'Testen en opslaan', disabled: !updated });
  const state = element('span', {
    className: 'soft',
    text: updated ? `Laatst gewijzigd: ${formatDate(updated)}` : 'Staat uit. Aanzetten gaat met Terraform, zie de README.',
  });
  const message = element('p', { className: 'message' });
  message.setAttribute('role', 'status');

  button.onclick = async () => {
    button.disabled = true;
    say(message, 'Bezig met testen…', 'message');
    try {
      const result = await call('PUT', '/api/secret', { name, value: input.value });
      input.value = '';
      state.textContent = `Laatst gewijzigd: ${formatDate(result.updated)}`;
      say(message, 'Werkt en staat in Key Vault. De planner gebruikt hem binnen ongeveer 30 minuten.', 'message good');
    } catch (error) {
      say(message, error.message, 'message bad');
    }
    button.disabled = false;
  };
  return element('div', { className: 'secret' },
    element('label', {}, `${label} `, element('span', { className: 'soft', text: help }), input),
    element('div', { className: 'head' }, state, button),
    message);
}

// --- Start ---

async function load() {
  const result = await call('GET', '/api/planning');
  ({ agenda, version, calendar } = result);
  agenda.semester ??= {};
  agenda.sprint ??= {};
  agenda.sprint.doelen ??= [];
  fillFields();
  saved = JSON.stringify(agenda);
  $('secrets').replaceChildren(...result.secrets.map(secretForm));
  $('calendar-note').textContent = result.calendarFailed
    ? 'De DLO-kalender kon bij de laatste run niet gelezen worden. Controleer de iCal-link hieronder.'
    : 'Stand van de laatste run. Wat al in je eigen agenda staat, zie je hier niet.';
  $('content').hidden = false;
  render();
  say($('status'), 'Verbonden met je online agenda.', 'soft');
}

async function save() {
  $('save').disabled = true;
  say($('bar-text'), 'Bezig met opslaan…');
  const text = JSON.stringify(agenda);
  try {
    ({ version } = await call('PUT', '/api/agenda', { agenda, version }));
    saved = text;
    say($('bar-text'), UNSAVED); // only visible if something changed while saving
    say($('status'), `Opgeslagen om ${new Date().toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' })}.`, 'good');
    render();
  } catch (error) {
    say($('bar-text'), error.message, 'bad');
  }
  $('save').disabled = false;
}

$('add').onclick = () => edit();
$('cancel').onclick = () => $('dialog').close();
$('form').elements.type.onchange = showFields;
$('semester').oninput = (event) => readField(event.target);
$('save').onclick = save;
$('undo').onclick = () => {
  agenda = JSON.parse(saved);
  fillFields();
  render();
};
window.onbeforeunload = (event) => { if (!$('bar').hidden) event.preventDefault(); };

load().catch((error) => say($('status'), error.message, 'bad'));

// The first tab: status, month calendar, planning and results.
import { COUNTED } from './progress.js';
import { call, change, onChange, state, visibleCalendar } from './state.js';
import { $, TYPES, dayKey, daysUntil, element, formatDate, formatDay, formatMoment, formatMonth, fromField, toField, toLines } from './ui.js';

const byDate = (a, b) => new Date(a.start) - new Date(b.start);
const lastDay = (item) => dayKey(item.eind ?? item.start);
const isPast = (item) => new Date(item.eind ?? item.start) < new Date();

let month = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
let selectedDay;

// --- Rows ---

function itemRow(item, buttons, className = '') {
  const when = item.type === 'vrij' && item.eind ? `${formatDate(item.start)} t/m ${formatDate(item.eind)}` : formatMoment(item.start);
  return element('li', { className },
    element('span', { className: `tag ${item.type}`, text: TYPES[item.type] ?? item.type }),
    element('div', { className: 'main' }, element('div', { text: item.titel }), element('div', { className: 'soft', text: when })),
    element('div', { className: 'buttons' }, ...buttons));
}

function ownRow(item, className = '') {
  const open = item.status === 'open';
  const toggle = () => change(() => {
    item.status = open ? 'klaar' : 'open';
    item.afgerondOp = open ? dayKey(new Date()) : undefined;
  });
  const remove = () => change(() => { state.agenda.items = state.agenda.items.filter((other) => other !== item); });
  return itemRow(item, [
    element('button', { text: open ? 'Afvinken' : 'Heropenen', onclick: toggle }),
    element('button', { text: 'Aanpassen', onclick: () => editItem(item) }),
    element('button', { text: 'Verwijderen', className: 'danger', onclick: remove }),
  ], open ? className : 'done');
}

const setHidden = (titles) => () => change(() => { state.agenda.semester.verbergen = titles; });

function schoolRow(item) {
  const hidden = state.agenda.semester.verbergen ?? [];
  return itemRow(item, [
    element('button', { text: 'Overnemen', title: 'Zet dit in je eigen agenda, zodat je eisen kunt toevoegen', onclick: () => editItem(undefined, item) }),
    element('button', { text: 'Verbergen', onclick: setHidden([...hidden, item.titel]) }),
  ]);
}

function fillList(id, rows, emptyText) {
  $(id).replaceChildren(...(rows.length ? rows : [element('li', { className: 'soft', text: emptyText })]));
}

// --- Planning ---

function renderLists() {
  const own = state.agenda.items.toSorted(byDate);
  const current = own.filter((item) => item.status === 'open' && !isPast(item));
  const late = own.filter((item) => item.status === 'open' && isPast(item) && COUNTED.includes(item.type));
  const finished = own.filter((item) => !current.includes(item) && !late.includes(item));
  fillList('items', [...late.map((item) => ownRow(item, 'late')), ...current.map((item) => ownRow(item))], 'Nog niets gepland.');
  $('finished-box').hidden = finished.length === 0;
  $('finished-title').textContent = `Afgerond en voorbij (${finished.length})`;
  fillList('finished', finished.map((item) => ownRow(item)), '');

  const school = visibleCalendar().filter((item) => !isPast(item)).sort(byDate);
  fillList('calendar', school.map(schoolRow), 'Geen andere items. Wat al in je eigen agenda staat, zie je hier niet.');

  const hidden = state.agenda.semester.verbergen ?? [];
  $('hidden-box').hidden = hidden.length === 0;
  $('hidden').replaceChildren(...hidden.map((title) => element('li', {},
    element('div', { className: 'main', text: title }),
    element('button', { text: 'Weer tonen', onclick: setHidden(hidden.filter((other) => other !== title)) }))));
}

function renderNext() {
  const next = [...state.agenda.items.filter(({ status }) => status === 'open'), ...visibleCalendar()]
    .filter((item) => ['taak', 'toets', 'deadline', 'sprint'].includes(item.type) && new Date(item.start) >= new Date())
    .sort(byDate)[0];
  const days = next && daysUntil(next.start);
  $('next-days').textContent = next ? { 0: 'Vandaag', 1: 'Morgen' }[days] ?? `Over ${days} dagen` : 'Niets gepland';
  $('next-title').textContent = next ? `${next.titel}, ${formatMoment(next.start)}` : '';
  $('sprint-number').textContent = state.agenda.sprint.nummer ?? '–';
}

// --- Month calendar ---

function itemsOn(day) {
  return [...state.agenda.items, ...visibleCalendar()]
    .filter((item) => dayKey(item.start) <= day && day <= lastDay(item))
    .sort(byDate);
}

function renderMonth() {
  $('month').textContent = formatMonth(month);
  const monday = new Date(month);
  monday.setDate(1 - ((month.getDay() + 6) % 7));
  const daysInMonth = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const weeks = Math.ceil(((month.getDay() + 6) % 7 + daysInMonth) / 7);

  $('days').replaceChildren(...Array.from({ length: weeks * 7 }, (_, i) => {
    const date = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i);
    const day = dayKey(date);
    const items = itemsOn(day);
    const button = element('button', {
      className: [
        date.getMonth() !== month.getMonth() && 'other',
        day === dayKey(new Date()) && 'today',
      ].filter(Boolean).join(' '),
      ariaLabel: `${formatDay(date)}, ${items.length} ${items.length === 1 ? 'item' : 'items'}`,
      ariaPressed: String(day === selectedDay),
      onclick: () => { selectedDay = day === selectedDay ? undefined : day; renderMonth(); },
    }, String(date.getDate()));
    const types = [...new Set(items.map(({ type }) => type))].slice(0, 3);
    button.append(element('span', { className: 'dots' }, ...types.map((type) => element('i', { className: type }))));
    return button;
  }));

  $('day-box').hidden = !selectedDay;
  if (!selectedDay) return;
  $('day-title').textContent = formatDay(`${selectedDay}T12:00`);
  fillList('day-items', itemsOn(selectedDay).map((item) => element('li', {},
    element('span', { className: `tag ${item.type}`, text: TYPES[item.type] }),
    element('div', { className: 'main', text: item.titel }))), 'Niets gepland.');
}

function moveMonth(step) {
  month = new Date(month.getFullYear(), month.getMonth() + step, 1);
  renderMonth();
}

// --- Add and edit an item ---

function showFields() {
  const type = $('form').elements.type.value;
  $('type-note').hidden = type !== 'taak';
  $('end-label').hidden = type !== 'vrij';
  $('details-label').hidden = type === 'vrij';
  $('topics-label').hidden = type !== 'toets';
}

// Without `item` this makes a new one, filled with `example` (a school calendar item) if there is one.
function editItem(item, example) {
  const source = item ?? example ?? { type: 'deadline' };
  const fields = $('form').elements;
  $('dialog-title').textContent = item ? 'Item aanpassen' : 'Item toevoegen';
  fields.type.value = source.type === 'afspraak' ? 'deadline' : source.type;
  fields.titel.value = source.titel ?? '';
  fields.start.value = toField(source.start);
  fields.eind.value = toField(source.eind);
  fields.details.value = source.details ?? '';
  fields.onderwerpen.value = (source.onderwerpen ?? []).join('\n');
  fields.afgerondOp.value = source.afgerondOp ?? '';
  $('finished-label').hidden = !item || item.status === 'open';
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
      if (item) return Object.assign(item, values, item.status !== 'open' && { afgerondOp: fields.afgerondOp.value || undefined });
      const slug = values.titel.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40);
      return state.agenda.items.push({
        id: `${slug}-${Date.now().toString(36)}`,
        ...values,
        status: 'open',
        sprint: state.agenda.sprint.nummer,
        ...(example?.id && { bron: 'DLO', bronId: example.id, bronStart: example.start }),
      });
    });
  };
  $('dialog').showModal();
}

// --- GitLab and results ---

function gitlabRow(sign, { iid, title, url, since, author }) {
  return element('li', {},
    element('div', { className: 'main' },
      element('a', { href: url, target: '_blank', rel: 'noreferrer', text: `${sign}${iid} ${title}` }),
      element('div', { className: 'soft', text: `${author ? `van ${author}, ` : ''}sinds ${formatDate(since)}` })));
}

export async function loadGitlab() {
  $('gitlab-note').textContent = 'GitLab wordt gelezen…';
  try {
    const found = await call('GET', '/api/gitlab');
    if (!found) {
      $('gitlab-note').textContent = 'GitLab is nog niet ingesteld. Vul je project in bij Profiel en je token bij Tokens en links.';
      return;
    }
    const { issues, mergeRequests, reviews, openIssues, openMergeRequests } = found;
    $('issue-count').textContent = issues.length;
    $('merge-count').textContent = mergeRequests.length;
    $('issue-label').textContent = issues.length === 1 ? 'issue af te ronden' : 'issues af te ronden';
    $('merge-label').textContent = mergeRequests.length === 1 ? 'merge request van jou' : 'merge requests van jou';
    $('gitlab-note').textContent = `Hele team: ${openIssues} issues en ${openMergeRequests} merge requests open.`;
    $('merge-requests').replaceChildren(
      ...mergeRequests.map((item) => gitlabRow('!', item)),
      ...reviews.map((item) => gitlabRow('Review nodig: !', item)),
    );
    $('issues-box').hidden = issues.length === 0;
    $('issues').replaceChildren(...issues.map((item) => gitlabRow('#', item)));
  } catch (error) {
    $('gitlab-note').textContent = `GitLab kon niet gelezen worden: ${error.message}`;
  }
}

export function showResults(names) {
  fillList('results', names.map((name) => {
    const [, date, title] = name.match(/^(\d{4}-\d\d-\d\d)-(.+)\.html$/) ?? [undefined, undefined, name];
    return element('li', {}, element('div', { className: 'main' },
      element('a', { href: `/resultaat/${name}`, target: '_blank', text: title.replaceAll('-', ' ') }),
      element('div', { className: 'soft', text: date ? `gemaakt op ${formatDate(date)}` : '' })));
  }), 'Nog niets. Vanaf 7 dagen voor een toets, deadline of sprintmoment staat je voorbereiding hier.');
}

// --- Start ---

$('previous').onclick = () => moveMonth(-1);
$('following').onclick = () => moveMonth(1);
$('add').onclick = () => editItem();
$('add-day').onclick = () => editItem(undefined, { type: 'deadline', start: `${selectedDay}T09:00` });
$('cancel').onclick = () => $('dialog').close();
$('form').elements.type.onchange = showFields;

onChange(() => {
  renderNext();
  renderMonth();
  renderLists();
});

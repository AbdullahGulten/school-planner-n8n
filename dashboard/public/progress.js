// Learning goal: finish at least 80% of the tasks on the planned day or earlier.
import { onChange, state } from './state.js';
import { $, dayKey, element, formatDate, say } from './ui.js';

const GOAL = 80;
export const COUNTED = ['taak', 'deadline'];

const isOnTime = (item) => item.afgerondOp <= dayKey(item.start);

// Finished tasks count, and open ones as soon as their day has passed.
function measure(items) {
  const today = dayKey(new Date());
  const done = items.filter((item) => item.status !== 'open' && item.afgerondOp);
  const overdue = items.filter((item) => item.status === 'open' && dayKey(item.start) < today);
  const onTime = done.filter(isOnTime);
  const total = done.length + overdue.length;
  return { onTime, late: [...done.filter((item) => !isOnTime(item)), ...overdue], total, percent: total && Math.round((onTime.length / total) * 100) };
}

// { sprint number: items }. An item without a number belongs to the current sprint.
// Internship items have a group of their own and do not count for school.
function perSprint() {
  const { items, sprint } = state.agenda;
  return Object.groupBy(items.filter(({ type, groep }) => COUNTED.includes(type) && groep !== 'stage'), (item) => item.sprint ?? sprint.nummer ?? 0);
}

const summary = ({ onTime, total, percent }) => `${onTime.length} van ${total} taken op tijd (${percent}%)`;

function evidence() {
  const number = state.agenda.sprint.nummer;
  const result = measure(perSprint()[number] ?? []);
  const line = (item) => `- ${item.titel}: gepland ${formatDate(item.start)}, ${item.afgerondOp ? `afgerond ${formatDate(`${item.afgerondOp}T12:00`)}` : 'nog niet afgerond'}`;
  return [
    `Sprint ${number}: ${summary(result)}. Mijn doel is minimaal ${GOAL}%.`,
    ...(result.onTime.length ? ['', 'Op tijd:', ...result.onTime.map(line)] : []),
    ...(result.late.length ? ['', 'Te laat:', ...result.late.map(line)] : []),
  ].join('\n');
}

function render() {
  const sprints = perSprint();
  const number = state.agenda.sprint.nummer ?? 0;
  const { total, percent, ...rest } = measure(sprints[number] ?? []);
  $('goal-bar').value = percent;
  $('goal-text').textContent = total
    ? `${summary({ total, percent, ...rest })}. ${percent >= GOAL ? 'Je haalt je doel.' : `Je doel is ${GOAL}%.`}`
    : 'Nog niets te meten. Plan taken en vink ze af op de dag dat ze klaar zijn.';
  $('copy-evidence').disabled = !total;

  const earlier = Object.entries(sprints).filter(([sprint]) => Number(sprint) !== number)
    .map(([sprint, items]) => [sprint, measure(items)]).filter(([, result]) => result.total);
  $('goal-earlier').replaceChildren(...earlier.map(([sprint, result]) => element('li', { className: 'soft', text: `Sprint ${sprint}: ${summary(result)}` })));
}

$('copy-evidence').onclick = async () => {
  try {
    await navigator.clipboard.writeText(evidence());
    say($('goal-message'), 'Gekopieerd. Plak het in je leiderschapsplan of Portflow.', 'message good');
  } catch {
    say($('goal-message'), 'Kopiëren is niet gelukt.', 'message bad');
  }
};
onChange(render);

// Starts the planner, follows the run and shows the costs of this month.
import { call, isChanged } from './state.js';
import { $, formatMoment, say } from './ui.js';

const BUSY = ['Running', 'Processing'];
const CHECK_EVERY = 10_000;
const money = (amount, currency) => new Intl.NumberFormat('nl-NL', { style: 'currency', currency }).format(amount);

let reload;

async function follow(wasBusy = false) {
  const { status, start } = await call('GET', '/api/run');
  const busy = BUSY.includes(status);
  $('run').disabled = busy;
  if (busy) {
    say($('run-message'), 'De planner is bezig. Dit duurt 1 tot 3 minuten.', 'soft');
    setTimeout(() => follow(true).catch(showError), CHECK_EVERY);
  } else if (status) {
    const good = status === 'Succeeded';
    say($('run-message'), `Laatste run: ${formatMoment(start)}, ${good ? 'gelukt' : 'mislukt'}.`, good ? 'soft' : 'bad');
    if (wasBusy) await reload();
  } else {
    say($('run-message'), 'De planner heeft nog niet gedraaid.', 'soft');
  }
}

function showError(error) {
  $('run').disabled = false;
  say($('run-message'), error.message, 'bad');
}

async function showCosts() {
  try {
    const { azure, claude, counted } = await call('GET', '/api/costs');
    $('cost-claude').textContent = !counted ? 'nog niet geteld' : claude === null ? 'onbekend model' : money(claude, 'USD');
    $('cost-azure').textContent = azure ? money(azure.amount, azure.currency ?? 'EUR') : 'nog geen cijfers';
  } catch (error) {
    $('cost-azure').textContent = error.message;
  }
}

// `onFinished` runs when a run is done, to show the new results.
export function startPlanner(onFinished) {
  reload = async () => { await onFinished(); await showCosts(); };
  follow().catch(showError);
  showCosts();
}

$('run').onclick = async () => {
  if (isChanged()) return say($('run-message'), 'Sla eerst je wijzigingen op.', 'bad');
  $('run').disabled = true;
  say($('run-message'), 'De planner wordt gestart…', 'soft');
  try {
    await call('POST', '/api/run');
    setTimeout(() => follow(true).catch(showError), CHECK_EVERY);
  } catch (error) {
    showError(error);
  }
  return undefined;
};

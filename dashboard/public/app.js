// Starts the page: loads everything, switches tabs and saves.
import { loadGitlab, showResults } from './agenda.js';
import { startPlanner } from './planner.js';
import { fillFields } from './profile.js';
import { call, isChanged, onChange, refresh, state } from './state.js';
import { showSecrets } from './tokens.js';
import { $, say } from './ui.js';

const UNSAVED = 'Je hebt wijzigingen die nog niet zijn opgeslagen.';
const TABS = ['agenda', 'tokens', 'profile'];

function showTab() {
  const current = TABS.find((tab) => `#${tab}` === location.hash) ?? TABS[0];
  for (const tab of TABS) {
    $(tab).hidden = tab !== current;
    const link = document.querySelector(`nav a[href="#${tab}"]`);
    if (tab === current) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  scrollTo(0, 0);
}

function showTheme() {
  $('theme-button').ariaLabel = window.theme.isDark ? 'Naar licht thema' : 'Naar donker thema';
}

async function load() {
  const result = await call('GET', '/api/planning');
  const { agenda, version, calendar } = result;
  Object.assign(state, { agenda, version, calendar });
  agenda.semester ??= {};
  agenda.sprint ??= {};
  agenda.sprint.doelen ??= [];
  fillFields(); // also adds missing parts, so this goes before `saved`
  state.saved = JSON.stringify(agenda);
  showSecrets(result.secrets);
  showResults(result.results);
  $('calendar-note').textContent = result.calendarFailed
    ? 'De DLO-kalender kon bij de laatste run niet gelezen worden. Controleer de iCal-link bij Tokens en links.'
    : 'Stand van de laatste run.';
  refresh();
  $('content').hidden = false;
  $('status').hidden = true;
  loadGitlab();
  startPlanner(showNewResults);
}

// After a run: new results and calendar items, without touching unsaved changes.
async function showNewResults() {
  const { calendar, results } = await call('GET', '/api/planning');
  state.calendar = calendar;
  showResults(results);
  refresh();
}

async function save() {
  $('save').disabled = true;
  say($('bar-text'), 'Bezig met opslaan…');
  const text = JSON.stringify(state.agenda);
  const gitlabBefore = JSON.stringify(JSON.parse(state.saved).semester.gitlab);
  try {
    ({ version: state.version } = await call('PUT', '/api/agenda', { agenda: state.agenda, version: state.version }));
    state.saved = text;
    refresh();
    say($('status'), `Opgeslagen om ${new Date().toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' })}.`, 'good');
    $('status').hidden = false;
    if (JSON.stringify(state.agenda.semester.gitlab) !== gitlabBefore) loadGitlab();
  } catch (error) {
    say($('bar-text'), error.message, 'bad');
  }
  $('save').disabled = false;
}

onChange(() => {
  $('bar').hidden = !isChanged();
  say($('bar-text'), UNSAVED);
});
$('save').onclick = save;
$('undo').onclick = () => {
  state.agenda = JSON.parse(state.saved);
  fillFields();
  refresh();
};
$('theme-button').onclick = () => {
  window.theme.toggle();
  showTheme();
};
window.onhashchange = showTab;
window.onbeforeunload = (event) => { if (!$('bar').hidden) event.preventDefault(); };

showTab();
showTheme();
load().catch((error) => say($('status'), error.message, 'bad'));

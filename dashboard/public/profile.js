// The profile tab: theme, semester, sprint and learning stories.
import { call, change, onChange, state } from './state.js';
import { $, element, say, toLines } from './ui.js';

// --- Fields, linked to the planning through data-field ---

function findField(input) {
  const path = input.dataset.field.split('.');
  const key = path.pop();
  return { parent: path.reduce((object, name) => (object[name] ??= {}), state.agenda), key };
}

export function fillFields() {
  for (const input of document.querySelectorAll('[data-field]')) {
    const { parent, key } = findField(input);
    const value = parent[key] ?? '';
    input.value = Array.isArray(value) ? value.join('\n') : value;
  }
  renderStories();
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

// --- Learning stories ---

const stories = () => state.agenda.sprint.learningStories ?? [];

function setStories(list) {
  change(() => { state.agenda.sprint.learningStories = list.length ? list : undefined; });
  renderStories();
}

function storyCard(story) {
  const text = element('textarea', { value: story.tekst, ariaLabel: `Tekst van ${story.naam}`, maxLength: 20_000 });
  text.oninput = () => change(() => { story.tekst = text.value; });
  const remove = element('button', { text: 'Verwijderen', className: 'danger', onclick: () => setStories(stories().filter((other) => other !== story)) });
  return element('div', { className: 'story' }, element('div', { className: 'head' }, element('strong', { text: story.naam }), remove), text);
}

function renderStories() {
  $('stories').replaceChildren(...stories().map(storyCard));
}

async function toBase64(file) {
  const url = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('Het bestand kan niet gelezen worden.'));
    reader.readAsDataURL(file);
  });
  return url.slice(url.indexOf(',') + 1);
}

async function addStories(files) {
  const message = $('story-message');
  say(message, 'Bezig met lezen…', 'message');
  for (const file of files) {
    try {
      const { text } = await call('POST', '/api/docx', { data: await toBase64(file) });
      const story = { naam: file.name.replace(/\.docx$/i, ''), tekst: text.slice(0, 20_000) };
      setStories([...stories().filter(({ naam }) => naam !== story.naam), story]);
      say(message, 'Gelezen. Controleer de tekst hieronder en klik daarna op Opslaan.', 'message good');
    } catch (error) {
      say(message, `${file.name}: ${error.message}`, 'message bad');
      return;
    }
  }
}

// --- Start ---

$('profile').addEventListener('input', ({ target }) => { if (target.dataset.field) readField(target); });
$('story-file').onchange = async ({ target }) => {
  await addStories([...target.files]);
  target.value = '';
};
$('theme').value = window.theme.standard;
$('theme').onchange = ({ target }) => { window.theme.standard = target.value; };
onChange(() => { $('story-empty').hidden = stories().length > 0; });

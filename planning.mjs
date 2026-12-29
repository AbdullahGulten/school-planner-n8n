// Change the online planning from the command line (sign in once with: az login).
//   node planning.mjs                               what is open
//   node planning.mjs taak "Titel" 2027-01-04       add a task; add --stage for the internship
//   node planning.mjs klaar <id>                    tick off
//   node planning.mjs wijzig changes.json           several changes; shows them only, --opslaan saves
import { readFileSync } from 'node:fs';
import { readAgenda, saveAgenda, checkAgenda } from './dashboard/agenda.mjs';
import { hash } from './dashboard/azure.mjs';
import { applyChanges, dayKey } from './dashboard/changes.mjs';

const options = process.argv.slice(2).filter((word) => word.startsWith('--'));
const [command = 'lijst', ...rest] = process.argv.slice(2).filter((word) => !word.startsWith('--'));

function readChanges() {
  if (command === 'taak') return [{ actie: 'toevoegen', titel: rest[0], start: rest[1], ...(options.includes('--stage') && { groep: 'stage' }) }];
  if (command === 'klaar') return [{ actie: 'afvinken', id: rest[0] }];
  if (command === 'wijzig') return JSON.parse(readFileSync(rest[0], 'utf8').replace(/^\uFEFF/, ''));
  throw new Error('Gebruik: node planning.mjs [lijst | taak | klaar | wijzig]');
}

function list({ items }) {
  const today = dayKey(new Date());
  const open = items.filter(({ status }) => status === 'open').sort((a, b) => new Date(a.start) - new Date(b.start));
  for (const { id, type, titel, start, eind, groep } of open) {
    const late = dayKey(eind ?? start) < today ? ' (te laat)' : '';
    console.log(`${dayKey(start)}  ${(groep ?? type).padEnd(8)}  ${titel}${late}  [${id}]`);
  }
}

try {
  const { text, agenda } = await readAgenda();
  if (command === 'lijst') list(agenda);
  else {
    const changed = applyChanges(agenda, readChanges());
    checkAgenda(changed.agenda);
    console.log(changed.lines.join('\n'));
    if (command === 'wijzig' && !options.includes('--opslaan')) console.log('\nNog niet opgeslagen. Voeg --opslaan toe om dit te bewaren.');
    else {
      await saveAgenda(changed.agenda, hash(text));
      console.log('\nOpgeslagen. De vorige versie staat in systeem/agenda-vorige.json.');
    }
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}

import assert from 'node:assert/strict';
import { test } from 'node:test';

const { applyChanges, toMoment } = await import('../dashboard/changes.mjs');
const agenda = () => ({ sprint: { nummer: 4, doelen: [] }, items: [{ id: 'a', type: 'taak', titel: 'A', start: '2027-01-04T21:00:00+01:00', status: 'open' }] });

test('adds a task for the end of the day, in the current sprint', () => {
  const { agenda: result } = applyChanges(agenda(), [{ actie: 'toevoegen', titel: 'B', start: '2027-01-05' }]);
  assert.deepEqual(result.items[1], { id: 'b', type: 'taak', details: '', onderwerpen: [], sprint: 4, titel: 'B', start: toMoment('2027-01-05 21:00'), status: 'open' });
});
test('does not add the same item twice, and gives equal titles their own id', () => {
  const { agenda: result } = applyChanges(agenda(), [
    { actie: 'toevoegen', titel: 'A', start: '2027-01-04' }, { actie: 'toevoegen', titel: 'A', start: '2027-01-05' },
  ]);
  assert.deepEqual(result.items.map(({ id }) => id), ['a', 'a-2']);
});
test('ticks off, reopens, changes and removes', () => {
  const day = new Date('2027-01-04T12:00');
  const run = (...changes) => applyChanges(agenda(), changes, day).agenda.items;
  assert.equal(run({ actie: 'afvinken', id: 'a' })[0].afgerondOp, '2027-01-04');
  assert.equal(run({ actie: 'afvinken', id: 'a' }, { actie: 'heropenen', id: 'a' })[0].status, 'open');
  assert.equal(run({ actie: 'aanpassen', id: 'a', titel: 'C' })[0].titel, 'C');
  assert.equal(run({ actie: 'verwijderen', id: 'a' }).length, 0);
});
test('refuses mistakes and leaves the original alone', () => {
  const original = agenda();
  for (const change of [
    { actie: 'afvinken', id: 'x' }, { actie: 'weg', id: 'a' }, { actie: 'aanpassen', id: 'a', status: 'klaar' },
    { actie: 'toevoegen', titel: 'B', start: '2027-02-30' }, { actie: 'toevoegen', titel: 'B' },
  ]) assert.throws(() => applyChanges(original, [change]));
  applyChanges(original, [{ actie: 'verwijderen', id: 'a' }]);
  assert.equal(original.items.length, 1);
});

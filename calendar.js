// Combines agenda.json with the school calendar (an iCal feed, such as Brightspace).
// The result goes to systeem/planning.json, so your own agenda.json never changes.
const fs = require('node:fs');
const path = require('node:path');

const { FILES, ICAL_URL } = process.env;
const AGENDA = path.join(FILES, 'agenda.json');
const PLANNING = path.join(FILES, 'systeem', 'planning.json');

// --- iCal to planning items ---

const unescape = (text) => text.replace(/\\([nN,;\\])/g, (_, char) => (/n/i.test(char) ? '\n' : char)).trim();

// Dates come as 20270111T060000Z (UTC), 20270111T070000 (local) or 20270111 (whole day).
// The container runs in Dutch time, so "local" is right here.
function toDate(value) {
  const [, year, month, day, hour = 0, minute = 0, second = 0, utc] =
    value.match(/^(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)(\d\d)(Z)?)?$/) ?? [];
  if (!year) return undefined;
  const parts = [year, month - 1, day, hour, minute, second].map(Number);
  return utc ? new Date(Date.UTC(...parts)) : new Date(...parts);
}

function parseEvents(ics) {
  if (!ics.includes('BEGIN:VCALENDAR')) throw new Error('this is not an iCal feed');
  const lines = ics.replace(/\r?\n[ \t]/g, '').split(/\r?\n/); // long lines are folded
  const events = [];
  let event;
  let nested = 0; // a reminder inside an event has its own fields
  for (const line of lines) {
    if (line === 'BEGIN:VEVENT') event = {};
    else if (line === 'END:VEVENT') { events.push(event); event = undefined; }
    else if (event && line.startsWith('BEGIN:')) nested++;
    else if (event && line.startsWith('END:')) nested--;
    else if (event && nested === 0) {
      const [, name, value] = line.match(/^([A-Z-]+)(?:;(?:"[^"]*"|[^":])*)?:(.*)$/) ?? [];
      if (name) event[name] = value;
    }
  }
  return events;
}

function typeOf(title, isDue) {
  if (/\b(reces|\w*reces|\w*vakantie|holidays?)\b/i.test(title)) return 'vrij';
  if (/\b(\w*toets|tentamen|exam|test|quiz)\b/i.test(title)) return 'toets';
  return isDue ? 'deadline' : 'afspraak';
}

function toItem(event) {
  const start = toDate(event.DTSTART ?? '');
  const summary = unescape(event.SUMMARY ?? '');
  // Brightspace also lists when something opens; only the end matters here.
  if (!start || !summary || event.STATUS === 'CANCELLED' || /[-–] (Available|Availability Starts)$/i.test(summary)) return undefined;
  const title = summary.replace(/ [-–] (Due|Availability Ends)$/i, '');
  const wholeDay = /^\d{8}$/.test(event.DTSTART);
  const end = toDate(event.DTEND ?? '');
  return {
    id: `dlo-${(event.UID ?? title).replace(/[^a-z0-9]+/gi, '-').slice(0, 60)}`,
    type: typeOf(title, title !== summary),
    titel: title,
    start: start.toISOString(),
    // A whole-day event ends at the start of the next day.
    ...(end && { eind: new Date(end - (wholeDay ? 1000 : 0)).toISOString() }),
    status: 'open',
    details: unescape(event.DESCRIPTION ?? '').slice(0, 1000),
    onderwerpen: [],
    bron: 'DLO-kalender',
  };
}

// --- Combine ---

const normal = (title) => title.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
const day = (item) => new Date(item.start).toDateString();

// Your own item wins, also when it is done: it usually has more details.
// A copy made in the dashboard counts until the school moves the date.
function isKnown(item, own) {
  return own.some((other) => {
    if (other.bronId === item.id && other.bronStart === item.start) return true;
    const [a, b] = [normal(item.titel), normal(other.titel)];
    return day(item) === day(other) && (a.includes(b) || b.includes(a));
  });
}

async function readCalendar() {
  const response = await fetch(ICAL_URL, { signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new Error(`status ${response.status}`);
  const events = parseEvents(await response.text());
  // Brightspace lists one assignment as both "Due" and "Availability Ends". Keep the first.
  const due = new Set(events.map(({ SUMMARY }) => SUMMARY?.match(/^(.*) [-–] Due$/i)?.[1]).filter(Boolean));
  return events
    .filter(({ SUMMARY }) => !due.has(SUMMARY?.match(/^(.*) [-–] Availability Ends$/i)?.[1]))
    .map(toItem)
    .filter((item) => item && new Date(item.eind ?? item.start) >= new Date()); // the feed goes back years
}

async function main() {
  const agenda = JSON.parse(fs.readFileSync(AGENDA, 'utf8'));
  const planning = { ...agenda, items: [...agenda.items] };
  if (ICAL_URL) {
    try {
      const hidden = (agenda.semester?.verbergen ?? []).map(normal).filter(Boolean);
      const found = (await readCalendar())
        .filter((item) => !isKnown(item, agenda.items) && !hidden.some((word) => normal(item.titel).includes(word)));
      planning.items.push(...found);
      console.log('Calendar: items added:', found.length);
    } catch (error) {
      // Carry on with agenda.json. Never log the address: it gives access to the calendar.
      planning.kalenderfout = true;
      console.log('Calendar failed:', error.name === 'TypeError' ? 'no connection or wrong address' : error.message);
    }
  }
  fs.writeFileSync(PLANNING, JSON.stringify(planning, null, 2));
}

main();

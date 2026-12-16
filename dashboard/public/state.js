// What the page knows, and the calls to the server.
const SESSION = document.querySelector('meta[name=session]').content;

export const state = {
  agenda: undefined, // what you see, including unsaved changes
  saved: '', // what is online, as text
  version: '',
  calendar: [], // items from the school calendar
};

const listeners = [];
export const onChange = (listener) => listeners.push(listener);
export const refresh = () => listeners.forEach((listener) => listener());

export function change(action) {
  action();
  refresh();
}

export const isChanged = () => JSON.stringify(state.agenda) !== state.saved;

export async function call(method, url, body) {
  const response = await fetch(url, { method, headers: { 'X-Session': SESSION }, body: body && JSON.stringify(body) });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error);
  return result;
}

// School calendar items that you did not hide or copy to your own planning.
export function visibleCalendar() {
  const { agenda, calendar } = state;
  const hidden = agenda.semester.verbergen ?? [];
  const isCopied = (item) => agenda.items.some(({ bronId, bronStart }) => bronId === item.id && bronStart === item.start);
  return calendar.filter((item) => !hidden.includes(item.titel) && !isCopied(item));
}

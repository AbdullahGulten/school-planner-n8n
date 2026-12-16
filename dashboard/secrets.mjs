// The secrets you can change, each with a check that runs before saving.
// A check only reads: it posts nothing and costs nothing.
import { setting } from './azure.mjs';

const get = (url, headers = {}) => fetch(url, { headers, signal: AbortSignal.timeout(20_000) });

// Each check returns a message if something is wrong.
export const SECRETS = [
  {
    name: 'gitlab-token',
    label: 'GitLab-token',
    help: 'fine-grained, met alleen Read op Work Item en Merge Request',
    async check(value, agenda) {
      const projects = agenda.semester?.gitlab?.projecten ?? [];
      if (!projects.length) return 'Vul eerst een GitLab-project in en sla dat op.';
      for (const project of projects) {
        for (const kind of ['issues', 'merge_requests']) {
          const url = `${setting('gitlab_url') ?? 'https://gitlab.com'}/api/v4/projects/${encodeURIComponent(project)}/${kind}?per_page=1`;
          const { ok, status } = await get(url, { 'PRIVATE-TOKEN': value });
          if (!ok) return `GitLab weigert dit token voor ${kind} van ${project} (status ${status}).`;
        }
      }
      return undefined;
    },
  },
  {
    name: 'ical-url',
    label: 'iCal-link van de DLO',
    help: 'in de DLO bij Calendar, Subscribe',
    async check(value) {
      if (!value.startsWith('https://')) return 'De link moet met https:// beginnen.';
      const response = await get(value);
      const isCalendar = response.ok && (await response.text()).includes('BEGIN:VCALENDAR');
      return isCalendar ? undefined : 'Achter deze link staat geen agenda.';
    },
  },
  {
    name: 'discord-webhook-url',
    label: 'Discord-webhook',
    help: 'in Discord bij Kanaalinstellingen, Integraties',
    async check(value) {
      if (!value.startsWith('https://discord.com/api/webhooks/')) return 'Een webhook begint met https://discord.com/api/webhooks/.';
      return (await get(value)).ok ? undefined : 'Discord kent deze webhook niet.';
    },
  },
  {
    name: 'anthropic-api-key',
    label: 'Claude API-key',
    help: 'begint met sk-ant-',
    async check(value) {
      if (!value.startsWith('sk-ant-')) return 'Een Claude API-key begint met sk-ant-.';
      const { ok, status } = await get('https://api.anthropic.com/v1/models', { 'x-api-key': value, 'anthropic-version': '2023-06-01' });
      return ok ? undefined : `Claude weigert deze key (status ${status}).`;
    },
  },
];

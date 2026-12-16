// Sends a short overview of the next 7 days and GitLab, by mail and to Discord.
// Every new result is attached as a page, with a practice test you can click through.
// Each channel remembers what it sent, so if one fails only that one tries again.
const fs = require('node:fs');
const path = require('node:path');
const { readGitlab } = require('./gitlab.js');

const { FILES, MAIL_ENDPOINT, MAIL_FROM, MAIL_TO, DISCORD_WEBHOOK_URL } = process.env;
const { GITLAB_URL, GITLAB_TOKEN } = process.env;
const { AZURE_CLIENT_ID, IDENTITY_ENDPOINT, IDENTITY_HEADER } = process.env;
const RESULTS = path.join(FILES, 'resultaten');
const SENT = path.join(FILES, 'systeem', 'verzonden.json');
const OLD_SENT = path.join(FILES, 'systeem', 'gemaild.json');
const ICONS = { taak: '✏️', toets: '📝', deadline: '📌', sprint: '🏁', vrij: '🌴', afspraak: '📅' };
const WORK = ['taak', 'toets', 'deadline', 'sprint'];
const DAYS = 7;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const readJson = (file, fallback) => (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : fallback);
const inAmsterdam = (date, locale, options) =>
  new Intl.DateTimeFormat(locale, { timeZone: 'Europe/Amsterdam', ...options }).format(date);
const dayOf = (date) => inAmsterdam(date, 'en-CA', { year: 'numeric', month: '2-digit', day: '2-digit' });

async function call(url, options) {
  const response = await fetch(url, options);
  // Never log the full address: a Discord webhook URL is a secret.
  if (!response.ok) throw new Error(`${new URL(url).host}: ${response.status} ${(await response.text()).slice(0, 300)}`);
  return response;
}

// --- What to send ---

function overview(agenda) {
  const now = new Date();
  const last = new Date(`${dayOf(now)}T12:00:00Z`);
  last.setUTCDate(last.getUTCDate() + DAYS);
  const items = agenda.items
    .filter((item) => item.status === 'open')
    .map((item) => ({ ...item, date: new Date(item.start) }))
    .filter(({ date }) => date >= now && dayOf(date) <= dayOf(last))
    .sort((a, b) => a.date - b.date);

  const lines = [];
  let day;
  for (const item of items) {
    if (dayOf(item.date) !== day) {
      day = dayOf(item.date);
      lines.push('', `**${inAmsterdam(item.date, 'nl-NL', { weekday: 'long', day: 'numeric', month: 'long' })}**`, '');
    }
    const text = item.type === 'vrij'
      ? `${item.titel} (t/m ${inAmsterdam(new Date(item.eind ?? item.start), 'nl-NL', { day: 'numeric', month: 'long' })})`
      : `${inAmsterdam(item.date, 'nl-NL', { hour: '2-digit', minute: '2-digit' })} ${item.titel}`;
    lines.push(`- ${ICONS[item.type] ?? '•'} ${text}`);
  }
  return {
    text: lines.length ? ['# Komende 7 dagen', ...lines].join('\n') : '',
    // Holidays and appointments are shown, but are no reason to send a message.
    due: items.some(({ type }) => WORK.includes(type)),
  };
}

// Titles of project issues only go in the mail. Discord gets the numbers.
function gitlabSection(found, error) {
  if (error) return { mail: '# GitLab\n\nGitLab kon vandaag niet gelezen worden.', discord: '', state: undefined };
  if (!found) return { mail: '', discord: '', state: undefined };
  const block = (title, items, sign) => (items.length
    ? ['', `**${title}**`, '', ...items.map((item) =>
      `- [${sign}${item.iid}](${item.web_url}) ${item.title}${item.due_date ? ` (voor ${item.due_date})` : ''}`)]
    : []);
  const { issues, mergeRequests, reviews, openIssues, openMergeRequests } = found;
  return {
    mail: [
      '# GitLab',
      ...block('Jouw issues', issues, '#'),
      ...block('Jouw merge requests', mergeRequests, '!'),
      ...block('Wacht op jouw review', reviews, '!'),
      '',
      `In totaal open: ${openIssues} issues en ${openMergeRequests} merge requests.`,
    ].join('\n'),
    discord: `**GitLab, voor jou:** issues ${issues.length}, merge requests ${mergeRequests.length}, reviews ${reviews.length}`,
    state: [...issues, ...mergeRequests, ...reviews].map((item) => item.web_url).sort().join(' '),
  };
}

// The result starts with a "Kort" part for the message; a test ends with a ```quiz block.
function parseResult(name, raw) {
  let text = raw.trim();
  let quiz = [];
  const block = text.match(/```quiz\s*\n([\s\S]*?)\n```/);
  if (block) {
    try {
      const questions = JSON.parse(block[1]);
      const valid = (q) => q.vraag && (q.opties ? Boolean(q.opties[q.goed]) : Boolean(q.antwoord));
      if (!Array.isArray(questions) || !questions.every(valid)) throw new Error('a question is not complete');
      quiz = questions;
      text = text.replace(block[0], () => '').trim();
    } catch (error) {
      console.log(`${name}: practice test is shown as text:`, error.message);
    }
  }
  return {
    name,
    quiz,
    text,
    title: text.match(/^# (.+)$/m)?.[1].trim() ?? name,
    short: text.match(/^## Kort\s*\n([\s\S]*?)(?=^#|(?![\s\S]))/m)?.[1].trim() ?? '',
  };
}

function newResults(sentFiles) {
  return fs.readdirSync(RESULTS)
    .filter((name) => name.endsWith('.md') && !sentFiles.includes(name))
    .sort()
    .map((name) => parseResult(name, fs.readFileSync(path.join(RESULTS, name), 'utf8')));
}

// --- Pages ---

// markdown-it ships with n8n and escapes raw HTML. Without it, the mail is plain text.
function toHtml(markdown) {
  try {
    const modules = '/usr/local/lib/node_modules/n8n/node_modules/.pnpm';
    const folder = fs.readdirSync(modules).find((name) => /^markdown-it@\d/.test(name));
    const MarkdownIt = require(path.join(modules, folder, 'node_modules', 'markdown-it'));
    return new MarkdownIt()
      .render(markdown.replace(/^(\s*[-*] )\[ \] /gm, '$1☐ ').replace(/^(\s*[-*] )\[x\] /gim, '$1☑ '))
      .replaceAll('<table>', '<table border="1" cellpadding="6" style="border-collapse:collapse">');
  } catch {
    return undefined;
  }
}

// One file per result that works without internet. Saved next to the Markdown file.
function toPage({ name, title, text, quiz }) {
  const escape = (value) => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;');
  const parts = {
    __TITLE__: escape(title),
    __BODY__: toHtml(text) ?? `<pre>${escape(text)}</pre>`,
    __QUIZ__: JSON.stringify({ id: name, vragen: quiz }).replaceAll('<', '\\u003c'),
  };
  const page = fs.readFileSync(path.join(__dirname, 'page.html'), 'utf8')
    .replace(/__(TITLE|BODY|QUIZ)__/g, (key) => parts[key]);
  const file = name.replace(/\.md$/, '.html');
  fs.writeFileSync(path.join(RESULTS, file), page);
  return { file, page };
}

// --- Mail ---

// Signs in with the container's managed identity, so there is no mail password.
async function getToken() {
  const query = new URLSearchParams({
    resource: 'https://communication.azure.com',
    'api-version': '2019-08-01',
    client_id: AZURE_CLIENT_ID,
  });
  const response = await call(`${IDENTITY_ENDPOINT}?${query}`, { headers: { 'X-IDENTITY-HEADER': IDENTITY_HEADER } });
  return (await response.json()).access_token;
}

async function sendMail({ week, gitlab, results, calendarFailed }) {
  const ready = results.map(({ title, short, quiz }) =>
    `**${title}**${quiz.length ? ` (oefentoets met ${quiz.length} vragen)` : ''}\n\n${short}`);
  const plainText = [
    week,
    ready.length ? `# Nieuw klaargezet\n\nAlles staat in de bijlage. Download die en open hem in je browser.\n\n${ready.join('\n\n')}` : '',
    gitlab.mail,
    calendarFailed ? 'Let op: de DLO-kalender kon niet gelezen worden. Je ziet alleen je eigen agenda.' : '',
  ].filter(Boolean).join('\n\n');
  const html = toHtml(plainText);
  const style = 'font-family:Segoe UI,Arial,sans-serif;font-size:15px;line-height:1.5;max-width:720px';
  const subject = {
    0: week ? 'komende 7 dagen' : 'GitLab',
    1: results[0]?.title,
  }[results.length] ?? `${results.length} nieuwe bestanden`;
  const headers = { Authorization: `Bearer ${await getToken()}`, 'Content-Type': 'application/json' };
  const response = await call(`${MAIL_ENDPOINT}/emails:send?api-version=2023-03-31`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      senderAddress: MAIL_FROM,
      recipients: { to: [{ address: MAIL_TO }] },
      content: { subject: `Schoolplanner: ${subject}`, plainText, html: html && `<div style="${style}">${html}</div>` },
      attachments: results.map(toPage).map(({ file, page }) => ({
        name: file,
        contentType: 'text/html',
        contentInBase64: Buffer.from(page).toString('base64'),
      })),
    }),
  });

  // Azure accepts the mail first and sends it after that.
  const { id } = await response.json();
  let status = 'Running';
  for (let i = 0; i < 40 && !['Succeeded', 'Failed', 'Canceled'].includes(status); i++) {
    await sleep(3000);
    const check = await call(`${MAIL_ENDPOINT}/emails/operations/${id}?api-version=2023-03-31`, { headers });
    const result = await check.json();
    status = result.status;
    if (result.error) console.log(result.error.code, result.error.message);
  }
  if (status !== 'Succeeded') throw new Error(`mail status: ${status}`);
}

// --- Discord: short message, results as attachments ---

async function sendDiscord({ week, gitlab, results }) {
  const ready = results.map(({ title }) => `- ${title}`);
  let content = [week, ready.length ? `**Nieuw klaargezet**\n${ready.join('\n')}` : '', gitlab.discord].filter(Boolean).join('\n\n');
  if (content.length > 2000) content = `${content.slice(0, 1990)}…`;

  // Discord allows 10 files per message.
  for (let i = 0; i === 0 || i < results.length; i += 10) {
    const form = new FormData();
    const message = { username: 'Schoolplanner', allowed_mentions: { parse: [] } };
    form.set('payload_json', JSON.stringify(i === 0 ? { ...message, content } : message));
    results.slice(i, i + 10).map(toPage).forEach(({ file, page }, n) =>
      form.set(`files[${n}]`, new Blob([page], { type: 'text/html' }), file));
    await call(`${DISCORD_WEBHOOK_URL}?wait=true`, { method: 'POST', body: form });
  }
}

async function main() {
  const today = dayOf(new Date());
  const agenda = readJson(path.join(FILES, 'systeem', 'planning.json'), { items: [] });
  const { text: week, due } = overview(agenda);
  const sent = readJson(SENT, {});
  let failed = false;

  let gitlab;
  try {
    gitlab = gitlabSection(await readGitlab(agenda.semester?.gitlab, { url: GITLAB_URL, token: GITLAB_TOKEN }));
  } catch (error) {
    console.log('GitLab failed:', error.message);
    gitlab = gitlabSection(undefined, error);
  }

  for (const [channel, enabled, send] of [['mail', MAIL_TO, sendMail], ['discord', DISCORD_WEBHOOK_URL, sendDiscord]]) {
    if (!enabled) continue;
    const before = sent[channel] ?? { files: readJson(OLD_SENT, []), day: '' };
    const results = newResults(before.files);
    const changed = gitlab.state !== undefined && gitlab.state !== (before.gitlab ?? '');
    const dueToday = due && before.day !== today;
    if (!dueToday && !changed && results.length === 0) {
      console.log(`${channel}: nothing to send.`);
      continue;
    }
    try {
      await send({ week, gitlab, results, calendarFailed: agenda.kalenderfout });
      sent[channel] = {
        files: [...before.files, ...results.map(({ name }) => name)],
        day: due ? today : before.day,
        gitlab: gitlab.state ?? before.gitlab,
      };
      fs.writeFileSync(SENT, JSON.stringify(sent, null, 2));
      console.log(`${channel}: sent, new files: ${results.length}`);
    } catch (error) {
      failed = true;
      console.log(`${channel}: failed, the next run tries again:`, error.message);
    }
  }
  process.exit(failed ? 1 : 0);
}

main();

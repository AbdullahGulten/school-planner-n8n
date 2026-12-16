// Sends an overview of the next 7 days plus every new result, by mail and to Discord.
// Each channel remembers what it sent, so if one fails only that one tries again.
const fs = require('node:fs');
const path = require('node:path');

const { FILES, MAIL_ENDPOINT, MAIL_FROM, MAIL_TO, DISCORD_WEBHOOK_URL } = process.env;
const { AZURE_CLIENT_ID, IDENTITY_ENDPOINT, IDENTITY_HEADER } = process.env;
const RESULTS = path.join(FILES, 'resultaten');
const SENT = path.join(FILES, 'systeem', 'verzonden.json');
const OLD_SENT = path.join(FILES, 'systeem', 'gemaild.json');
const ICONS = { toets: '📝', deadline: '📌', sprint: '🏁' };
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

function overview() {
  const now = new Date();
  const last = new Date(`${dayOf(now)}T12:00:00Z`);
  last.setUTCDate(last.getUTCDate() + DAYS);
  const items = readJson(path.join(FILES, 'agenda.json'), { items: [] }).items
    .filter((item) => item.status === 'open')
    .map((item) => ({ ...item, date: new Date(item.start) }))
    .filter(({ date }) => date >= now && dayOf(date) <= dayOf(last))
    .sort((a, b) => a.date - b.date);
  if (items.length === 0) return '';

  const lines = ['# Komende 7 dagen'];
  let day;
  for (const item of items) {
    if (dayOf(item.date) !== day) {
      day = dayOf(item.date);
      lines.push('', `**${inAmsterdam(item.date, 'nl-NL', { weekday: 'long', day: 'numeric', month: 'long' })}**`, '');
    }
    const time = inAmsterdam(item.date, 'nl-NL', { hour: '2-digit', minute: '2-digit' });
    lines.push(`- ${ICONS[item.type] ?? '•'} ${time} ${item.titel}`);
  }
  return lines.join('\n');
}

function newResults(sentFiles) {
  return fs.readdirSync(RESULTS)
    .filter((name) => name.endsWith('.md') && !sentFiles.includes(name))
    .sort()
    .map((name) => {
      const text = fs.readFileSync(path.join(RESULTS, name), 'utf8').trim();
      return { name, text, title: text.match(/^#+\s+(.+)$/m)?.[1].trim() ?? name };
    });
}

// --- Mail: everything in full ---

// markdown-it ships with n8n and escapes raw HTML. Without it, the mail is plain text.
function toHtml(markdown) {
  try {
    const modules = '/usr/local/lib/node_modules/n8n/node_modules/.pnpm';
    const folder = fs.readdirSync(modules).find((name) => /^markdown-it@\d/.test(name));
    const MarkdownIt = require(path.join(modules, folder, 'node_modules', 'markdown-it'));
    const body = new MarkdownIt()
      .render(markdown.replace(/^(\s*[-*] )\[ \] /gm, '$1☐ ').replace(/^(\s*[-*] )\[x\] /gim, '$1☑ '))
      .replaceAll('<table>', '<table border="1" cellpadding="6" style="border-collapse:collapse">');
    return `<div style="font-family:Segoe UI,Arial,sans-serif;font-size:15px;line-height:1.5;max-width:720px">${body}</div>`;
  } catch {
    return undefined;
  }
}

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

async function sendMail(week, results) {
  const plainText = [week, ...results.map(({ text }) => text)].filter(Boolean).join('\n\n---\n\n');
  const subject = {
    0: 'komende 7 dagen',
    1: results[0]?.title,
  }[results.length] ?? `${results.length} nieuwe bestanden`;
  const headers = { Authorization: `Bearer ${await getToken()}`, 'Content-Type': 'application/json' };
  const response = await call(`${MAIL_ENDPOINT}/emails:send?api-version=2023-03-31`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      senderAddress: MAIL_FROM,
      recipients: { to: [{ address: MAIL_TO }] },
      content: { subject: `Schoolplanner: ${subject}`, plainText, html: toHtml(plainText) },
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

async function sendDiscord(week, results) {
  const ready = results.map(({ title }) => `- ${title}`);
  let content = [week, ready.length ? `**Nieuw klaargezet**\n${ready.join('\n')}` : ''].filter(Boolean).join('\n\n');
  if (content.length > 2000) content = `${content.slice(0, 1990)}…`;

  // Discord allows 10 files per message.
  for (let i = 0; i === 0 || i < results.length; i += 10) {
    const form = new FormData();
    const message = { username: 'Schoolplanner', allowed_mentions: { parse: [] } };
    form.set('payload_json', JSON.stringify(i === 0 ? { ...message, content } : message));
    results.slice(i, i + 10).forEach(({ name, text }, n) => form.set(`files[${n}]`, new Blob([text]), name));
    await call(`${DISCORD_WEBHOOK_URL}?wait=true`, { method: 'POST', body: form });
  }
}

async function main() {
  const today = dayOf(new Date());
  const week = overview();
  const sent = readJson(SENT, {});
  let failed = false;

  for (const [channel, enabled, send] of [['mail', MAIL_TO, sendMail], ['discord', DISCORD_WEBHOOK_URL, sendDiscord]]) {
    if (!enabled) continue;
    const before = sent[channel] ?? { files: readJson(OLD_SENT, []), day: '' };
    const results = newResults(before.files);
    const weekToday = before.day === today ? '' : week;
    if (!weekToday && results.length === 0) {
      console.log(`${channel}: nothing to send.`);
      continue;
    }
    try {
      await send(weekToday, results);
      sent[channel] = { files: [...before.files, ...results.map(({ name }) => name)], day: weekToday ? today : before.day };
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

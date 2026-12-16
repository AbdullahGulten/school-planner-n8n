// Mails every result that was not mailed before, in one message.
// Signs in with the container's managed identity, so there is no mail password.
const fs = require('node:fs');
const path = require('node:path');

const { FILES, MAIL_ENDPOINT, MAIL_FROM, MAIL_TO, AZURE_CLIENT_ID, IDENTITY_ENDPOINT, IDENTITY_HEADER } = process.env;
const RESULTS = path.join(FILES, 'resultaten');
const SENT = path.join(FILES, 'systeem', 'gemaild.json');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function call(url, options) {
  const response = await fetch(url, options);
  if (!response.ok) throw new Error(`${new URL(url).pathname}: ${response.status} ${(await response.text()).slice(0, 300)}`);
  return response;
}

async function getToken() {
  const query = new URLSearchParams({
    resource: 'https://communication.azure.com',
    'api-version': '2019-08-01',
    client_id: AZURE_CLIENT_ID,
  });
  const response = await call(`${IDENTITY_ENDPOINT}?${query}`, { headers: { 'X-IDENTITY-HEADER': IDENTITY_HEADER } });
  return (await response.json()).access_token;
}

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

async function main() {
  const sent = fs.existsSync(SENT) ? JSON.parse(fs.readFileSync(SENT, 'utf8')) : [];
  const files = fs.readdirSync(RESULTS).filter((name) => name.endsWith('.md') && !sent.includes(name)).sort();
  if (files.length === 0) return console.log('Nothing to mail.');

  const texts = files.map((name) => fs.readFileSync(path.join(RESULTS, name), 'utf8').trim());
  const titles = texts.map((text, i) => text.match(/^#+\s+(.+)$/m)?.[1].trim() ?? files[i]);
  const plainText = texts.join('\n\n---\n\n');
  const headers = { Authorization: `Bearer ${await getToken()}`, 'Content-Type': 'application/json' };

  const response = await call(`${MAIL_ENDPOINT}/emails:send?api-version=2023-03-31`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      senderAddress: MAIL_FROM,
      recipients: { to: [{ address: MAIL_TO }] },
      content: {
        subject: files.length === 1 ? `Schoolplanner: ${titles[0]}` : `Schoolplanner: ${files.length} nieuwe bestanden`,
        plainText,
        html: toHtml(plainText),
      },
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

  fs.writeFileSync(SENT, JSON.stringify([...sent, ...files], null, 2));
  console.log('Mailed files:', files.length);
}

main().catch((error) => {
  console.log('Mail failed, the next run tries again:', error.message);
  process.exit(1);
});

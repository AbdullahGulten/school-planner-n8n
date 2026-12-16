#!/bin/sh
# Runs the school planner once in a fresh n8n container and then stops.
# The mounted folder holds agenda.json, resultaten/ and systeem/.
set -eu

# Azure starts this at 07:00 and 08:00 UTC; only one of those is 09:00 here.
# A run you start by hand at another time is never skipped.
case "$(date -u +%H:%M)" in
  07:0[0-4] | 08:0[0-4])
    if [ "$(date +%H)" != "09" ]; then echo "Not 09:00 here, skipping."; exit 0; fi ;;
esac

FILES=/home/node/.n8n-files
MEMORY="$FILES/systeem/geheugen.json"
export WORKFLOW_FILE="$FILES/systeem/workflow.json" MEMORY
export N8N_ENCRYPTION_KEY="$(node -p 'require("crypto").randomBytes(32).toString("hex")')"

mkdir -p "$FILES/resultaten" "$FILES/systeem"
umask 077

[ -f "$FILES/agenda.json" ] || cp "$FILES/systeem/agenda-start.json" "$FILES/agenda.json"
if ! node -e 'JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"))' "$FILES/agenda.json" 2> /tmp/agenda.log; then
  echo "agenda.json is not valid JSON:"
  grep SyntaxError /tmp/agenda.log
  exit 1
fi

# Add the school calendar. The workflow then reads the combined planning.
FILES="$FILES" node "$FILES/systeem/calendar.js"
unset ICAL_URL

# Put the remembered items, the chosen model and the API key into n8n's import files.
node <<'JS'
const fs = require('fs');
const { WORKFLOW_FILE, MEMORY, CLAUDE_MODEL, ANTHROPIC_API_KEY, ANTHROPIC_URL } = process.env;
const workflow = JSON.parse(fs.readFileSync(WORKFLOW_FILE, 'utf8'));
if (fs.existsSync(MEMORY)) workflow.staticData = JSON.parse(fs.readFileSync(MEMORY, 'utf8'));
for (const node of workflow.nodes) {
  if (node.parameters.fileSelector?.endsWith('/agenda.json')) {
    node.parameters.fileSelector = node.parameters.fileSelector.replace('agenda.json', 'systeem/planning.json');
  }
  if (CLAUDE_MODEL && node.type.endsWith('.lmChatAnthropic')) node.parameters.model.value = CLAUDE_MODEL;
}
fs.writeFileSync('/tmp/workflow.json', JSON.stringify([workflow]));
fs.writeFileSync('/tmp/workflow-id', workflow.id);
const data = { apiKey: ANTHROPIC_API_KEY, ...(ANTHROPIC_URL && { url: ANTHROPIC_URL }) };
fs.writeFileSync('/tmp/credentials.json', JSON.stringify([
  { id: 'anthropicschool1', name: 'Anthropic', type: 'anthropicApi', data },
]));
JS
unset ANTHROPIC_API_KEY
ID=$(cat /tmp/workflow-id)

n8n import:credentials --input=/tmp/credentials.json
rm /tmp/credentials.json
n8n import:workflow --input=/tmp/workflow.json

# The full output contains the agenda, so only log it in short form.
FAILED=
n8n execute --id="$ID" > /tmp/run.log 2>&1 || FAILED=1

# Count the tokens per month, also when the run failed: they are paid for.
FILES="$FILES" node "$FILES/systeem/usage.js" /tmp/run.log || echo "Could not count the tokens."

if [ -n "$FAILED" ]; then
  echo "Run failed:"
  grep -iE 'error|not successful' /tmp/run.log | cut -c1-300 | head -20
  exit 1
fi

# Remember what is done, so the next run does not make it again.
n8n export:workflow --id="$ID" --output=/tmp/after.json > /dev/null
node <<'JS'
const fs = require('fs');
const [workflow] = [JSON.parse(fs.readFileSync('/tmp/after.json', 'utf8'))].flat();
const memory = workflow.staticData;
if (memory) {
  fs.writeFileSync(process.env.MEMORY + '.tmp', JSON.stringify(memory, null, 2));
  fs.renameSync(process.env.MEMORY + '.tmp', process.env.MEMORY);
}
console.log('Done. Items remembered:', Object.keys(memory?.global?.gedaan ?? {}).length);
JS

if [ -n "${MAIL_TO:-}${DISCORD_WEBHOOK_URL:-}" ]; then
  FILES="$FILES" node "$FILES/systeem/notify.js"
fi

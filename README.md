# AI School Planner

An n8n workflow that reads my school planning and uses Claude to prepare study material before a test, deadline or sprint review. It runs on a schedule in Azure, so my PC can stay off.

![The n8n workflow after a successful run](images/workflow.png)

## What it does

On Monday, Tuesday, Thursday and Friday at 09:00 (Dutch time) it:

1. reads the planning from a JSON file;
2. picks everything that is due within 7 days;
3. chooses a task for each type of item:
   - **test**: a summary and a practice test you can click through
   - **deadline**: a checklist and a plan for the remaining days
   - **sprint**: what must be ready, and questions for the team
4. lets Claude write it and saves the result as a Markdown file;
5. remembers what is done, so nothing is made or paid for twice;
6. sends me a short overview by mail, and optionally to Discord: the next 7 days, the first actions for every new result, and my open GitLab issues and merge requests.

Every result is attached as one HTML page that works offline. The practice test checks the answers, shows which topics need more work and remembers the answers in the browser. Claude only writes the questions; the page itself is a fixed template, so it costs hardly any extra tokens.

The workflow and the results are in Dutch. The planning is a file that I update myself, combined with the calendar of Brightspace (or any other iCal feed).

## How it runs in Azure

| Part | Used for |
|---|---|
| Container Apps Job | Starts n8n on schedule, runs the workflow once and stops |
| Azure Files | The planning, the results and the memory between runs |
| Key Vault | The Claude API key, the Discord webhook, the GitLab token and the private calendar address |
| Communication Services | Sends the results by mail |
| Managed identity | Lets the container read those secrets and send mail, without a password |
| Log Analytics | Logs |
| Terraform | Creates all of the above |

A server that is always on would be idle almost all day. A job runs for about a minute, so hosting costs close to nothing.

## Security

- The API key, the webhook, the GitLab token and the calendar address are not in the code and not in the Terraform state. Terraform passes them to Key Vault as write-only values.
- The container's identity can only read its own secrets and use one mail service. There is no mail password.
- The Terraform state does contain the storage and mail access keys, so it is kept out of Git. It is stored in a separate Azure storage account with versioning and locking, which only accepts Azure sign-ins and no keys.
- The GitLab token only needs read access to issues and merge requests of one project. The titles go into the mail, not to Claude, and Discord only gets the numbers.
- The prompt tells Claude to treat the planning as data, not as instructions.

## Set it up

You need an Azure subscription, the Azure CLI, Terraform 1.11 or newer, and a Claude API key.

```sh
az login
cp terraform.tfvars.example terraform.tfvars   # fill in your own values
cp backend.hcl.example backend.hcl             # a storage account for the state
terraform init -backend-config=backend.hcl
terraform apply                                # asks for the API key
```

The storage account for the state must exist first, with a container called `tfstate`, and you need the role Storage Blob Data Contributor on it. To keep the state on your PC instead, delete `backend.tf`.

The first run copies your planning to the online folder. After that, edit `agenda.json` in the `schoolplanning` file share. The results appear there in `resultaten`, and in your inbox if `mail_to` is set. `terraform output start_command` shows how to start a run by hand.

To add Discord, create a webhook in a private channel, set `discord_webhook_version = 1` in `terraform.tfvars`, and pass the address once through `TF_VAR_discord_webhook_url`.

To add GitLab, create a fine-grained token with only *Read* on Work Item and Merge Request. Set `gitlab_url` and `gitlab_token_version = 1`, and pass the token once through `TF_VAR_gitlab_token`. The username and projects are in `agenda.json`.

To add the calendar in Brightspace, open *Calendar > Settings*, turn on *Enable Calendar Feeds* and copy the address under *Subscribe*. Set `ical_url_version = 1` and pass the address once through `TF_VAR_ical_url`. Your own items win when both have the same one. To hide calendar items, put words from their titles in `semester.verbergen` in `agenda.json`.

## Dashboard

```sh
az login                       # only when you are signed out
node dashboard/server.mjs      # opens http://localhost:4321
```

A small page on your own PC, in Dutch, to change the online planning without editing JSON:

- **Agenda**: the next deadline, my open GitLab issues and merge requests, a month calendar, the planning, and the checklists and practice tests that are ready. Items from the school calendar can be copied or hidden. It also:
  - shows how many tasks I finished on time, with a button that copies this as evidence;
  - starts the planner right away;
  - shows the costs of this month. Claude is an estimate from the tokens of every run (`usage.js`), Azure comes from Cost Management.
- **Tokens en links**: replace a token. It is tested first and then goes straight to Key Vault.
- **Profiel**: light or dark theme, the sprint, the semester and learning stories. A Word file is read on the PC, and only the parts about the goal, the result and the evidence are kept. You check the text before it is saved, because Claude gets it as background.

It uses your own Azure sign-in, so there is no public website to secure. It has no dependencies, only accepts requests from its own page, and never sends a stored token to the page. The previous planning is kept in `systeem/agenda-vorige.json`.

## Change the planning from the command line

```sh
node planning.mjs                             # what is open, with the ids
node planning.mjs taak "Write tests" 2027-01-11
node planning.mjs klaar write-tests           # tick off
node planning.mjs wijzig changes.json         # several changes, add --opslaan to save
```

It uses the same checks and backup as the dashboard. This also lets an AI assistant update the planning when I ask for it. Items with `"groep": "stage"` (internship) do not count for the on-time score.

## Start a new semester

Everything that changes per semester is in `agenda.json`, so the code stays the same. Use the dashboard, or edit the file:

1. `semester`: the name, some background for Claude, and the GitLab username and projects.
2. `sprint`: the number, goals and background of the current sprint.
3. `items`: tests (`toets`), deadlines (`deadline`), sprint reviews (`sprint`) and holidays (`vrij`).
4. A new GitLab project needs a new token. Paste it in the dashboard.

See `agenda.example.json`.

## Change the workflow

```sh
node update-workflow.mjs   # copy it from n8n on the PC, without keys
terraform apply
```

## Test

```sh
terraform test             # uses a fake Azure: creates nothing, costs nothing
node --test tests/changes.test.mjs   # the changes of planning.mjs
```

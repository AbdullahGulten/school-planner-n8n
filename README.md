# AI School Planner

An n8n workflow that reads my school planning and uses Claude to prepare study material before a test, deadline or sprint review. It runs on a schedule in Azure, so my PC can stay off.

![The n8n workflow after a successful run](images/workflow.png)

## What it does

On Monday, Tuesday, Thursday and Friday at 09:00 (Dutch time) it:

1. reads the planning from a JSON file;
2. picks everything that is due within 7 days;
3. chooses a task for each type of item:
   - **test**: a summary and a practice test with answers
   - **deadline**: a checklist and a plan for the remaining days
   - **sprint**: what must be ready, and questions for the team
4. lets Claude write it and saves the result as a Markdown file;
5. remembers what is done, so nothing is made or paid for twice;
6. sends me an overview of the next 7 days with the new results, by mail and optionally to Discord.

The workflow and the results are in Dutch. The planning is a file that I update myself; it is not connected to a live school calendar.

## How it runs in Azure

| Part | Used for |
|---|---|
| Container Apps Job | Starts n8n on schedule, runs the workflow once and stops |
| Azure Files | The planning, the results and the memory between runs |
| Key Vault | The Claude API key and the Discord webhook |
| Communication Services | Sends the results by mail |
| Managed identity | Lets the container read those secrets and send mail, without a password |
| Log Analytics | Logs |
| Terraform | Creates all of the above |

A server that is always on would be idle almost all day. A job runs for about a minute, so hosting costs close to nothing.

## Security

- The API key and the webhook are not in the code and not in the Terraform state. Terraform passes them to Key Vault as write-only values.
- The container's identity can only read its own secrets and use one mail service. There is no mail password.
- The Terraform state does contain the storage and mail access keys, so it is kept out of Git. It is stored in a separate Azure storage account with versioning and locking, which only accepts Azure sign-ins and no keys.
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

## Change the workflow

```sh
node update-workflow.mjs   # copy it from n8n on the PC, without keys
terraform apply
```

## Test

```sh
terraform test             # uses a fake Azure: creates nothing, costs nothing
```

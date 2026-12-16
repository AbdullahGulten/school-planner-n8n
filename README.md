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
5. remembers what is done, so nothing is made or paid for twice.

The workflow and the results are in Dutch. The planning is a file that I update myself; it is not connected to a live school calendar.

## How it runs in Azure

| Part | Used for |
|---|---|
| Container Apps Job | Starts n8n on schedule, runs the workflow once and stops |
| Azure Files | The planning, the results and the memory between runs |
| Key Vault | The Claude API key |
| Managed identity | Lets the container read that one secret, without a password |
| Log Analytics | Logs |
| Terraform | Creates all of the above |

A server that is always on would be idle almost all day. A job runs for about a minute, so hosting costs close to nothing.

## Security

- The API key is not in the code and not in the Terraform state. Terraform passes it to Key Vault as a write-only value.
- The container's identity can read one secret and nothing else.
- The Terraform state does contain the storage access key, so it is kept out of Git.
- The prompt tells Claude to treat the planning as data, not as instructions.

## Set it up

You need an Azure subscription, the Azure CLI, Terraform 1.11 or newer, and a Claude API key.

```sh
az login
cp terraform.tfvars.example terraform.tfvars   # fill in your own values
terraform init
terraform apply                                # asks for the API key
```

After that, edit `agenda.json` in the `schoolplanning` file share. The results appear there in `resultaten`. `terraform output start_command` shows how to start a run by hand.

## Change the workflow

```sh
node update-workflow.mjs   # copy it from n8n on the PC, without keys
terraform apply
```

## Test

```sh
terraform test             # uses a fake Azure: creates nothing, costs nothing
```

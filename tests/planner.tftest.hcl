# Runs against a fake Azure: creates nothing and costs nothing.
mock_provider "azurerm" {
  mock_resource "azurerm_resource_group" {
    defaults = { id = "/subscriptions/00000000-0000-0000-0000-000000000000/resourceGroups/rg" }
  }
  mock_resource "azurerm_storage_account" {
    defaults = { id = "/subscriptions/00000000-0000-0000-0000-000000000000/resourceGroups/rg/providers/Microsoft.Storage/storageAccounts/stfake", primary_access_key = "ZmFrZQ==" }
  }
  mock_resource "azurerm_storage_share" {
    defaults = { url = "https://stfake.file.core.windows.net/schoolplanning" }
  }
  mock_resource "azurerm_log_analytics_workspace" {
    defaults = { id = "/subscriptions/00000000-0000-0000-0000-000000000000/resourceGroups/rg/providers/Microsoft.OperationalInsights/workspaces/log" }
  }
  mock_resource "azurerm_container_app_environment" {
    defaults = { id = "/subscriptions/00000000-0000-0000-0000-000000000000/resourceGroups/rg/providers/Microsoft.App/managedEnvironments/cae" }
  }
  mock_resource "azurerm_key_vault" {
    defaults = { id = "/subscriptions/00000000-0000-0000-0000-000000000000/resourceGroups/rg/providers/Microsoft.KeyVault/vaults/kv" }
  }
  mock_resource "azurerm_key_vault_secret" {
    defaults = {
      versionless_id          = "https://kv.vault.azure.net/secrets/anthropic-api-key"
      resource_versionless_id = "/subscriptions/00000000-0000-0000-0000-000000000000/resourceGroups/rg/providers/Microsoft.KeyVault/vaults/kv/secrets/anthropic-api-key"
    }
  }
  mock_resource "azurerm_user_assigned_identity" {
    defaults = {
      id           = "/subscriptions/00000000-0000-0000-0000-000000000000/resourceGroups/rg/providers/Microsoft.ManagedIdentity/userAssignedIdentities/id"
      principal_id = "00000000-0000-0000-0000-000000000001"
    }
  }
  mock_resource "azurerm_email_communication_service" {
    defaults = { id = "/subscriptions/00000000-0000-0000-0000-000000000000/resourceGroups/rg/providers/Microsoft.Communication/emailServices/email" }
  }
  mock_resource "azurerm_email_communication_service_domain" {
    defaults = {
      id                 = "/subscriptions/00000000-0000-0000-0000-000000000000/resourceGroups/rg/providers/Microsoft.Communication/emailServices/email/domains/AzureManagedDomain"
      from_sender_domain = "fake.azurecomm.net"
    }
  }
  mock_resource "azurerm_communication_service" {
    defaults = {
      id       = "/subscriptions/00000000-0000-0000-0000-000000000000/resourceGroups/rg/providers/Microsoft.Communication/communicationServices/acs"
      hostname = "acs.europe.communication.azure.com"
    }
  }
  mock_data "azurerm_client_config" {
    defaults = { object_id = "00000000-0000-0000-0000-000000000002" }
  }
}

mock_provider "time" {}

variables {
  subscription_id   = "00000000-0000-0000-0000-000000000000"
  tenant_id         = "00000000-0000-0000-0000-000000000000"
  agenda_path       = "workflow.json"
  anthropic_api_key = "sk-ant-fake"
  # Also when terraform.tfvars turns them on.
  discord_webhook_version = 0
  gitlab_token_version    = 0
  ical_url_version        = 0
}

run "key_comes_from_key_vault" {
  command = apply

  assert {
    condition     = one(azurerm_container_app_job.planner.secret).key_vault_secret_id == azurerm_key_vault_secret.anthropic.versionless_id
    error_message = "The job must read the API key from Key Vault."
  }
  assert {
    condition     = azurerm_key_vault_secret.anthropic.value_wo == null
    error_message = "The API key must not end up in the state."
  }
  assert {
    condition     = length(azurerm_key_vault.main.name) <= 24 && length(azurerm_storage_account.main.name) <= 24
    error_message = "Key Vault and storage names can be 24 characters at most."
  }
}

run "optional_secrets" {
  command = apply
  variables {
    discord_webhook_version = 1
    gitlab_token_version    = 1
    ical_url_version        = 1
  }

  assert {
    condition     = length(run.key_comes_from_key_vault.job_secrets) == 1 && length(output.job_secrets) == 4
    error_message = "The job must only get an optional secret when it is on."
  }
  assert {
    condition     = alltrue([for secret in azurerm_key_vault_secret.optional : secret.value_wo == null])
    error_message = "Optional secrets must not end up in the state."
  }
}

run "rejects_a_wrong_key" {
  command = plan
  variables {
    anthropic_api_key = "not-a-key"
  }
  expect_failures = [var.anthropic_api_key]
}

provider "azurerm" {
  features {}
  subscription_id = var.subscription_id
  tenant_id       = var.tenant_id

  resource_provider_registrations = "none"
  resource_providers_to_register = [
    "Microsoft.App",
    "Microsoft.Communication",
    "Microsoft.KeyVault",
    "Microsoft.ManagedIdentity",
    "Microsoft.OperationalInsights",
    "Microsoft.Storage",
  ]
}

locals {
  files_path = "/home/node/.n8n-files"
}

resource "azurerm_resource_group" "main" {
  name     = "rg-schoolplanner"
  location = var.location
}

# --- Online folder: agenda.json, resultaten/ and systeem/ ---

resource "random_string" "suffix" {
  length  = 8
  special = false
  upper   = false
}

resource "azurerm_storage_account" "main" {
  name                            = "stschoolplan${random_string.suffix.result}"
  resource_group_name             = azurerm_resource_group.main.name
  location                        = azurerm_resource_group.main.location
  account_tier                    = "Standard"
  account_replication_type        = "LRS"
  min_tls_version                 = "TLS1_2"
  allow_nested_items_to_be_public = false
}

resource "azurerm_storage_share" "files" {
  name               = "schoolplanning"
  storage_account_id = azurerm_storage_account.main.id
  quota              = 1
}

resource "azurerm_storage_share_directory" "system" {
  name              = "systeem"
  storage_share_url = azurerm_storage_share.files.url
}

resource "azurerm_storage_share_directory" "results" {
  name              = "resultaten"
  storage_share_url = azurerm_storage_share.files.url
}

resource "azurerm_storage_share_file" "workflow" {
  name              = "workflow.json"
  path              = azurerm_storage_share_directory.system.name
  storage_share_url = azurerm_storage_share.files.url
  source            = "${path.module}/workflow.json"
  content_md5       = filemd5("${path.module}/workflow.json")
}

# run.sh must keep Linux line endings (see .gitattributes).
resource "azurerm_storage_share_file" "run" {
  name              = "run.sh"
  path              = azurerm_storage_share_directory.system.name
  storage_share_url = azurerm_storage_share.files.url
  source            = "${path.module}/run.sh"
  content_md5       = filemd5("${path.module}/run.sh")
}

resource "azurerm_storage_share_file" "usage" {
  name              = "usage.js"
  path              = azurerm_storage_share_directory.system.name
  storage_share_url = azurerm_storage_share.files.url
  source            = "${path.module}/usage.js"
  content_md5       = filemd5("${path.module}/usage.js")
}

resource "azurerm_storage_share_file" "calendar" {
  name              = "calendar.js"
  path              = azurerm_storage_share_directory.system.name
  storage_share_url = azurerm_storage_share.files.url
  source            = "${path.module}/calendar.js"
  content_md5       = filemd5("${path.module}/calendar.js")
}

# run.sh copies this to agenda.json if there is no agenda yet. Terraform does not
# manage agenda.json itself, so it can never overwrite what you edit online.
resource "azurerm_storage_share_file" "agenda_start" {
  name              = "agenda-start.json"
  path              = azurerm_storage_share_directory.system.name
  storage_share_url = azurerm_storage_share.files.url
  source            = var.agenda_path
  content_md5       = filemd5(var.agenda_path)
}

removed {
  from = azurerm_storage_share_file.agenda

  lifecycle {
    destroy = false
  }
}

# --- Scheduled container ---

resource "azurerm_log_analytics_workspace" "main" {
  name                = "log-schoolplanner"
  resource_group_name = azurerm_resource_group.main.name
  location            = azurerm_resource_group.main.location
  sku                 = "PerGB2018"
  retention_in_days   = 30
  daily_quota_gb      = 0.1
}

resource "azurerm_container_app_environment" "main" {
  name                       = "cae-schoolplanner"
  resource_group_name        = azurerm_resource_group.main.name
  location                   = azurerm_resource_group.main.location
  logs_destination           = "log-analytics"
  log_analytics_workspace_id = azurerm_log_analytics_workspace.main.id

  workload_profile {
    name                  = "Consumption"
    workload_profile_type = "Consumption"
  }
}

resource "azurerm_container_app_environment_storage" "files" {
  name                         = "schoolplanning"
  container_app_environment_id = azurerm_container_app_environment.main.id
  account_name                 = azurerm_storage_account.main.name
  access_key                   = azurerm_storage_account.main.primary_access_key
  share_name                   = azurerm_storage_share.files.name
  access_mode                  = "ReadWrite"
}

resource "azurerm_container_app_job" "planner" {
  name                         = "job-schoolplanner"
  resource_group_name          = azurerm_resource_group.main.name
  location                     = azurerm_resource_group.main.location
  container_app_environment_id = azurerm_container_app_environment.main.id
  workload_profile_name        = "Consumption"
  replica_timeout_in_seconds   = 900
  replica_retry_limit          = 0

  # Azure plans in UTC. 09:00 in the Netherlands is 07:00 UTC in summer and
  # 08:00 UTC in winter, so it starts at both and run.sh skips the wrong one.
  schedule_trigger_config {
    cron_expression = "0 7,8 * * 1,2,4,5"
  }

  identity {
    type         = "UserAssigned"
    identity_ids = [azurerm_user_assigned_identity.planner.id]
  }

  secret {
    name                = "anthropic-api-key"
    key_vault_secret_id = azurerm_key_vault_secret.anthropic.versionless_id
    identity            = azurerm_user_assigned_identity.planner.id
  }

  dynamic "secret" {
    for_each = azurerm_key_vault_secret.optional
    content {
      name                = secret.value.name
      key_vault_secret_id = secret.value.versionless_id
      identity            = azurerm_user_assigned_identity.planner.id
    }
  }

  template {
    volume {
      name          = "files"
      storage_type  = "AzureFile"
      storage_name  = azurerm_container_app_environment_storage.files.name
      mount_options = "uid=1000,gid=1000,dir_mode=0700,file_mode=0700"
    }

    container {
      name    = "n8n"
      image   = var.n8n_image
      cpu     = 1
      memory  = "2Gi"
      command = ["/bin/sh", "${local.files_path}/systeem/run.sh"]

      env {
        name        = "ANTHROPIC_API_KEY"
        secret_name = "anthropic-api-key"
      }
      env {
        name  = "CLAUDE_MODEL"
        value = var.claude_model
      }
      env {
        name  = "TZ"
        value = "Europe/Amsterdam"
      }
      env {
        name  = "GENERIC_TIMEZONE"
        value = "Europe/Amsterdam"
      }
      env {
        name  = "AZURE_CLIENT_ID"
        value = azurerm_user_assigned_identity.planner.client_id
      }
      env {
        name  = "MAIL_ENDPOINT"
        value = "https://${azurerm_communication_service.main.hostname}"
      }
      env {
        name  = "MAIL_FROM"
        value = "DoNotReply@${azurerm_email_communication_service_domain.main.from_sender_domain}"
      }
      env {
        name  = "MAIL_TO"
        value = var.mail_to
      }
      env {
        name  = "GITLAB_URL"
        value = var.gitlab_url
      }
      dynamic "env" {
        for_each = azurerm_key_vault_secret.optional
        content {
          name        = local.optional_secrets[env.key].env
          secret_name = env.value.name
        }
      }

      volume_mounts {
        name = "files"
        path = local.files_path
      }
    }
  }

  depends_on = [
    azurerm_storage_share_directory.results,
    azurerm_communication_service_email_domain_association.main,
    azurerm_role_assignment.mail,
    azurerm_storage_share_file.agenda_start,
    azurerm_storage_share_file.calendar,
    azurerm_storage_share_file.gitlab,
    azurerm_storage_share_file.notify,
    azurerm_storage_share_file.page,
    azurerm_storage_share_file.run,
    azurerm_storage_share_file.usage,
    azurerm_storage_share_file.workflow,
    time_sleep.optional_role,
    time_sleep.planner_role,
  ]
}

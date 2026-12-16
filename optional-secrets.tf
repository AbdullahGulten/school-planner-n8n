# Discord, GitLab and the school calendar are optional. Their webhook, token and
# private address are stored in Key Vault like the API key. Version 0 turns one off.

locals {
  optional_secrets = {
    for key, secret in {
      discord = { name = "discord-webhook-url", env = "DISCORD_WEBHOOK_URL", version = var.discord_webhook_version }
      gitlab  = { name = "gitlab-token", env = "GITLAB_TOKEN", version = var.gitlab_token_version }
      ical    = { name = "ical-url", env = "ICAL_URL", version = var.ical_url_version }
    } : key => secret if secret.version > 0
  }
  optional_values = {
    discord = var.discord_webhook_url
    gitlab  = var.gitlab_token
    ical    = var.ical_url
  }
}

resource "azurerm_key_vault_secret" "optional" {
  for_each         = local.optional_secrets
  name             = each.value.name
  key_vault_id     = azurerm_key_vault.main.id
  value_wo         = local.optional_values[each.key]
  value_wo_version = each.value.version

  depends_on = [time_sleep.owner_role]
}

resource "azurerm_role_assignment" "optional" {
  for_each             = local.optional_secrets
  scope                = azurerm_key_vault_secret.optional[each.key].resource_versionless_id
  role_definition_name = "Key Vault Secrets User"
  principal_id         = azurerm_user_assigned_identity.planner.principal_id
  principal_type       = "ServicePrincipal"
}

resource "time_sleep" "optional_role" {
  for_each        = local.optional_secrets
  create_duration = "120s"
  triggers        = { role = azurerm_role_assignment.optional[each.key].id }
}

moved {
  from = azurerm_key_vault_secret.discord
  to   = azurerm_key_vault_secret.optional
}

moved {
  from = azurerm_role_assignment.discord
  to   = azurerm_role_assignment.optional
}

moved {
  from = time_sleep.discord_role
  to   = time_sleep.optional_role
}

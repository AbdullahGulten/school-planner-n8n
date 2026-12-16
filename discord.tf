# Optional. Anyone with the webhook URL can post in the channel, so it is stored
# in Key Vault like the API key.

locals {
  discord = var.discord_webhook_version > 0 ? toset(["discord"]) : toset([])
}

resource "azurerm_key_vault_secret" "discord" {
  for_each         = local.discord
  name             = "discord-webhook-url"
  key_vault_id     = azurerm_key_vault.main.id
  value_wo         = var.discord_webhook_url
  value_wo_version = var.discord_webhook_version

  depends_on = [time_sleep.owner_role]
}

resource "azurerm_role_assignment" "discord" {
  for_each             = local.discord
  scope                = azurerm_key_vault_secret.discord[each.key].resource_versionless_id
  role_definition_name = "Key Vault Secrets User"
  principal_id         = azurerm_user_assigned_identity.planner.principal_id
  principal_type       = "ServicePrincipal"
}

resource "time_sleep" "discord_role" {
  for_each        = local.discord
  create_duration = "120s"
  triggers        = { role = azurerm_role_assignment.discord[each.key].id }
}

# The Claude API key lives in Key Vault. The container reads it with its own
# identity, so the key is not in the code and not in the Terraform state.

data "azurerm_client_config" "current" {}

resource "azurerm_key_vault" "main" {
  name                       = "kv-school-${random_string.suffix.result}"
  resource_group_name        = azurerm_resource_group.main.name
  location                   = azurerm_resource_group.main.location
  tenant_id                  = var.tenant_id
  sku_name                   = "standard"
  rbac_authorization_enabled = true
  soft_delete_retention_days = 7
}

# You may write secrets.
resource "azurerm_role_assignment" "owner" {
  scope                = azurerm_key_vault.main.id
  role_definition_name = "Key Vault Secrets Officer"
  principal_id         = data.azurerm_client_config.current.object_id
}

# New roles take a moment to work in Azure.
resource "time_sleep" "owner_role" {
  create_duration = "120s"
  triggers        = { role = azurerm_role_assignment.owner.id }
}

# value_wo is write-only: Terraform sends the key but never stores it.
resource "azurerm_key_vault_secret" "anthropic" {
  name             = "anthropic-api-key"
  key_vault_id     = azurerm_key_vault.main.id
  value_wo         = var.anthropic_api_key
  value_wo_version = var.anthropic_api_key_version

  depends_on = [time_sleep.owner_role]
}

# The container may read this one secret and nothing else.
resource "azurerm_user_assigned_identity" "planner" {
  name                = "id-schoolplanner"
  resource_group_name = azurerm_resource_group.main.name
  location            = azurerm_resource_group.main.location
}

resource "azurerm_role_assignment" "planner" {
  scope                = azurerm_key_vault_secret.anthropic.resource_versionless_id
  role_definition_name = "Key Vault Secrets User"
  principal_id         = azurerm_user_assigned_identity.planner.principal_id
  principal_type       = "ServicePrincipal"
}

resource "time_sleep" "planner_role" {
  create_duration = "120s"
  triggers        = { role = azurerm_role_assignment.planner.id }
}

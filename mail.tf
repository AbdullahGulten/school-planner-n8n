# Mails the results through Azure Communication Services. The container signs in
# with its managed identity, so there is no mail password.

resource "azurerm_email_communication_service" "main" {
  name                = "email-school-${random_string.suffix.result}"
  resource_group_name = azurerm_resource_group.main.name
  data_location       = "Europe"
}

# A free sender address that Azure manages.
resource "azurerm_email_communication_service_domain" "main" {
  name              = "AzureManagedDomain"
  email_service_id  = azurerm_email_communication_service.main.id
  domain_management = "AzureManaged"
}

resource "azurerm_communication_service" "main" {
  name                = "acs-school-${random_string.suffix.result}"
  resource_group_name = azurerm_resource_group.main.name
  data_location       = "Europe"
}

resource "azurerm_communication_service_email_domain_association" "main" {
  communication_service_id = azurerm_communication_service.main.id
  email_service_domain_id  = azurerm_email_communication_service_domain.main.id
}

# Only for this one communication service.
resource "azurerm_role_assignment" "mail" {
  scope                = azurerm_communication_service.main.id
  role_definition_name = "Communication and Email Service Owner"
  principal_id         = azurerm_user_assigned_identity.planner.principal_id
  principal_type       = "ServicePrincipal"
}

resource "azurerm_storage_share_file" "notify" {
  name              = "notify.js"
  path              = azurerm_storage_share_directory.system.name
  storage_share_url = azurerm_storage_share.files.url
  source            = "${path.module}/notify.js"
  content_md5       = filemd5("${path.module}/notify.js")
}

# Empty page that notify.js fills with a result and its practice test.
resource "azurerm_storage_share_file" "page" {
  name              = "page.html"
  path              = azurerm_storage_share_directory.system.name
  storage_share_url = azurerm_storage_share.files.url
  source            = "${path.module}/page.html"
  content_md5       = filemd5("${path.module}/page.html")
}

resource "azurerm_storage_share_file" "gitlab" {
  name              = "gitlab.js"
  path              = azurerm_storage_share_directory.system.name
  storage_share_url = azurerm_storage_share.files.url
  source            = "${path.module}/gitlab.js"
  content_md5       = filemd5("${path.module}/gitlab.js")
}

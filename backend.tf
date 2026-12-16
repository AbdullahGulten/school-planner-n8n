# The state is stored in Azure, encrypted and locked during changes. Access goes
# through your own Azure account; the storage account accepts no keys.
terraform {
  backend "azurerm" {
    container_name   = "tfstate"
    key              = "school-planner.tfstate"
    use_azuread_auth = true
  }
}

output "start_command" {
  description = "Starts one run right now."
  value       = "az containerapp job start --subscription ${var.subscription_id} -g ${azurerm_resource_group.main.name} -n ${azurerm_container_app_job.planner.name}"
}

output "storage_account" {
  description = "Holds the file share 'schoolplanning' with the agenda and the results."
  value       = azurerm_storage_account.main.name
}

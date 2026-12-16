variable "subscription_id" {
  description = "Azure subscription to deploy to."
  type        = string
}

variable "tenant_id" {
  description = "Tenant that the subscription belongs to."
  type        = string
}

variable "location" {
  description = "Azure region."
  type        = string
  default     = "swedencentral"
}

variable "agenda_path" {
  description = "Local agenda.json to start with. Later changes are made online."
  type        = string
}

variable "anthropic_api_key" {
  description = "Claude API key. Leave it out of every file: Terraform asks for it."
  type        = string
  sensitive   = true
  ephemeral   = true

  validation {
    condition     = startswith(var.anthropic_api_key, "sk-ant-")
    error_message = "A Claude API key starts with sk-ant-."
  }
}

variable "anthropic_api_key_version" {
  description = "Raise this by 1 to send a new API key to Key Vault."
  type        = number
  default     = 1
}

variable "mail_to" {
  description = "Address that receives the results. Leave empty to send no mail."
  type        = string
  default     = ""
}

variable "discord_webhook_url" {
  description = "Discord webhook. Only needed when you raise discord_webhook_version."
  type        = string
  sensitive   = true
  ephemeral   = true
  default     = "https://discord.com/api/webhooks/not-set"

  validation {
    condition     = startswith(var.discord_webhook_url, "https://discord.com/api/webhooks/")
    error_message = "A Discord webhook starts with https://discord.com/api/webhooks/."
  }
}

variable "discord_webhook_version" {
  description = "0 turns Discord off. Raise it by 1 to send a new webhook to Key Vault."
  type        = number
  default     = 0
}

variable "gitlab_url" {
  description = "Address of the GitLab server. The projects are in agenda.json."
  type        = string
  default     = "https://gitlab.com"

  validation {
    condition     = can(regex("^https://[^/]+$", var.gitlab_url))
    error_message = "Use https:// and no slash at the end."
  }
}

variable "gitlab_token" {
  description = "Read-only GitLab token. Only needed when you raise gitlab_token_version."
  type        = string
  sensitive   = true
  ephemeral   = true
  default     = "not-set"

  validation {
    condition     = var.gitlab_token != ""
    error_message = "The GitLab token is empty."
  }
}

variable "gitlab_token_version" {
  description = "0 turns GitLab off. Raise it by 1 to send a new token to Key Vault."
  type        = number
  default     = 0
}

variable "ical_url" {
  description = "Private iCal address of the school calendar. Only needed when you raise ical_url_version."
  type        = string
  sensitive   = true
  ephemeral   = true
  default     = "https://not-set"

  validation {
    condition     = startswith(var.ical_url, "https://")
    error_message = "The iCal address must start with https://."
  }
}

variable "ical_url_version" {
  description = "0 turns the calendar off. Raise it by 1 to send a new address to Key Vault."
  type        = number
  default     = 0
}

variable "claude_model" {
  description = "Claude model the workflow uses."
  type        = string
  default     = "claude-sonnet-5-5"
}

variable "n8n_image" {
  description = "Same n8n version as on the PC."
  type        = string
  default     = "docker.io/n8nio/n8n:2.50.12"
}

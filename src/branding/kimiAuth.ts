import { normalizeApiKeyForConfig } from '../utils/authPortable.js'
import { getCustomApiKeyStatus, saveGlobalConfig } from '../utils/config.js'
import { getSettings_DEPRECATED } from '../utils/settings/settings.js'

function getSettingsEnv(): Record<string, string> | undefined {
  return getSettings_DEPRECATED()?.env
}

export function getKimiBaseUrl(): string | undefined {
  return process.env.ANTHROPIC_BASE_URL ?? getSettingsEnv()?.ANTHROPIC_BASE_URL
}

export function usesKimiApi(): boolean {
  return getKimiBaseUrl()?.includes('kimi.com') ?? false
}

function isPlaceholderApiKey(key: string): boolean {
  return (
    /在此填入|your.*key|placeholder/i.test(key) ||
    key === 'sk-kimi-xxxxxxxx'
  )
}

export function getConfiguredKimiApiKey(): string | undefined {
  const key = process.env.ANTHROPIC_API_KEY ?? getSettingsEnv()?.ANTHROPIC_API_KEY
  if (!key || isPlaceholderApiKey(key)) return undefined
  return key
}

export function hasConfiguredKimiApiKey(): boolean {
  return usesKimiApi() && !!getConfiguredKimiApiKey()
}

/** Apply Kimi routing env from settings.local.json before trust/onboarding. */
export function applyKimiEnvFromSettings(): void {
  if (!usesKimiApi()) return

  const env = getSettingsEnv()
  if (!env) return

  if (env.ANTHROPIC_BASE_URL) {
    process.env.ANTHROPIC_BASE_URL = env.ANTHROPIC_BASE_URL
  }

  const key = getConfiguredKimiApiKey()
  if (key) {
    process.env.ANTHROPIC_API_KEY = key
  }
}

export function autoApproveConfiguredKimiApiKey(): void {
  const key = getConfiguredKimiApiKey()
  if (!key || !usesKimiApi()) return

  const truncated = normalizeApiKeyForConfig(key)
  if (getCustomApiKeyStatus(truncated) === 'approved') return

  saveGlobalConfig(current => {
    const approved = current.customApiKeyResponses?.approved ?? []
    if (approved.includes(truncated)) return current
    return {
      ...current,
      customApiKeyResponses: {
        ...current.customApiKeyResponses,
        approved: [...approved, truncated],
        rejected: (current.customApiKeyResponses?.rejected ?? []).filter(
          k => k !== truncated,
        ),
      },
    }
  })
}

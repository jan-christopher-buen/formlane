import { intentSchema } from './inventoryContracts'

// A corrupt or inaccessible record must block new keys; its outcome is unknown.
export function readRecovery(key: string) {
  try {
    const value = sessionStorage.getItem(key)
    if (!value) return { intent: null, blocked: false }
    const result = intentSchema.safeParse(JSON.parse(value))
    return result.success
      ? { intent: result.data, blocked: false }
      : { intent: null, blocked: true }
  } catch {
    return { intent: null, blocked: true }
  }
}

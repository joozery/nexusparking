export type RegistrationKind = 'lost' | 'return'

export function refPrefix(kind: RegistrationKind) {
  return kind === 'return' ? 'TR' : 'LT'
}

export function isRefCodeForKind(value: string, kind: RegistrationKind) {
  const ref = value.trim().toUpperCase()
  return new RegExp(`^(?:${refPrefix(kind)}|A20)-[0-9]{6}$`).test(ref)
}

export function refPlaceholder(kind: RegistrationKind) {
  return kind === 'return' ? 'TR-123456' : 'LT-123456'
}

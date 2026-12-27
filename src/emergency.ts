export const bloodGroups = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-']
export const limits = {
  display_name: 80,
  blood: 3,
  allergies: 500,
  conditions: 500,
  medicines: 700,
  contact_name: 80,
  phone: 32,
  other_name: 80,
  other_phone: 32,
  insurer: 120,
  policy: 80,
}
export type Field = keyof typeof limits
export type CardFields = Record<Field, string>
export type Card = CardFields & { updated_at: string }
export const fieldKeys = Object.keys(limits) as Field[]
export const emptyCard = Object.fromEntries(fieldKeys.map((k) => [k, ''])) as CardFields

export function cardFields(raw: Partial<CardFields>): CardFields {
  const clean = { ...emptyCard }
  for (const k of fieldKeys) {
    const value = raw[k] ?? ''
    if (typeof value !== 'string' || value.length > limits[k])
      throw Error('Check the length of each field.')
    clean[k] = value.trim()
  }
  if (!Object.values(clean).some(Boolean)) throw Error('Enter at least one detail to save your card.')
  if (clean.blood && !bloodGroups.includes(clean.blood))
    throw Error('Choose a listed blood group or leave it unknown.')
  for (const [name, phone] of [
    [clean.contact_name, clean.phone],
    [clean.other_name, clean.other_phone],
  ]) {
    if (!name && !phone) continue
    if (!name || !phone) throw Error('Enter both a name and a phone number for each emergency contact.')
    if (!/^\+?[0-9 ()-]{3,31}$/.test(phone) || phone.replace(/\D/g, '').length < 3)
      throw Error('Check the contact number. Use digits, spaces, +, parentheses or hyphens.')
  }
  return clean
}

// Only these options may be encoded. No account/profile identifiers or URLs are added.
export function cardLines(card: Card) {
  return [
    { key: 'display_name', label: 'Name', value: card.display_name },
    { key: 'blood', label: 'Blood group', value: card.blood },
    { key: 'allergies', label: 'Known allergies', value: card.allergies },
    { key: 'conditions', label: 'Medical conditions', value: card.conditions },
    { key: 'medicines', label: 'Current medications', value: card.medicines },
    {
      key: 'contact_name',
      label: 'Emergency contact',
      value: card.phone ? card.contact_name + ' · ' + card.phone : '',
      tel: card.phone,
    },
    {
      key: 'other_name',
      label: 'Second contact',
      value: card.other_phone ? card.other_name + ' · ' + card.other_phone : '',
      tel: card.other_phone,
    },
    { key: 'insurer', label: 'Insurer', value: card.insurer },
    { key: 'policy', label: 'Policy number', value: card.policy },
  ].filter((line) => line.value)
}

export const qrLimit = 640
export function qrSummary(card: Card, keys: string[]) {
  const lines = cardLines(card).filter((line) => keys.includes(line.key))
  if (!lines.length) return ''
  const day = new Date(card.updated_at).toISOString().slice(0, 10)
  return [
    'HealthFile • Emergency card',
    'Self-reported • ' + day + ' UTC',
    ...lines.map((line) => line.label + ' — ' + line.value.replace(/\s+/g, ' ')),
  ].join('\n')
}
export function qrFits(text: string) {
  return !!text && new TextEncoder().encode(text).length <= qrLimit
}

// This ordering applies only to the catalogue for adding new sources. A saved
// source remains available even if the workspace changes its business country.
const indiaPresets = new Set(['justdial', 'tradeindia', 'indiamart'])

export function isIndiaWorkspace(country?: string) {
  return /^(?:in|ind|india)$/i.test(country?.trim() || '')
}

export function leadSourceOptions<T>(
  presets: readonly T[],
  country: string | undefined,
  key: (preset: T) => string,
) {
  const main: T[] = []
  const additional: T[] = []
  const india = isIndiaWorkspace(country)
  for (const preset of presets) {
    if (!india && indiaPresets.has(key(preset))) additional.push(preset)
    else main.push(preset)
  }
  return { main, additional }
}

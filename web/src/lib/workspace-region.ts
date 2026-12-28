// A suggested starting point, never a background update. Users can still choose
// another time zone or report in a currency different from their home country.
export const regions = [
  ['Canada', 'America/Toronto', 'CAD', '1'],
  ['India', 'Asia/Kolkata', 'INR', '91'],
  ['United States', 'America/New_York', 'USD', '1'],
  ['United Kingdom', 'Europe/London', 'GBP', '44'],
  ['Australia', 'Australia/Sydney', 'AUD', '61'],
  ['United Arab Emirates', 'Asia/Dubai', 'AED', '971'],
  ['Singapore', 'Asia/Singapore', 'SGD', '65'],
] as const

export function regionalDefaults(country: string) {
  const region = regions.find(([name]) => name.toLowerCase() === country.trim().toLowerCase())
  if (!region) return undefined
  const [BUSINESS_COUNTRY, BUSINESS_TIMEZONE, BUSINESS_CURRENCY, DEFAULT_COUNTRY_CODE] = region
  return { BUSINESS_COUNTRY, BUSINESS_TIMEZONE, BUSINESS_CURRENCY, DEFAULT_COUNTRY_CODE }
}

export function regionalOptions(key: string, current: string) {
  const intl = Intl as unknown as { supportedValuesOf?: (key: string) => string[] }
  const zones = key === 'BUSINESS_TIMEZONE'
  const values = intl.supportedValuesOf?.(zones ? 'timeZone' : 'currency') ?? []
  const options = [
    ...new Set([
      ...values,
      ...regions.map((row) => row[zones ? 1 : 2]),
      ...(zones ? ['UTC'] : []),
      current,
    ]),
  ].filter(Boolean)
  return options.sort()
}

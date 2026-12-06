/**
 * The port the website template fixture is served on. The fixture script builds the site for this
 * address, so both read the same variables: E2E_FIXTURE_PORT, then E2E_PORT, else 5900.
 */
export const E2E_PORT = Number(process.env.E2E_FIXTURE_PORT ?? process.env.E2E_PORT ?? '5900')

export const BASE = `http://localhost:${E2E_PORT}`

declare global {
  var __ST_VE_CRASH__: boolean | undefined
}

/**
 * Test hook for the error boundary's tests: outside production, `globalThis.__ST_VE_CRASH__ = true`
 * in the admin window makes the editor's controller throw while rendering.
 */
export const throwIfTestCrash = (): void => {
  if (process.env.NODE_ENV !== 'production' && globalThis.__ST_VE_CRASH__ === true) {
    throw new Error('Visual editor test crash (__ST_VE_CRASH__)')
  }
}

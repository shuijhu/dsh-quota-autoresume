/**
 * ESM resolver hook: resolve `@deepseek-ai/*` packages from the running DSH
 * profile's node_modules, so a plugin living outside that tree can still be
 * loaded in a plain Node process.
 *
 * Node resolves bare specifiers relative to the importing file, so a plugin
 * that lives outside the profile tree cannot see the profile's packages. This
 * hook redirects those bare specifiers to the profile copy.
 */
import { pathToFileURL } from 'node:url'
import path from 'node:path'
import { existsSync } from 'node:fs'

const PROFILE_MODULES = 'C:/Users/chenf/.dsh/profiles/desktop/node_modules'

export async function resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('@deepseek-ai/') || specifier === 'cordis') {
    const candidate = path.join(PROFILE_MODULES, specifier)
    if (existsSync(candidate)) {
      return { url: pathToFileURL(candidate).href, shortCircuit: true }
    }
  }
  return nextResolve(specifier, context)
}

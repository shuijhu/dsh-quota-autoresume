/**
 * Headless check of the host half of the quota auto-resume plugin.
 *
 * The plugin registers a tool and a command through Cordis services that the
 * host injects. This harness loads `index.js` with a fake Cordis context that
 * mirrors the host's inject contract, so the registration path — the one that
 * used to fail with `cannot get property "tools" without inject` — is
 * verified without a running DSH host.
 */

import assert from 'node:assert'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const PLUGIN_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')

/** Load the plugin's host half with a fake Cordis context. */
function loadHost(overrides = {}) {
  const registered = { tools: [], commands: [], events: [], effects: [] }
  const ctx = {
    logger: {
      info: () => {},
      warn: () => {},
      error: () => {},
      debug: () => {},
    },
    // Node-style timers. The handle is unref'd: a pending reset timer must not
    // keep the process alive, exactly as it must not hold the plugin fiber open,
    // and no fake clock is needed to drive the timer path.
    setTimeout: (callback, delay) => {
      const handle = setTimeout(callback, delay)
      handle.unref?.()
      return handle
    },
    clearTimeout: handle => clearTimeout(handle),
    // Cordis event API: the plugin subscribes to agent/error and session/event.
    // Cordis disposal registry: the plugin registers its startup teardown here.
    effect: disposer => {
      registered.effects.push(disposer)
      return () => {}
    },
    on: (name, listener) => {
      registered.events.push({ name, listener })
      return () => {}
    },
    get: name => {
      if (name === 'tools') return { register: tool => { registered.tools.push(tool); return () => {} } }
      if (name === 'commands') return { register: command => { registered.commands.push(command); return () => {} } }
      if (name === 'configEditor') {
        return {
          edit: (_entry, mutate) => {
            const current = overrides.currentConfig || {}
            const next = mutate(current)
            if (overrides.onEdit) overrides.onEdit(next)
            return Promise.resolve(next)
          },
        }
      }
      return undefined
    },
    ...overrides.ctx,
  }
  return { ctx, registered }
}

async function main() {
  const plugin = await import(pathToFileURL(path.join(PLUGIN_DIR, 'index.js')).href)

  // The registration fix: the plugin must declare the services it uses.
  assert.ok(Array.isArray(plugin.inject), 'the plugin does not declare an inject list')
  assert.ok(plugin.inject.includes('tools'), 'the plugin does not inject "tools"')
  assert.ok(plugin.inject.includes('commands'), 'the plugin does not inject "commands"')

  const { ctx, registered } = loadHost({
    currentConfig: {
      enabled: true,
      resetSlots: ['00:00', '05:00', '10:00', '15:00', '20:00'],
      resetHours: [0, 5, 10, 15, 20],
      quotaPatterns: ['quota', 'rate_limit'],
      resumeMessage: '套餐额度已重置。',
      detectAllErrors: false,
      maxAttempts: 0,
    },
  })

  await plugin.apply(ctx)

  assert.strictEqual(registered.tools.length, 1, 'the quota_autoresume tool did not register')
  assert.strictEqual(registered.commands.length, 1, 'the /quota-resume command did not register')

  const tool = registered.tools[0]
  assert.strictEqual(tool.name, 'quota_autoresume')
  assert.ok(tool.description, 'the tool has no description')
  assert.ok(tool.parameters, 'the tool has no input schema')

  // The tool accepts an optional reset-slot override.
  const properties = tool.parameters.properties || tool.parameters.shape || {}
  assert.ok(properties.resetSlots, 'the tool does not accept resetSlots')
  assert.ok(!properties.resetSlots.required, 'resetSlots must stay optional')

  const command = registered.commands[0]
  assert.strictEqual(command.name, 'quota-resume')

  // Startup work is detached from apply(); a microtask flush lets it settle.
  const flush = setTimeout(() => {}, 0)
  flush.unref?.()
  await new Promise(resolve => setImmediate(resolve))

  // The host calls the disposer returned by apply(); verify it tears the plugin down.
  const dispose = await plugin.apply(ctx)
  assert.strictEqual(typeof dispose, 'function', 'apply did not return a disposer')
  dispose()
  for (const effect of registered.effects) {
    try {
      if (typeof effect === 'function') effect()
    } catch {
      // A teardown helper may already be disposed; that is not a failure.
    }
  }

  console.log('host.test.mjs: all checks passed')
}

main()
  .then(() => process.exit(0))
  .catch(error => {
    console.error(error)
    process.exit(1)
  })

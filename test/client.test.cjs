/**
 * Headless checks for the browser half of the quota auto-resume plugin.
 *
 * The client bundle cannot run in Node as written, because it registers itself
 * into `window.__ModuleLoader__`. This harness loads the file with a fake
 * loader and a fake React, then exercises the settings model through the
 * plugin's own client context, so the field parsing, the write plan and the
 * save path are verified without a browser.
 */

const assert = require('assert')
const fs = require('fs')
const path = require('path')
const vm = require('vm')

const CLIENT_PATH = path.join(__dirname, '..', 'client.js')

/** Minimal React stand-in: enough for createElement and the hooks the model uses. */
function createFakeReact() {
  let hookIndex = 0
  const states = []
  function useState(initial) {
    const index = hookIndex++
    if (!(index in states)) states[index] = { value: initial }
    return [
      states[index].value,
      next => {
        states[index].value = typeof next === 'function' ? next(states[index].value) : next
      },
    ]
  }
  function useEffect() {}
  function useRef(initial) {
    const index = hookIndex++
    if (!(index in states)) states[index] = { value: initial }
    return { current: states[index].value }
  }
  function useMemo(factory) {
    return factory()
  }
  return {
    createElement: (type, props, ...children) => ({ type, props: props || {}, children }),
    useState,
    useEffect,
    useRef,
    useMemo,
    __reset: () => { hookIndex = 0; states.length = 0 },
  }
}

/** A config form scope that records the writes it receives. */
function createScope(initial) {
  let snapshot = {
    status: 'ready',
    value: { ...initial.value },
    base: { ...initial.base },
    user: { ...initial.user },
    revision: initial.revision === undefined ? 1 : initial.revision,
    writable: initial.writable === undefined ? true : initial.writable,
  }
  const listeners = new Set()
  const writes = []
  return {
    writes,
    scope: {
      getSnapshot: () => snapshot,
      subscribe: listener => {
        listeners.add(listener)
        return () => listeners.delete(listener)
      },
      mutate: (ops, revision) => {
        writes.push({ ops, revision })
        if (initial.reject) return Promise.resolve(false)
        for (const op of ops) {
          const key = op.path[0]
          if (op.op === 'set') {
            snapshot = {
              ...snapshot,
              value: { ...snapshot.value, [key]: op.value },
              user: { ...snapshot.user, [key]: op.value },
              revision: snapshot.revision + 1,
            }
          } else if (op.op === 'unset') {
            const value = { ...snapshot.value }
            const user = { ...snapshot.user }
            delete value[key]
            delete user[key]
            snapshot = { ...snapshot, value, user, revision: snapshot.revision + 1 }
          }
        }
        return Promise.resolve(true)
      },
    },
  }
}

/** Load the client bundle and return its exports. */
function loadClient() {
  const source = fs.readFileSync(CLIENT_PATH, 'utf8')
  let loaded = null
  const sandbox = {
    window: {
      __ModuleLoader__: {
        load: spec => { loaded = spec },
      },
    },
    console,
    Symbol,
    Object,
    Promise,
    Error,
    Math,
    Number,
    String,
    Array,
    JSON,
    Set,
    Map,
  }
  sandbox.globalThis = sandbox
  vm.createContext(sandbox)
  vm.runInContext(source, sandbox, { filename: CLIENT_PATH })
  assert.ok(loaded, 'client.js did not call window.__ModuleLoader__.load')
  assert.strictEqual(loaded.id, '@local/dsh-quota-autoresume')
  return loaded
}

/** Run the plugin's apply() against a fake client context. */
function applyWith(fakeCtx, react) {
  const loaded = loadClient()
  const factory = loaded.factory
  const exports = factory(id => {
    if (id === 'react') return react
    throw new Error('the client bundle must not require ' + id)
  })
  assert.deepStrictEqual(Array.from(exports.inject), ['slots', 'locale', 'configForms'])
  const disposers = []
  const ctx = {
    effect: fn => {
      const disposer = fn()
      if (typeof disposer === 'function') disposers.push(disposer)
    },
    locale: {
      register: () => () => {},
      bind: () => key => key,
    },
    configForms: fakeCtx.configForms,
    slots: {
      inject: (key, fn) => {
        fakeCtx.injected.push({ key, fn })
        return fn()
      },
      register: (options, component) => {
        fakeCtx.registered.push({ options, component })
        return () => {}
      },
    },
  }
  exports.apply(ctx)
  return { exports, disposers }
}

const BASE = {
  enabled: true,
  detectAllErrors: false,
  resetSlots: ['00:00', '05:00', '10:00', '15:00', '20:00'],
  quotaPatterns: ['quota', 'rate_limit'],
  resumeMessage: 'resume please',
  maxAttempts: 0,
}

async function main() {
  const react = createFakeReact()
  const scopeFixture = createScope({
    value: { ...BASE },
    base: { ...BASE },
    user: {},
    revision: 7,
  })

  let registered = []
  const fakeCtx = {
    configForms: {
      get: () => scopeFixture.scope,
      whileServed: (_namespaces, register) => {
        const disposer = register()
        return () => { if (typeof disposer === 'function') disposer() }
      },
    },
    injected: [],
    registered: [],
  }

  applyWith(fakeCtx, react)

  assert.strictEqual(fakeCtx.registered.length, 1, 'the row configuration slot was not registered')
  const registration = fakeCtx.registered[0]
  assert.strictEqual(registration.options.name, 'plugins.row.config')
  assert.strictEqual(registration.options.key, '@local/dsh-quota-autoresume#quota-autoresume')
  assert.strictEqual(registration.options.locale, 'quota-autoresume')

  const face = registration.options.inject()
  assert.ok(face.hooks && face.hooks.quotaSettings, 'the settings store is missing')
  assert.strictEqual(typeof face.edit, 'function')
  assert.strictEqual(typeof face.resetField, 'function')
  assert.strictEqual(typeof face.save, 'function')
  assert.strictEqual(typeof face.discard, 'function')

  const store = face.hooks.quotaSettings
  let state = store.getSnapshot()

  // The row summary shows the configured reset slots.
  const copy = { summary: 'Reset slots {slots}', summaryFallback: 'Waiting for the plan quota to reset.' }
  const t = key => copy[key] === undefined ? key : copy[key]
  const summary = registration.component({
    t,
    view: 'summary',
    useQuotaSettings: selector => selector(store.getSnapshot()),
  })
  assert.strictEqual(typeof summary, 'string', 'the summary is not plain copy')
  assert.ok(summary.includes('00:00, 05:00, 10:00, 15:00, 20:00'), 'the summary lost the reset slots')

  // Editing the reset slots stages an edit and marks the form dirty.
  face.edit('resetSlots', '01:00, 13:30')
  state = store.getSnapshot()
  assert.strictEqual(state.dirty, true, 'the form did not become dirty')
  assert.strictEqual(state.invalid, false)
  assert.strictEqual(state.resetSlots.text, '01:00, 13:30')

  // A malformed slot list is invalid and cannot be saved.
  face.edit('resetSlots', 'not-a-time')
  state = store.getSnapshot()
  assert.strictEqual(state.invalid, true, 'a malformed slot list was accepted')
  await face.save()
  assert.strictEqual(scopeFixture.writes.length, 0, 'an invalid edit reached the deployment')

  // A valid slot list writes through the config form with the baseline revision.
  face.edit('resetSlots', '01:00, 13:30')
  const accepted = await face.save()
  assert.strictEqual(accepted, true, 'the deployment refused the reset slots')
  assert.strictEqual(scopeFixture.writes.length, 1)
  assert.strictEqual(scopeFixture.writes[0].ops.length, 1)
  const write = scopeFixture.writes[0].ops[0]
  assert.strictEqual(write.op, 'set')
  assert.deepStrictEqual(Array.from(write.path), ['resetSlots'])
  assert.deepStrictEqual(Array.from(write.value), ['01:00', '13:30'])
  assert.strictEqual(scopeFixture.writes[0].revision, 7, 'the baseline revision was not sent')

  // After a successful save the form is clean again.
  state = store.getSnapshot()
  assert.strictEqual(state.dirty, false, 'the form stayed dirty after a save')
  assert.strictEqual(state.failed, false)

  // Editing back to the current value produces no write.
  face.edit('resetSlots', '01:00, 13:30')
  state = store.getSnapshot()
  assert.strictEqual(state.dirty, false, 'an unchanged edit marked the form dirty')
  face.discard()

  // The boolean switches stage their own values.
  face.edit('detectAllErrors', 'true')
  state = store.getSnapshot()
  assert.strictEqual(state.dirty, true)
  await face.save()
  assert.strictEqual(scopeFixture.writes[1].ops.length, 1)
  const switchWrite = scopeFixture.writes[1].ops[0]
  assert.strictEqual(switchWrite.op, 'set')
  assert.deepStrictEqual(Array.from(switchWrite.path), ['detectAllErrors'])
  assert.strictEqual(switchWrite.value, true)

  // Resetting a user-overridden field writes an unset.
  face.resetField('detectAllErrors')
  state = store.getSnapshot()
  assert.strictEqual(state.dirty, true)
  await face.save()
  assert.strictEqual(scopeFixture.writes[2].ops.length, 1)
  const unsetWrite = scopeFixture.writes[2].ops[0]
  assert.strictEqual(unsetWrite.op, 'unset')
  assert.deepStrictEqual(Array.from(unsetWrite.path), ['detectAllErrors'])

  // A rejected write is reported through the form state.
  const rejecting = createScope({
    value: { ...BASE },
    base: { ...BASE },
    user: {},
    revision: 1,
    reject: true,
  })
  const rejectCtx = {
    configForms: {
      get: () => rejecting.scope,
      whileServed: (_namespaces, register) => register(),
    },
    injected: [],
    registered: [],
  }
  applyWith(rejectCtx, react)
  const rejectFace = rejectCtx.registered[0].options.inject()
  rejectFace.edit('resetSlots', '02:00')
  const rejected = await rejectFace.save()
  assert.strictEqual(rejected, false, 'a rejected write reported success')
  const rejectState = rejectFace.hooks.quotaSettings.getSnapshot()
  assert.strictEqual(rejectState.failed, true, 'the failed write was not reported')

  // A read-only deployment refuses the write.
  const readOnly = createScope({
    value: { ...BASE },
    base: { ...BASE },
    user: {},
    revision: 1,
    writable: false,
  })
  const readOnlyCtx = {
    configForms: {
      get: () => readOnly.scope,
      whileServed: (_namespaces, register) => register(),
    },
    injected: [],
    registered: [],
  }
  applyWith(readOnlyCtx, react)
  const readOnlyFace = readOnlyCtx.registered[0].options.inject()
  readOnlyFace.edit('resetSlots', '02:00')
  const readOnlyAccepted = await readOnlyFace.save()
  assert.strictEqual(readOnlyAccepted, false, 'a read-only deployment accepted a write')
  assert.strictEqual(readOnly.writes.length, 0, 'a read-only deployment received a write')

  // The configuration page renders accessible controls.
  const pageCtx = {
    configForms: {
      get: () => scopeFixture.scope,
      whileServed: (_namespaces, register) => register(),
    },
    injected: [],
    registered: [],
  }
  applyWith(pageCtx, react)
  const pageRegistration = pageCtx.registered[0]
  const pageFace = pageRegistration.options.inject()
  const pageStore = pageFace.hooks.quotaSettings
  const pageLabels = {
    unavailable: 'unavailable',
    readOnly: 'readOnly',
    saveFailed: 'saveFailed',
    save: 'save',
    saving: 'saving',
    discard: 'discard',
    fixInvalidFields: 'fixInvalidFields',
    noChanges: 'noChanges',
  }
  const pageT = key => (key in pageLabels ? pageLabels[key] : key)
  const page = pageRegistration.component({
    t: pageT,
    view: 'page',
    useQuotaSettings: selector => selector(pageStore.getSnapshot()),
    save: () => {},
    discard: () => {},
    edit: field => value => pageFace.edit(field, value),
    resetField: field => pageFace.resetField(field),
  })
  const nodes = []
  ;(function collect(node) {
    if (node === null || node === undefined || typeof node === 'boolean') return
    if (typeof node === 'string' || typeof node === 'number') return
    if (Array.isArray(node)) {
      node.forEach(collect)
      return
    }
    if (typeof node.type === 'function') {
      collect(node.type(node.props))
      return
    }
    nodes.push(node)
    node.children.forEach(collect)
  })(page)
  const switches = nodes.filter(node => node.type === 'button' && node.props.role === 'switch')
  assert.strictEqual(switches.length, 2, 'the page is missing the boolean switches')
  for (const control of switches) {
    assert.strictEqual(typeof control.props['aria-checked'], 'boolean', 'a switch lost its checked state')
    assert.ok(control.props['aria-labelledby'], 'a switch is not associated with its label')
  }
  const labelIds = nodes
    .filter(node => node.type === 'label')
    .map(node => node.props.id)
    .filter(Boolean)
  assert.ok(labelIds.length >= 2, 'the page is missing the switch labels')
  for (const control of switches) {
    assert.ok(
      labelIds.includes(control.props['aria-labelledby']),
      'a switch points at a label that does not exist'
    )
  }

  const inputs = nodes.filter(node => node.type === 'input')
  assert.strictEqual(inputs.length, 4, 'the page is missing the text fields')
  const slotsInput = inputs.find(node => node.props.id === 'quota-reset-slots')
  assert.ok(slotsInput, 'the reset slots field is missing')
  assert.strictEqual(slotsInput.props['aria-invalid'], undefined, 'a valid field is marked invalid')
  assert.ok(slotsInput.props['aria-describedby'], 'the reset slots field has no description')
  const describedBy = slotsInput.props['aria-describedby'].split(' ')
  for (const id of describedBy) {
    assert.ok(
      nodes.some(node => node.props && node.props.id === id),
      'aria-describedby points at a node that does not exist: ' + id
    )
  }
  const labelFor = nodes.find(node => node.type === 'label' && node.props.htmlFor === 'quota-reset-slots')
  assert.ok(labelFor, 'the reset slots field has no label')

  const saveButton = nodes.find(node => node.type === 'button' && node.props.className === 'dsh-quota-save')
  assert.ok(saveButton, 'the page is missing the save button')
  assert.strictEqual(saveButton.props.disabled, true, 'the save button is enabled with no change')
  const discardButton = nodes.find(node => node.type === 'button' && node.props.className === 'dsh-quota-discard')
  assert.ok(discardButton, 'the page is missing the discard button')
  assert.strictEqual(discardButton.props.disabled, true, 'the discard button is enabled with no change')

  // An invalid edit marks the field and blocks the save button.
  pageFace.edit('resetSlots', 'nope')
  const invalidPage = pageRegistration.component({
    t: pageT,
    view: 'page',
    useQuotaSettings: selector => selector(pageStore.getSnapshot()),
    save: () => {},
    discard: () => {},
    edit: field => value => pageFace.edit(field, value),
    resetField: field => pageFace.resetField(field),
  })
  const invalidNodes = []
  ;(function collect(node) {
    if (node === null || node === undefined || typeof node === 'boolean') return
    if (typeof node === 'string' || typeof node === 'number') return
    if (Array.isArray(node)) {
      node.forEach(collect)
      return
    }
    if (typeof node.type === 'function') {
      collect(node.type(node.props))
      return
    }
    invalidNodes.push(node)
    node.children.forEach(collect)
  })(invalidPage)
  const invalidInput = invalidNodes.find(node => node.type === 'input' && node.props.id === 'quota-reset-slots')
  assert.strictEqual(invalidInput.props['aria-invalid'], true, 'an invalid field is not marked invalid')
  const invalidMessage = invalidNodes.find(node => node.props && node.props.role === 'status' && node.props.id === 'quota-reset-slots-message')
  assert.ok(invalidMessage, 'an invalid field has no error message')
  const invalidSave = invalidNodes.find(node => node.type === 'button' && node.props.className === 'dsh-quota-save')
  assert.strictEqual(invalidSave.props.disabled, true, 'the save button is enabled with an invalid field')
  pageFace.discard()

  // The row summary shows the saved slots, never a staged edit.
  pageFace.edit('resetSlots', '03:00')
  const stagedSummary = pageRegistration.component({
    t: key => (key === 'summary' ? 'Reset slots {slots}' : key),
    view: 'summary',
    useQuotaSettings: selector => selector(pageStore.getSnapshot()),
  })
  assert.ok(
    !stagedSummary.includes('03:00'),
    'an unsaved edit leaked into the row summary: ' + stagedSummary
  )
  pageFace.discard()

  console.log('client.test.cjs: all checks passed')
}

main().catch(error => {
  console.error(error)
  process.exitCode = 1
})

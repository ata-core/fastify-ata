'use strict'

// A `default` in a route schema reaches the handler, as with Fastify's own
// validator, on every way to set the validator up and on any ata-validator:
// from 2.0 the Validator fills defaults only when it is asked to.
const assert = require('assert')
const crypto = require('crypto')
const fs = require('fs')
const os = require('os')
const path = require('path')
const fastify = require('fastify')
const { Validator } = require('ata-validator')
const ATA_VERSION = require('ata-validator/package.json').version
const fastifyAta = require('./index')
const compiler = require('./compiler')
const StandaloneValidator = require('./standalone')

const body = { type: 'object', properties: { role: { type: 'string', default: 'user' }, n: { type: 'integer' } }, additionalProperties: false }
const querystring = { type: 'object', properties: { page: { type: 'integer', default: 1 } } }
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fastify-ata-defaults-'))

async function answers (app, register) {
  if (register) app.register(fastifyAta, register)
  app.after(() => app.post('/', { schema: { body, querystring } }, async (q) => [q.body, q.query]))
  const said = (await app.inject({ method: 'POST', url: '/', payload: { n: 2 } })).json()
  await app.close()
  return said
}
const controller = (buildValidator) => fastify({ schemaController: { compilersFactory: { buildValidator } } })

;(async () => {
  const filled = [{ n: 2, role: 'user' }, { page: 1 }]; const asSent = [{ n: 2 }, {}]
  const files = new Map(); const key = (o) => o.url + o.httpPart
  assert.deepStrictEqual(await answers(fastify(), {}), filled, 'the plugin')
  assert.deepStrictEqual(await answers(controller(compiler())), filled, 'the compiler factory')
  assert.deepStrictEqual(await answers(controller(StandaloneValidator({ readMode: false, storeFunction: (o, code) => files.set(key(o), code) }))), filled, 'standalone, writing')
  assert.deepStrictEqual(await answers(controller(StandaloneValidator({ readMode: true, restoreFunction (o) { const m = { exports: {} }; new Function('module', 'exports', files.get(key(o)))(m, m.exports); return m.exports } }))), filled, 'standalone, reading')
  assert.deepStrictEqual(await answers(fastify({ schemaController: fastifyAta.precompiled({ dir, mode: 'write' }) })), filled, 'precompiled, writing')
  assert.deepStrictEqual(await answers(fastify({ schemaController: fastifyAta.precompiled({ dir, mode: 'read' }) })), filled, 'precompiled, reading')
  // A file written by 0.12.0 has the same name, so mode 'read' starts on it.
  if (ATA_VERSION.startsWith('1.')) {
    const named = JSON.stringify({ coerceTypes: 'array', removeAdditional: true, abortEarly: false })
    const old = [body, querystring].map((s) => crypto.createHash('sha256').update(ATA_VERSION + '\0' + named + '\0' + JSON.stringify(s) + '\0[]').digest('hex').slice(0, 24) + '.cjs')
    assert.deepStrictEqual(fs.readdirSync(dir).sort(), old.sort(), 'the names 0.12.0 gives')
  }
  // A written file answers and fills as the runtime does.
  const nested = { type: 'object', properties: { a: { type: 'integer', default: 1 }, b: { type: 'object', properties: { c: { type: 'string', default: 'z' } }, default: {} }, l: { type: 'array', items: { type: 'object', properties: { k: { type: 'boolean', default: true }, q: { type: 'integer' } }, required: ['k'], additionalProperties: false } } }, required: ['a'], additionalProperties: false }
  const runtime = new Validator(nested, { coerceTypes: 'array', removeAdditional: true, useDefaults: true })
  let code
  StandaloneValidator({ readMode: false, storeFunction: (o, c) => { code = c } })()({ schema: nested })
  const read = StandaloneValidator({ readMode: true, restoreFunction () { const m = { exports: {} }; new Function('module', 'exports', code)(m, m.exports); return m.exports } })()({ schema: nested })
  for (const doc of [{}, { a: '3', x: 1 }, { b: {} }, { b: { c: 1 } }, { l: [{}, { k: 'false', z: 1 }] }, { l: {} }, { l: { q: 'x' } }, { a: 'x' }, 'text', 5, null, undefined]) {
    const mine = structuredClone(doc); const theirs = structuredClone(doc)
    const want = runtime.validate(theirs)
    assert.deepStrictEqual([read(mine) !== false, mine], [want.valid, theirs], JSON.stringify(doc))
    assert.deepStrictEqual((read.errors || []).map((e) => e.instancePath + ' ' + e.message), want.valid ? [] : want.errors.map((e) => e.instancePath + ' ' + e.message), JSON.stringify(doc))
  }
  assert.deepStrictEqual(await answers(fastify(), { useDefaults: false }), asSent, 'the plugin, useDefaults: false')
  fs.rmSync(dir, { recursive: true })
  console.log('ok: a default in a route schema reaches the handler on every setup')
})().catch((e) => { console.error(e.message, e.actual && JSON.stringify([e.actual, e.expected])); process.exit(1) })

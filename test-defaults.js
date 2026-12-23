'use strict'

// A `default` in a route schema reaches the handler, as with Fastify's own
// validator, on every way to set the validator up and on any ata-validator:
// from 2.0 the Validator fills defaults only when it is asked to.
const assert = require('assert')
const fs = require('fs')
const os = require('os')
const path = require('path')
const fastify = require('fastify')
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
  assert.deepStrictEqual(await answers(fastify(), { useDefaults: false }), asSent, 'the plugin, useDefaults: false')
  fs.rmSync(dir, { recursive: true })
  console.log('ok: a default in a route schema reaches the handler on every setup')
})().catch((e) => { console.error(e.message, e.actual && JSON.stringify([e.actual, e.expected])); process.exit(1) })

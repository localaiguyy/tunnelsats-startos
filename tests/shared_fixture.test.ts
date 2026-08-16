import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { getAnnounceEndpointResult } from '../startos/dependencies'

// Consumes the EXACT same fixture corpus as Python tests/test_shared_fixture.py
// (tests/fixtures/wireguard-parser-cases.json).

interface ParserCase {
  name: string
  config: string
  allowIpv6: boolean
  expected: {
    endpointValid: boolean
    endpointHost: string | null
    endpointFamily: 'ipv4' | 'ipv6' | 'hostname' | null
    forwardingPort: number | null
  }
}

function loadCases(): ParserCase[] {
  const url = new URL('./fixtures/wireguard-parser-cases.json', import.meta.url)
  const fixturePath = fileURLToPath(url)
  return JSON.parse(readFileSync(fixturePath, 'utf8')) as ParserCase[]
}

function formatAnnounceEndpoint(host: string, family: string, port: number) {
  if (family === 'ipv6') return `[${host}]:${port}`
  return `${host}:${port}`
}

test('TS parser agrees with the shared corpus for every case', () => {
  const cases = loadCases()
  assert.ok(cases.length >= 16, 'shared corpus must be populated')

  for (const caseItem of cases) {
    test(`case: ${caseItem.name}`, () => {
      const result = getAnnounceEndpointResult(caseItem.config, caseItem.allowIpv6)
      const expected = caseItem.expected

      if (!expected.endpointValid) {
        // Missing or malformed Endpoint/forwarding context => not ok.
        assert.equal(result.ok, false)
        if ('reason' in result) {
          assert.ok(
            result.reason === 'invalid-endpoint' ||
              result.reason === 'missing-endpoint' ||
              result.reason === 'missing-port',
          )
        }
        return
      }

      if (expected.forwardingPort === null) {
        // Documented responsibility difference: TS's getAnnounceEndpointResult
        // additionally requires the forwarding-port comment to build the
        // announce endpoint, so it reports missing-port even though the
        // Endpoint line itself parsed fine.
        assert.equal(result.ok, false)
        assert.equal(result.reason, 'missing-port')
        return
      }

      assert.equal(result.ok, true)
      assert.equal(result.family, expected.endpointFamily)
      assert.equal(
        result.endpoint,
        formatAnnounceEndpoint(
          expected.endpointHost as string,
          expected.endpointFamily as string,
          expected.forwardingPort,
        ),
      )
    })
  }
})

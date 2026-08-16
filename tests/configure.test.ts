import test from 'node:test'
import assert from 'node:assert/strict'
import { validateConfig } from '../startos/actions/configure'

const baseValid = `[Interface]
PrivateKey = secret
Address = 10.0.0.1/32
# VPNPort: 24556

[Peer]
PublicKey = pubkey
Endpoint = ch1.tunnelsats.com:51820
`

// validateConfig validates a WireGuard config's critical fields (issue #20):
// PrivateKey, Address, Endpoint, and port-forwarding metadata whose value must
// fall in the valid TCP/UDP port range 1-65535. A port outside that range is a
// configuration error that must be surfaced rather than silently accepted.

test('validateConfig accepts a well-formed config', () => {
  assert.doesNotThrow(() => validateConfig(baseValid))
})

test('validateConfig accepts boundary ports 1 and 65535', () => {
  assert.doesNotThrow(() => validateConfig(baseValid.replace('24556', '1')))
  assert.doesNotThrow(() => validateConfig(baseValid.replace('24556', '65535')))
})

test('validateConfig rejects a port of 0', () => {
  assert.throws(
    () => validateConfig(baseValid.replace('24556', '0')),
    /Invalid port-forwarding value '0'/,
  )
})

test('validateConfig rejects a port above 65535', () => {
  assert.throws(
    () => validateConfig(baseValid.replace('24556', '65536')),
    /Invalid port-forwarding value '65536'/,
  )
})

test('validateConfig rejects a missing forwarding port', () => {
  const withoutPort = baseValid.replace('# VPNPort: 24556\n', '')
  assert.throws(() => validateConfig(withoutPort), /Missing port-forwarding metadata/)
})

test('validateConfig rejects missing PrivateKey', () => {
  const withoutKey = baseValid.replace('PrivateKey = secret\n', '')
  assert.throws(() => validateConfig(withoutKey), /Missing 'PrivateKey'/)
})

test('validateConfig rejects missing Address', () => {
  const withoutAddress = baseValid.replace('Address = 10.0.0.1/32\n', '')
  assert.throws(() => validateConfig(withoutAddress), /Missing 'Address'/)
})

test('validateConfig rejects missing Endpoint', () => {
  const withoutEndpoint = baseValid.replace(
    'Endpoint = ch1.tunnelsats.com:51820\n',
    '',
  )
  assert.throws(() => validateConfig(withoutEndpoint), /Missing 'Endpoint'/)
})

test('validateConfig accepts commented-out fake fields', () => {
  // Comments must be ignored; the real fields still drive validation.
  const withComments = baseValid.replace(
    'PrivateKey = secret',
    '# PrivateKey = fake\nPrivateKey = secret',
  )
  assert.doesNotThrow(() => validateConfig(withComments))
})

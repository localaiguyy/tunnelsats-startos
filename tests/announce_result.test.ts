import test from 'node:test'
import assert from 'node:assert/strict'
import {
  getAnnounceEndpointResult,
  getAnnounceEndpoint,
} from '../startos/dependencies'

const v4config = `[Interface]
PrivateKey = secret
Address = 10.0.0.1/32
# VPNPort: 24556

[Peer]
PublicKey = pubkey
Endpoint = ch1.tunnelsats.com:51820
`

const v6config = `[Interface]
PrivateKey = secret
Address = fd00::1/128
# VPNPort: 24556

[Peer]
PublicKey = pubkey
Endpoint = 2001:db8::1
`

const v6bracketed = `[Interface]
PrivateKey = secret
Address = fd00::1/128
# VPNPort: 24556

[Peer]
PublicKey = pubkey
Endpoint = [2001:db8::1]:51820
`

test('getAnnounceEndpointResult returns ok ipv4 for hostname endpoint', () => {
  const res = getAnnounceEndpointResult(v4config)
  assert.deepEqual(res, {
    ok: true,
    endpoint: 'ch1.tunnelsats.com:24556',
    family: 'hostname',
  })
})

test('getAnnounceEndpointResult returns ipv6-disabled when allowIpv6 is false', () => {
  const res = getAnnounceEndpointResult(v6config, false)
  assert.deepEqual(res, {
    ok: false,
    reason: 'ipv6-disabled',
    endpoint: '[2001:db8::1]:24556',
  })
  // Endpoint unchanged
  const bracketed = getAnnounceEndpointResult(v6bracketed, false)
  assert.equal(bracketed.ok, false)
  if (bracketed.ok === false) {
    assert.equal(bracketed.reason, 'ipv6-disabled')
  }
})

test('getAnnounceEndpointResult returns ok ipv6 when allowIpv6 is true', () => {
  const res = getAnnounceEndpointResult(v6config, true)
  assert.deepEqual(res, {
    ok: true,
    endpoint: '[2001:db8::1]:24556',
    family: 'ipv6',
  })
})

test('getAnnounceEndpointResult distinguishes missing endpoint from ipv6-disabled', () => {
  const noEndpoint = `[Interface]
PrivateKey = secret
# VPNPort: 24556
`
  assert.deepEqual(getAnnounceEndpointResult(noEndpoint), {
    ok: false,
    reason: 'missing-endpoint',
  })

  const noPort = `[Interface]
PrivateKey = secret
Address = 10.0.0.1/32
[Peer]
PublicKey = pubkey
Endpoint = ch1.tunnelsats.com:51820
`
  assert.deepEqual(getAnnounceEndpointResult(noPort), {
    ok: false,
    reason: 'missing-port',
  })
})

test('getAnnounceEndpoint returns null for ipv6-disabled and string otherwise', () => {
  // Backward-compatibility wrapper collapses failures to null
  assert.equal(getAnnounceEndpoint(v6config, false), null)
  assert.equal(getAnnounceEndpoint(v4config), 'ch1.tunnelsats.com:24556')
})

test('getAnnounceEndpointResult rejects malformed IPv6', () => {
  const malformed = `[Interface]
PrivateKey = secret
Address = fd00::1/128
# VPNPort: 24556

[Peer]
PublicKey = pubkey
Endpoint = 2001:db8:
`
  assert.deepEqual(getAnnounceEndpointResult(malformed, true), {
    ok: false,
    reason: 'invalid-endpoint',
  })
})

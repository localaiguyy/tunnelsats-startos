import test from 'node:test'
import assert from 'node:assert/strict'
import {
  getDependenciesForConfig,
  planDependenciesEffects,
  applyDependenciesEffects,
} from '../startos/dependencies'

test('getDependenciesForConfig returns empty object when disabled or unconfigured', () => {
  assert.deepEqual(getDependenciesForConfig(null), {})
  assert.deepEqual(getDependenciesForConfig({ enabled: false }), {})
  assert.deepEqual(getDependenciesForConfig({ enabled: false, 'target-node': 'cln' }), {})
  assert.deepEqual(getDependenciesForConfig({ enabled: false, 'target-node': 'lnd' }), {})
})

test('getDependenciesForConfig returns LND dependency when enabled and target-node is lnd', () => {
  const res = getDependenciesForConfig({ enabled: true, 'target-node': 'lnd' })
  assert.deepEqual(res, {
    lnd: {
      kind: 'running',
      versionRange: '>=0.15.5:0',
      healthChecks: ['lnd'],
    },
  })
})

test('getDependenciesForConfig returns c-lightning dependency when enabled and target-node is cln', () => {
  const res = getDependenciesForConfig({ enabled: true, 'target-node': 'cln' })
  assert.deepEqual(res, {
    'c-lightning': {
      kind: 'running',
      versionRange: '>=23.2.2:0',
      healthChecks: ['lightningd'],
    },
  })
})

// --- planDependenciesEffects (pure policy) ---

const v4conf = `[Interface]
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

const noEndpointConf = `[Interface]
PrivateKey = secret
Address = 10.0.0.1/32
# VPNPort: 24556
`

const noPortConf = `[Interface]
PrivateKey = secret
Address = 10.0.0.1/32
[Peer]
PublicKey = pubkey
Endpoint = ch1.tunnelsats.com:51820
`

const malformedConf = `[Interface]
PrivateKey = secret
Address = fd00::1/128
# VPNPort: 24556

[Peer]
PublicKey = pubkey
Endpoint = 2001:db8:
`

function ops(effects: ReturnType<typeof planDependenciesEffects>) {
  return effects.map((e) => e.op)
}

function findCreate(effects: ReturnType<typeof planDependenciesEffects>) {
  return effects.find((e) => e.op === 'createTask')
}

function allCreates(effects: ReturnType<typeof planDependenciesEffects>) {
  return effects
    .filter((e) => e.op === 'createTask')
    .map((e) => (e as { packageId: string }).packageId)
}

function clearIds(effects: ReturnType<typeof planDependenciesEffects>) {
  return effects
    .filter((e) => e.op === 'clearTask')
    .map((e) => (e as { replayId: string }).replayId)
}

test('plan: disabled config clears both stale tasks and creates nothing', () => {
  const effects = planDependenciesEffects({ enabled: false })
  assert.deepEqual(clearIds(effects), [
    'lnd:custom-external-host-config',
    'c-lightning:config',
  ])
  assert.deepEqual(allCreates(effects), [])
  assert.deepEqual(
    ops(effects),
    ['clearTask', 'clearTask'],
  )
})

test('plan: enabled + LND + IPv4/hostname creates LND task, no CLN task', () => {
  const effects = planDependenciesEffects({
    enabled: true,
    'target-node': 'lnd',
    'tunnelsats-conf': v4conf,
    'allow-ipv6': false,
  })
  const create = findCreate(effects)
  assert.ok(create)
  assert.equal(create.packageId, 'lnd')
  assert.equal(create.severity, 'important')
  const opts = create.options as { input: { set: { 'custom-external-host': string } } }
  assert.equal(opts.input.set['custom-external-host'], 'ch1.tunnelsats.com:24556')
  assert.deepEqual(allCreates(effects), ['lnd'])
})

test('plan: enabled + CLN + IPv4/hostname creates CLN task, no LND task', () => {
  const effects = planDependenciesEffects({
    enabled: true,
    'target-node': 'cln',
    'tunnelsats-conf': v4conf,
    'allow-ipv6': false,
  })
  const create = findCreate(effects)
  assert.ok(create)
  assert.equal(create.packageId, 'c-lightning')
  assert.equal(create.severity, 'important')
  const opts = create.options as { input: { set: { 'custom-external-host': string } } }
  assert.equal(opts.input.set['custom-external-host'], 'ch1.tunnelsats.com:24556')
  assert.deepEqual(allCreates(effects), ['c-lightning'])
})

test('plan: target switch removes old task and creates new task', () => {
  const lnd = planDependenciesEffects({
    enabled: true,
    'target-node': 'lnd',
    'tunnelsats-conf': v4conf,
    'allow-ipv6': false,
  })
  const cln = planDependenciesEffects({
    enabled: true,
    'target-node': 'cln',
    'tunnelsats-conf': v4conf,
    'allow-ipv6': false,
  })
  assert.deepEqual(allCreates(lnd), ['lnd'])
  assert.deepEqual(allCreates(cln), ['c-lightning'])
  // Both plans always clear BOTH LND and CLN stale tasks, so switching
  // target removes the previous target's task (it is cleared, not recreated).
  assert.deepEqual(clearIds(cln), [
    'lnd:custom-external-host-config',
    'c-lightning:config',
  ])
})

test('plan: IPv6 + allow-ipv6=true produces bracketed IPv6 announce endpoint', () => {
  const effects = planDependenciesEffects({
    enabled: true,
    'target-node': 'lnd',
    'tunnelsats-conf': v6config,
    'allow-ipv6': true,
  })
  const create = findCreate(effects)
  assert.ok(create)
  const opts = create.options as { input: { set: { 'custom-external-host': string } } }
  assert.equal(opts.input.set['custom-external-host'], '[2001:db8::1]:24556')
})

test('plan: IPv6 + allow-ipv6=false creates NO config-changing LND/CLN task and surfaces a warning notification', () => {
  const effects = planDependenciesEffects({
    enabled: true,
    'target-node': 'lnd',
    'tunnelsats-conf': v6config,
    'allow-ipv6': false,
  })
  // The critical regression: no config-mutating task is created, so the node's
  // existing custom-external-host is never clobbered to null.
  assert.deepEqual(allCreates(effects), [])
  const notify = effects.find((e) => e.op === 'notify')
  assert.ok(notify)
  assert.equal(notify.level, 'warning')
  assert.match(notify.message, /IPv6/)
  assert.match(notify.message, /LND\/CLN/)
})

test('plan: missing endpoint creates no misleading task', () => {
  const effects = planDependenciesEffects({
    enabled: true,
    'target-node': 'lnd',
    'tunnelsats-conf': noEndpointConf,
    'allow-ipv6': false,
  })
  assert.deepEqual(allCreates(effects), [])
  assert.deepEqual(
    effects.filter((e) => e.op === 'notify'),
    [],
  )
})

test('plan: missing forwarding port creates no misleading task', () => {
  const effects = planDependenciesEffects({
    enabled: true,
    'target-node': 'lnd',
    'tunnelsats-conf': noPortConf,
    'allow-ipv6': false,
  })
  assert.deepEqual(allCreates(effects), [])
})

test('plan: malformed endpoint creates no misleading task', () => {
  const effects = planDependenciesEffects({
    enabled: true,
    'target-node': 'lnd',
    'tunnelsats-conf': malformedConf,
    'allow-ipv6': false,
  })
  assert.deepEqual(allCreates(effects), [])
})

// --- applyDependenciesEffects (SDK-effect adapter) ---

interface FakeActions {
  calls: string[]
  clearTask: (...args: unknown[]) => Promise<null>
  createTask: (...args: unknown[]) => Promise<null>
  notify: (...args: unknown[]) => Promise<null>
}

function makeFakeActions(): FakeActions {
  const calls: string[] = []
  return {
    calls,
    clearTask: async (...args: unknown[]) => {
      const ids = (args.slice(1) as string[]).join(',')
      calls.push(`clearTask ${ids}`)
      return null
    },
    createTask: async (...args: unknown[]) => {
      const packageId = args[1] as string
      const options = args[4] as { input: { set: { 'custom-external-host': string } } }
      calls.push(
        `createTask ${packageId} ${options.input.set['custom-external-host']}`,
      )
      return null
    },
    notify: async (...args: unknown[]) => {
      const params = args[1] as { level: string; title: string }
      calls.push(`notify ${params.level} ${params.title}`)
      return null
    },
  }
}

async function runAdapter(config: Parameters<typeof planDependenciesEffects>[0]) {
  const fake = makeFakeActions()
  await applyDependenciesEffects(fake as never, {} as never, config)
  return fake.calls
}

test('adapter: IPv4 LND flow clears both tasks then creates the LND task only', async () => {
  const calls = await runAdapter({
    enabled: true,
    'target-node': 'lnd',
    'tunnelsats-conf': v4conf,
    'allow-ipv6': false,
  })
  assert.deepEqual(calls, [
    'clearTask lnd:custom-external-host-config',
    'clearTask c-lightning:config',
    'createTask lnd ch1.tunnelsats.com:24556',
  ])
})

test('adapter: IPv4 CLN flow clears both tasks then creates the CLN task only', async () => {
  const calls = await runAdapter({
    enabled: true,
    'target-node': 'cln',
    'tunnelsats-conf': v4conf,
    'allow-ipv6': false,
  })
  assert.deepEqual(calls, [
    'clearTask lnd:custom-external-host-config',
    'clearTask c-lightning:config',
    'createTask c-lightning ch1.tunnelsats.com:24556',
  ])
})

test('adapter: disabled flow clears both tasks and creates nothing', async () => {
  const calls = await runAdapter({ enabled: false })
  assert.deepEqual(calls, [
    'clearTask lnd:custom-external-host-config',
    'clearTask c-lightning:config',
  ])
})

test('adapter: IPv6-disabled performs NO LND/CLN configuration mutation, only a warning notification', async () => {
  const calls = await runAdapter({
    enabled: true,
    'target-node': 'cln',
    'tunnelsats-conf': v6config,
    'allow-ipv6': false,
  })
  // The entire set of side effects: clear both tasks, then a warning.
  // Crucially there is NO createTask call (which would clobber
  // custom-external-host to null in the old implementation).
  assert.deepEqual(calls, [
    'clearTask lnd:custom-external-host-config',
    'clearTask c-lightning:config',
    'notify warning TunnelSats IPv6 announcements disabled',
  ])
})

test('adapter: missing endpoint performs no LND/CLN configuration mutation', async () => {
  const calls = await runAdapter({
    enabled: true,
    'target-node': 'lnd',
    'tunnelsats-conf': noEndpointConf,
    'allow-ipv6': false,
  })
  assert.deepEqual(calls, [
    'clearTask lnd:custom-external-host-config',
    'clearTask c-lightning:config',
  ])
})

test('adapter: missing forwarding port performs no LND/CLN configuration mutation', async () => {
  const calls = await runAdapter({
    enabled: true,
    'target-node': 'lnd',
    'tunnelsats-conf': noPortConf,
    'allow-ipv6': false,
  })
  assert.deepEqual(calls, [
    'clearTask lnd:custom-external-host-config',
    'clearTask c-lightning:config',
  ])
})

test('adapter: malformed endpoint performs no LND/CLN configuration mutation', async () => {
  const calls = await runAdapter({
    enabled: true,
    'target-node': 'lnd',
    'tunnelsats-conf': malformedConf,
    'allow-ipv6': false,
  })
  assert.deepEqual(calls, [
    'clearTask lnd:custom-external-host-config',
    'clearTask c-lightning:config',
  ])
})

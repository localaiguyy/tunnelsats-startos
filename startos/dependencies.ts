import { isIPv6, isIPv4 } from 'node:net'
import { sdk } from './sdk'
import { configJson } from './fileModels/config.json'
import { i18n } from './i18n'
import { parseWireguardTunnelInfo } from './utils'
import { customExternalHostConfig } from 'lnd-startos/startos/actions/config/customExternalHost'
import { config as clnConfigAction } from 'cln-startos/startos/actions/config/config'

export type AnnounceEndpointResult =
  | { ok: true; endpoint: string; family: 'ipv4' | 'ipv6' | 'hostname' }
  | { ok: false; reason: 'missing-config' }
  | { ok: false; reason: 'missing-endpoint' }
  | { ok: false; reason: 'missing-port' }
  | { ok: false; reason: 'invalid-endpoint' }
  | { ok: false; reason: 'ipv6-disabled'; endpoint?: string }

export interface TargetGatewayConfig {
  targetPackage: 'lnd' | 'c-lightning'
  clearPackage: 'lnd' | 'c-lightning'
  gatewayName: string
  announceEndpoint: string | null
}

export function getAnnounceEndpointResult(
  wgConf: string | null | undefined,
  allowIpv6 = false,
): AnnounceEndpointResult {
  if (!wgConf) return { ok: false, reason: 'missing-config' }

  const info = parseWireguardTunnelInfo(wgConf)
  if (!info.endpoint) return { ok: false, reason: 'missing-endpoint' }
  const fullEndpoint = info.endpoint.trim()

  if (info.vpnPort === undefined) return { ok: false, reason: 'missing-port' }
  const vpnPort = String(info.vpnPort)

  // 1. Bracketed IPv6 e.g. [2001:db8::1]:51820 or [2001:db8::1]
  if (fullEndpoint.startsWith('[')) {
    const closingBracket = fullEndpoint.indexOf(']')
    if (closingBracket === -1) return { ok: false, reason: 'invalid-endpoint' }
    const ipCandidate = fullEndpoint.substring(1, closingBracket)
    if (!isIPv6(ipCandidate)) return { ok: false, reason: 'invalid-endpoint' }
    if (!allowIpv6) {
      return { ok: false, reason: 'ipv6-disabled', endpoint: `[${ipCandidate}]:${vpnPort}` }
    }
    return { ok: true, endpoint: `[${ipCandidate}]:${vpnPort}`, family: 'ipv6' }
  }

  // 2. Unbracketed IPv6 without port e.g. 2001:db8::1
  if (isIPv6(fullEndpoint)) {
    if (!allowIpv6) {
      return { ok: false, reason: 'ipv6-disabled', endpoint: `[${fullEndpoint}]:${vpnPort}` }
    }
    return { ok: true, endpoint: `[${fullEndpoint}]:${vpnPort}`, family: 'ipv6' }
  }

  // 3. Unbracketed IPv6 with explicit port e.g. 2001:db8::1:51820
  const lastColonIndex = fullEndpoint.lastIndexOf(':')
  if (lastColonIndex !== -1) {
    const ipCandidate = fullEndpoint.substring(0, lastColonIndex)
    const portCandidate = fullEndpoint.substring(lastColonIndex + 1)
    if (isIPv6(ipCandidate) && /^\d+$/.test(portCandidate)) {
      if (!allowIpv6) {
        return { ok: false, reason: 'ipv6-disabled', endpoint: `[${ipCandidate}]:${vpnPort}` }
      }
      return { ok: true, endpoint: `[${ipCandidate}]:${vpnPort}`, family: 'ipv6' }
    }
  }

  // 4. Reject any remaining malformed IPv6 strings containing colons
  if (fullEndpoint.includes(':') && !isIPv4(fullEndpoint.split(':')[0])) {
    const parts = fullEndpoint.split(':')
    if (parts.length > 2) return { ok: false, reason: 'invalid-endpoint' }
  }

  const host = fullEndpoint.split(':')[0]
  if (!host) return { ok: false, reason: 'invalid-endpoint' }

  // Determine family of the host portion for the result. At this point any
  // IPv6 endpoint has already been handled and returned above; `host` is the
  // port-stripped value, so only an IPv4 literal or a hostname can remain.
  const family = isIPv6(host) ? 'ipv6' : isIPv4(host) ? 'ipv4' : 'hostname'
  return { ok: true, endpoint: `${host}:${vpnPort}`, family }
}

/**
 * Legacy wrapper retained for backward compatibility. New code should prefer
 * {@link getAnnounceEndpointResult} so that distinct failure modes (especially
 * an IPv6 endpoint disabled by `allow-ipv6`) are not collapsed into `null`.
 */
export function getAnnounceEndpoint(
  wgConf: string | null | undefined,
  allowIpv6 = false,
): string | null {
  const result = getAnnounceEndpointResult(wgConf, allowIpv6)
  return result.ok ? result.endpoint : null
}

export function getTargetGatewayConfig(
  config: {
    enabled?: boolean
    'target-node'?: 'lnd' | 'cln'
    'tunnelsats-conf'?: string | null
    'allow-ipv6'?: boolean
  } | null | undefined,
): TargetGatewayConfig | null {
  if (!config?.enabled) return null

  const targetNode = config['target-node'] === 'cln' ? 'cln' : 'lnd'
  const targetPackage = targetNode === 'cln' ? 'c-lightning' : 'lnd'
  const clearPackage = targetNode === 'cln' ? 'lnd' : 'c-lightning'
  const announceEndpoint = getAnnounceEndpoint(
    config['tunnelsats-conf'],
    config['allow-ipv6'],
  )

  return {
    targetPackage,
    clearPackage,
    gatewayName: 'tunnelsats',
    announceEndpoint,
  }
}

export function getGatewayTaskDetails(
  targetPackage: 'lnd' | 'c-lightning',
  announceEndpoint: string,
) {
  const isLnd = targetPackage === 'lnd'
  return {
    targetPackage,
    clearTaskKey: isLnd
      ? 'c-lightning:config'
      : 'lnd:custom-external-host-config',
    reason: i18n('Advertise TunnelSats VPN endpoint to the Lightning Network'),
    input: {
      kind: 'partial' as const,
      accept: [{ 'custom-external-host': announceEndpoint }],
      set: { 'custom-external-host': announceEndpoint },
    },
  }
}

export function getDependenciesForConfig(
  config: { enabled?: boolean; 'target-node'?: 'lnd' | 'cln' } | null | undefined,
) {
  if (!config?.enabled) {
    return {}
  }

  if (config['target-node'] === 'cln') {
    return {
      'c-lightning': {
        kind: 'running' as const,
        versionRange: '>=23.2.2:0',
        healthChecks: ['lightningd'],
      },
    }
  }

  return {
    lnd: {
      kind: 'running' as const,
      versionRange: '>=0.15.5:0',
      healthChecks: ['lnd'],
    },
  }
}

export type DependencyConfig = Parameters<typeof configJson['read']>[0] extends never
  ? { enabled?: boolean; 'target-node'?: 'lnd' | 'cln'; 'tunnelsats-conf'?: string | null; 'allow-ipv6'?: boolean } | null
  : { enabled?: boolean; 'target-node'?: 'lnd' | 'cln'; 'tunnelsats-conf'?: string | null; 'allow-ipv6'?: boolean } | null

/**
 * A single side effect that `setDependencies` must perform, described purely
 * so it can be asserted in unit tests without a live StartOS effects system.
 */
export type DependencyEffect =
  | { op: 'clearTask'; replayId: string }
  | {
      op: 'createTask'
      packageId: 'lnd' | 'c-lightning'
      action: unknown
      severity: 'important'
      options: unknown
    }
  | { op: 'notify'; level: 'warning'; title: string; message: string }

const LND_TASK_ID = 'lnd:custom-external-host-config'
const CLN_TASK_ID = 'c-lightning:config'

function createTaskOptions(announceEndpoint: string) {
  return {
    input: {
      kind: 'partial',
      accept: [{ 'custom-external-host': announceEndpoint }],
      set: { 'custom-external-host': announceEndpoint },
    },
    when: { condition: 'input-not-matches', once: false },
    reason: i18n('Advertise TunnelSats VPN endpoint to the Lightning Network'),
  }
}

const IPV6_DISABLED_MESSAGE = i18n(
  'TunnelSats detected an IPv6 endpoint, but IPv6 announcements are disabled. The tunnel itself may still operate, but the LND/CLN one-click announce configuration cannot be generated unless IPv6 coexistence is enabled or an IPv4/hostname endpoint is used.',
)

/**
 * Pure policy: compute the exact list of dependency side effects (task clears,
 * task creates, warnings) for a given config. Does not touch the SDK; this is
 * the single place the announce/1-click policy is defined and unit-tested.
 */
export function planDependenciesEffects(
  config: {
    enabled?: boolean
    'target-node'?: 'lnd' | 'cln'
    'tunnelsats-conf'?: string | null
    'allow-ipv6'?: boolean
  } | null | undefined,
): DependencyEffect[] {
  const effects: DependencyEffect[] = []

  // Always clear stale announce tasks first; they are re-created below when
  // a usable endpoint exists.
  effects.push({ op: 'clearTask', replayId: LND_TASK_ID })
  effects.push({ op: 'clearTask', replayId: CLN_TASK_ID })

  const announceResult = getAnnounceEndpointResult(
    config?.['tunnelsats-conf'],
    config?.['allow-ipv6'],
  )

  if (config?.enabled && announceResult.ok) {
    const announceEndpoint = announceResult.endpoint
    if (config['target-node'] === 'lnd') {
      effects.push({
        op: 'createTask',
        packageId: 'lnd',
        action: customExternalHostConfig,
        severity: 'important',
        options: createTaskOptions(announceEndpoint),
      })
    } else if (config['target-node'] === 'cln') {
      effects.push({
        op: 'createTask',
        packageId: 'c-lightning',
        action: clnConfigAction,
        severity: 'important',
        options: createTaskOptions(announceEndpoint),
      })
    }
  } else if (
    config?.enabled &&
    announceResult.ok === false &&
    announceResult.reason === 'ipv6-disabled'
  ) {
    // The endpoint is valid IPv6 but `allow-ipv6` is off. Surface an explicit
    // NON-DESTRUCTIVE warning (a notification) instead of an actionable
    // LND/CLN config task, so the user is never offered a task whose effect is
    // to clear their existing external-host setting to null.
    //
    // Idempotency/dedup policy: the SDK exposes only `sdk.notification.create`
    // (no app-side list/dedup/check API), and `setDependencies` may re-run
    // reactively (via the init harness' constRetry) whenever the watched config
    // changes, or on each package start while the same IPv6-disabled state
    // remains active. Each re-run issues a fresh `create` with identical
    // level/title/message. Deduplication of repeated identical notifications is
    // the responsibility of the StartOS host notification system (which keeps a
    // logical `code` per notification and persists/coalesces entries), not of
    // this package. No config-mutating LND/CLN task is created here, so this
    // warning can never alter node config even when re-evaluated.
    effects.push({
      op: 'notify',
      level: 'warning',
      title: i18n('TunnelSats IPv6 announcements disabled'),
      message: IPV6_DISABLED_MESSAGE,
    })
  }

  return effects
}

type Effects = Parameters<typeof sdk.action.createTask>[0]

interface DependencyActions {
  clearTask: (effects: Effects, ...replayIds: string[]) => Promise<null>
  createTask: typeof sdk.action.createTask
  notify: typeof sdk.notification.create
}

/**
 * Small SDK-effect adapter: executes a dependency effect plan against the
 * StartOS SDK. Kept separate from {@link planDependenciesEffects} so the pure
 * policy can be tested without a live effects system.
 */
export async function applyDependenciesEffects(
  actions: DependencyActions,
  effects: Effects,
  config: {
    enabled?: boolean
    'target-node'?: 'lnd' | 'cln'
    'tunnelsats-conf'?: string | null
    'allow-ipv6'?: boolean
  } | null | undefined,
): Promise<void> {
  const plan = planDependenciesEffects(config)
  for (const effect of plan) {
    switch (effect.op) {
      case 'clearTask':
        await actions.clearTask(effects, effect.replayId)
        break
      case 'createTask':
        await actions.createTask(
          effects,
          effect.packageId,
          effect.action as Parameters<typeof sdk.action.createTask>[2],
          effect.severity,
          effect.options as Parameters<typeof sdk.action.createTask>[4],
        )
        break
      case 'notify':
        await actions.notify(effects, {
          level: effect.level,
          title: effect.title,
          message: effect.message,
        })
        break
    }
  }
}

export const setDependencies = sdk.setupDependencies(async ({ effects }) => {
  const config = await configJson.read().const(effects)
  const gatewayConfig = getTargetGatewayConfig(config)

  if (gatewayConfig && gatewayConfig.announceEndpoint) {
    const taskDetails = getGatewayTaskDetails(
      gatewayConfig.targetPackage,
      gatewayConfig.announceEndpoint,
    )

    if (gatewayConfig.targetPackage === 'lnd') {
      await sdk.action.createTask(
        effects,
        'lnd',
        customExternalHostConfig,
        'important',
        {
          input: taskDetails.input,
          when: { condition: 'input-not-matches', once: false },
          reason: taskDetails.reason,
        },
      )
      await sdk.action.clearTask(effects, taskDetails.clearTaskKey)
    } else {
      await sdk.action.createTask(
        effects,
        'c-lightning',
        clnConfigAction,
        'important',
        {
          input: taskDetails.input,
          when: { condition: 'input-not-matches', once: false },
          reason: taskDetails.reason,
        },
      )
      await sdk.action.clearTask(effects, taskDetails.clearTaskKey)
    }
  } else {
    await sdk.action.clearTask(effects, 'lnd:custom-external-host-config')
    await sdk.action.clearTask(effects, 'c-lightning:config')
  }

  return getDependenciesForConfig(config)
})

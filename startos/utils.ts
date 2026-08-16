import { isIPv6 } from 'node:net'

export interface WireguardTunnelInfo {
  privateKey?: string
  address?: string
  endpoint?: string
  serverDomain?: string
  publicKey?: string
  presharedKey?: string
  vpnPort?: number
}

export function parseWireguardTunnelInfo(
  wgConf: string | null | undefined,
): WireguardTunnelInfo {
  if (!wgConf) return {}

  const info: WireguardTunnelInfo = {}

  const privMatch = wgConf.match(/^\s*(?!#|;)\s*PrivateKey\s*=\s*(.+)/im)
  if (privMatch) info.privateKey = privMatch[1].trim()

  const addrMatch = wgConf.match(/^\s*(?!#|;)\s*Address\s*=\s*(.+)/im)
  if (addrMatch) info.address = addrMatch[1].trim()

  const endMatch = wgConf.match(/^\s*(?!#|;)\s*Endpoint\s*=\s*(.+)/im)
  if (endMatch) info.endpoint = endMatch[1].trim()

  const pubMatch = wgConf.match(/^\s*(?!#|;)\s*PublicKey\s*=\s*(.+)/im)
  if (pubMatch) info.publicKey = pubMatch[1].trim()

  const pskMatch = wgConf.match(/^\s*(?!#|;)\s*PresharedKey\s*=\s*(.+)/im)
  if (pskMatch) info.presharedKey = pskMatch[1].trim()

  const portMatch = wgConf.match(/#\s*(?:VPNPort|Port Forwarding):\s*(\d+)/i)
  if (portMatch) info.vpnPort = parseInt(portMatch[1].trim(), 10)

  const serverMatch = wgConf.match(/#\s*Server:\s*(.+)/i)
  if (serverMatch) {
    info.serverDomain = serverMatch[1].trim()
  } else if (info.endpoint) {
    if (info.endpoint.startsWith('[')) {
      const closingBracket = info.endpoint.indexOf(']')
      if (closingBracket !== -1) {
        info.serverDomain = info.endpoint.substring(1, closingBracket)
      }
    } else {
      const lastColonIndex = info.endpoint.lastIndexOf(':')
      if (
        lastColonIndex !== -1 &&
        isIPv6(info.endpoint.substring(0, lastColonIndex))
      ) {
        info.serverDomain = info.endpoint.substring(0, lastColonIndex)
      } else if (isIPv6(info.endpoint)) {
        info.serverDomain = info.endpoint
      } else {
        info.serverDomain = info.endpoint.split(':')[0]
      }
    }
  }

  return info
}

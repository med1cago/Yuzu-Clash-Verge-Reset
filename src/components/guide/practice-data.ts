import type { Rule } from 'tauri-plugin-mihomo-api'

export const practiceRules: Rule[] = [
  {
    type: 'Domain',
    payload: 'live.example',
    proxy: '节点选择',
    index: 0,
    size: 1,
  },
  {
    type: 'Domain',
    payload: 'docs.example',
    proxy: 'DIRECT',
    index: 1,
    size: 1,
  },
  { type: 'Match', payload: '', proxy: 'DIRECT', index: 2, size: 1 },
]

export function practiceConnections() {
  const start = new Date().toISOString()
  const [proxied, direct] = practiceRules.slice(0, 2).map(
    (rule, index): IConnectionsItem => ({
      id: 'guide-' + rule.payload,
      metadata: {
        network: 'tcp',
        type: 'HTTPS',
        host: rule.payload,
        sourceIP: '127.0.0.1',
        sourcePort: '50123',
        destinationPort: '443',
        destinationIP: index === 0 ? '192.0.2.10' : '192.0.2.11',
        process: 'Browser',
      },
      curUpload: 0,
      curDownload: 0,
      upload: 1024,
      download: index === 0 ? 12345678 : 32768,
      start,
      chains: index === 0 ? ['东京 01', rule.proxy] : [rule.proxy],
      rule: 'Domain',
      rulePayload: rule.payload,
    }),
  )
  return { activeConnections: [direct], closedConnections: [proxied] }
}

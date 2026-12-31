import { DragDropProvider } from '@dnd-kit/react'

import { useGuide } from '@/components/guide/context'
import { ProxyItemView } from '@/components/proxy/proxy-item'
import { ProxyRender } from '@/components/proxy/proxy-render'
import { DEFAULT_STATE } from '@/components/proxy/use-head-state'
import type { IRenderItem } from '@/components/proxy/use-render-list'

const practiceGroup: IRenderItem = {
  type: 0,
  key: 'ririko-practice',
  headState: DEFAULT_STATE,
  group: {
    name: '节点选择 · 练习订阅',
    type: 'Selector',
    now: '东京 01',
    history: [],
    members: [
      { kind: 'node', name: '东京 01', recordId: 'practice-tokyo' },
      { kind: 'node', name: '大阪 02', recordId: 'practice-osaka' },
    ],
    udp: false,
    xudp: false,
    tfo: false,
    mptcp: false,
    smux: false,
  },
}

export function PracticeGroup({ summary = false }: { summary?: boolean } = {}) {
  const { line } = useGuide()
  const open = [
    'proxies.delay',
    'proxies.latency',
    'proxies.pick',
    'proxies.picked',
    'home.open',
  ].includes(line)
  const picked = summary || line === 'proxies.picked' || line === 'home.open'
  const group = { ...practiceGroup.group, now: picked ? '东京 01' : '大阪 02' }
  return (
    <DragDropProvider>
      <div data-guide="proxies.groups">
        <ProxyRender
          item={{
            ...practiceGroup,
            group,
            headState: { ...DEFAULT_STATE, open },
          }}
          onHeadState={() => {}}
          onChangeProxy={() => {}}
        />
      </div>
      {(open || summary) &&
        group.members.map(
          (ref) =>
            ref.kind === 'node' &&
            (!summary || ref.name === group.now) && (
              <ProxyItemView
                key={ref.recordId}
                guideTarget={ref.recordId === 'practice-tokyo'}
                group={group}
                member={{
                  kind: 'node',
                  ref,
                  node: {
                    name: ref.name,
                    recordId: ref.recordId,
                    type: 'Shadowsocks',
                    source: { kind: 'core', proxyName: ref.name },
                    history: [],
                    udp: true,
                    xudp: false,
                    tfo: false,
                    mptcp: false,
                    smux: false,
                  },
                }}
                selected={group.now === ref.name}
                delayValue={
                  ref.recordId === 'practice-osaka'
                    ? 52
                    : line === 'proxies.delay'
                      ? 46
                      : 28
                }
                timeout={5000}
                isPreset={false}
                onDelay={async () => {}}
              />
            ),
        )}
    </DragDropProvider>
  )
}

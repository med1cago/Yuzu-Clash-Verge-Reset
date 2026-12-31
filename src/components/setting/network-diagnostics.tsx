import {
  CheckCircleRounded,
  ErrorRounded,
  InfoRounded,
  NetworkCheckRounded,
  ReplayRounded,
} from '@mui/icons-material'
import { Box, Button, LinearProgress, Stack, Typography } from '@mui/material'
import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { useNavigate } from 'react-router'

import { useGuide } from '@/components/guide/context'
import {
  fields,
  explain,
  priorityIssue,
  suggestions,
  type Diagnosis,
  type ReviewAction,
} from '@/components/guide/diagnosis'
import { useVerge } from '@/hooks/use-verge'
import { dismissFault } from '@/services/bus/peek'
import { runNetworkDiagnosis } from '@/services/cmds'
import { compareNodes, type Comparison } from '@/services/node-comparison'
import { DEFAULT_DELAY_TIMEOUT } from '@/utils/delay'

import { SettingList } from './mods/setting-comp'

type Report = Awaited<ReturnType<typeof runNetworkDiagnosis>>
type Result = [string, 'ok' | 'info' | 'error', string]
const icons = { ok: CheckCircleRounded, info: InfoRounded, error: ErrorRounded }
const remote: Record<string, Result> = {
  verified: ['代理线路', 'ok', '已通过节点访问 Cloudflare'],
  direct: ['代理线路', 'info', '测试走了直连，未验证节点'],
  unknown: ['代理线路', 'info', '目标可达，未能确认经过哪个节点'],
  failed: ['代理线路', 'error', '请求失败，请检查节点和代理端口'],
  unexpected: ['代理线路', 'error', '响应异常，请检查是否需要网络登录'],
  timeout: ['代理线路', 'error', '线路测试超时'],
  skipped: ['代理线路', 'info', '无可用代理端口，已跳过'],
}
const proxy: Record<string, Result> = {
  ours: ['系统代理', 'ok', '指向重制版'],
  pac: ['系统代理', 'ok', '使用重制版 PAC'],
  other: ['系统代理', 'info', '指向其他地址，请确认代理设置'],
  off: ['系统代理', 'info', '未开启'],
  unknown: ['系统代理', 'info', '无法确认当前指向'],
}

function rows(r: Report): Result[] {
  return [
    r.route
      ? ['本地网络', 'ok', '有可用 IPv4 路由']
      : ['本地网络', 'error', '无 IPv4 路由，请检查网络连接'],
    r.dns
      ? ['DNS 解析', 'ok', '域名解析成功']
      : ['DNS 解析', 'error', '测试域名解析失败'],
    r.port
      ? ['Mihomo 内核', 'ok', '已响应 · 端口 ' + r.port]
      : [
          'Mihomo 内核',
          'error',
          r.port === 0 ? '请检查混合代理端口' : '未响应，请检查内核运行状态',
        ],
    proxy[r.proxy] ?? proxy.unknown,
    [
      '虚拟网卡',
      r.tun ? 'ok' : 'info',
      r.tun === null
        ? '无法读取 TUN 状态'
        : r.tun
          ? 'TUN 已开启'
          : 'TUN 未开启',
    ],
    Object.hasOwn(remote, r.remote)
      ? remote[r.remote]
      : ['代理线路', 'error', '无法识别线路检测结果'],
  ]
}

export default function NetworkDiagnostics({
  openTrace,
}: {
  openTrace: () => void
}) {
  const navigate = useNavigate()
  const { reviewReport, invitation, setInvitation } = useGuide()
  const [running, setRunning] = useState(false)
  const [result, setResult] = useState<Diagnosis | undefined>()
  const { verge } = useVerge()
  const [comparing, setComparing] = useState(false)
  const [comparison, setComparison] = useState<Comparison | string>()
  const comparisonRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (comparison) comparisonRef.current?.scrollIntoView({ block: 'center' })
  }, [comparison])
  const requestRef = useRef(0)
  const busyRef = useRef(false)
  useEffect(
    () => () => {
      requestRef.current += 1
    },
    [],
  )
  const offer = useEffectEvent(() => {
    if (!invitation) return
    setInvitation(null)
    if (busyRef.current) return
    const canCompare = ['delay', 'requests', 'timeout', 'refused'].includes(
      invitation,
    )
    const text = {
      slow: '这条线路最近几次探测延迟都偏高。可以去代理页手动选线。',
      unclassified:
        '好几个网站都没连上，我还没看出原因。你可以记下出错时间，咱们先看看网络和内核。',
      crash:
        '哎呀，代理内核刚刚意外退出了。你先看看它有没有重新启动，再翻翻退出前的几行日志吧。',
      route:
        '刚才有几次没连上，我也没找到 IPv4 路由。你先看看 Wi-Fi 或网线连好了没。',
      dns: '这条线路有好几个域名没查到地址。咱们可以测一下，看看是电脑这边查不到，还是走代理也不行。',
      certificate:
        '好几次都没能确认对方的身份。你可以先核对电脑时间，再请服务方看看证书。别把证书验证关掉哦。',
      authentication:
        '这条线路试了几次都没通过认证。你可以先看看订阅有没有到期，再核对一下节点的登录信息。',
      refused:
        '这条线路刚才有好几次连接被拒绝了。你可以先核对一下节点地址和目标端口。',
      timeout:
        '刚才连了好几个网站，都等到超时了。要不要测测其他节点，看是不是只有这条线路慢？',
      core: '我问了几次，内核都没回应。你可以先看看 Mihomo 还在不在运行。',
      delay:
        '这条线路已经连续三次没测通了。你先看看本地网络和代理端口，再试试其他节点吧。',
      requests:
        '刚才这一分钟里，有好几个网站没连上。咱们先查查网络和代理线路吧。',
    }[invitation]
    reviewReport({
      steps: [
        {
          id: 'report.invite',
          route: '/settings',
          target: 'report.run',
          action: null,
          portrait: 'A_2958',
          text,
        },
        {
          id: 'report.consent',
          route: '/settings',
          target: null,
          action: '请选择',
          portrait: 'B_2791',
          text: canCompare
            ? '想怎么查？「一键诊断」会通过本机代理访问 Cloudflare。也可以只测两轮同组节点的延迟，我会给你建议，不会替你切换。'
            : '要帮你跑一遍「一键诊断」吗？会用本机代理试着访问 Cloudflare，不会改你的设置。',
        },
      ],
      actions: [
        ...(canCompare ? [compareAction] : []),
        { label: '帮我检查一下', run: () => void run() },
        { label: '暂时不用啦', run: () => void dismissFault() },
      ],
    })
  })
  useEffect(() => {
    if (invitation) offer()
  }, [invitation])
  const issue = result === undefined ? null : priorityIssue(result)
  const report: Result[] =
    result === undefined
      ? []
      : result === null
        ? [['诊断中断', 'error', '未收到结果，请稍后重试']]
        : rows(result)
  const compareAction = { label: '测速并推荐', run: () => void compare() }
  async function compare() {
    if (busyRef.current) return
    const id = ++requestRef.current
    const valid = () => requestRef.current === id
    busyRef.current = true
    setComparing(true)
    setComparison(undefined)
    try {
      const url =
        verge?.default_latency_test?.trim() ||
        'http://cp.cloudflare.com/generate_204'
      const result = await compareNodes(
        url,
        verge?.default_latency_timeout || DEFAULT_DELAY_TIMEOUT,
        valid,
      )
      if (valid()) setComparison(result)
    } catch {
      if (valid()) setComparison('无法读取当前线路，请检查内核状态后重试。')
    } finally {
      if (valid()) {
        busyRef.current = false
        setComparing(false)
      }
    }
  }
  function show(data: Diagnosis) {
    const actions: Record<
      ReturnType<typeof suggestions>[number],
      ReviewAction
    > = {
      trace: { label: '打开路由追踪', run: openTrace },
      nodes: compareAction,
      connections: {
        label: '去连接页看看链路',
        run: () => void navigate('/connections'),
      },
      retry: { label: '重新诊断', run: () => void run() },
    }
    reviewReport({
      steps: explain(data),
      actions: [
        ...suggestions(data).map((key) => actions[key]),
        { label: '回到报告' },
      ],
    })
  }
  async function run() {
    if (busyRef.current) return
    busyRef.current = true
    const id = ++requestRef.current
    setComparison(undefined)
    setRunning(true)
    setResult(undefined)
    let data: Diagnosis
    try {
      data = await runNetworkDiagnosis()
    } catch {
      data = null
    }
    if (requestRef.current !== id) return
    busyRef.current = false
    setRunning(false)
    setResult(data)
    if (priorityIssue(data)) show(data)
  }
  return (
    <SettingList title="网络诊断">
      <Box component="li" sx={{ px: 2, pb: 1, listStyle: 'none' }}>
        <Stack spacing={1.25} aria-live="polite" aria-busy={running}>
          {issue && (
            <Typography
              component="div"
              variant="body2"
              sx={{ p: 1.25, bgcolor: 'action.hover', borderRadius: 2 }}
            >
              <strong>{issue.notice.title}</strong>
              <br />
              {issue.notice.action}
              <details>
                <summary style={{ cursor: 'pointer' }}>详细一点</summary>
                <div>{issue.notice.technical}</div>
                <div>{issue.notice.hint}</div>
              </details>
            </Typography>
          )}
          <Box
            sx={{
              display: 'grid',
              gridTemplateColumns: {
                xs: 'minmax(0, 1fr)',
                md: 'minmax(0, 1fr) minmax(240px, 38%)',
              },
              gap: { xs: 1.5, md: 3 },
              alignItems: 'center',
            }}
          >
            <Stack
              spacing={1.25}
              sx={{ minWidth: 0, overflowWrap: 'anywhere' }}
            >
              {running ? (
                <>
                  <Typography variant="body2" color="text.secondary">
                    正在检查网络、内核和代理线路…
                  </Typography>
                  <LinearProgress sx={{ borderRadius: 2 }} />
                </>
              ) : report.length ? (
                report.map(([name, status, detail], i) => {
                  const Icon = icons[status]
                  return (
                    <Stack
                      key={name}
                      data-guide={
                        'report.' +
                        (result === null ? 'interrupted' : fields[i])
                      }
                      direction="row"
                      spacing={1}
                      sx={{
                        scrollMarginBottom: '27vh',
                        alignItems: 'flex-start',
                      }}
                    >
                      <Icon
                        sx={{
                          fontSize: 18,
                          mt: '2px',
                          color:
                            status === 'ok'
                              ? 'success.main'
                              : status === 'error'
                                ? 'error.main'
                                : 'text.secondary',
                        }}
                      />
                      <Typography variant="body2" sx={{ flexShrink: 0 }}>
                        {name}
                      </Typography>
                      <Typography
                        variant="body2"
                        sx={{
                          flex: 1,
                          textAlign: 'right',
                          color:
                            status === 'error'
                              ? 'error.main'
                              : 'text.secondary',
                        }}
                      >
                        {detail}
                      </Typography>
                    </Stack>
                  )
                })
              ) : (
                <Typography variant="body2" color="text.secondary">
                  检查网络、DNS、内核和代理设置，并通过本机代理访问
                  Cloudflare。不会修改配置。
                </Typography>
              )}
            </Stack>
            <Stack
              spacing={1.25}
              sx={{
                borderLeft: { md: '1px solid' },
                borderLeftColor: { md: 'divider' },
                pl: { md: 3 },
              }}
            >
              <Button
                data-guide="report.run"
                variant="contained"
                disableElevation
                fullWidth
                disabled={running || comparing}
                onClick={run}
                startIcon={
                  report.length ? <ReplayRounded /> : <NetworkCheckRounded />
                }
              >
                {running ? '诊断中…' : report.length ? '重新诊断' : '一键诊断'}
              </Button>
              <Button
                variant="outlined"
                disabled={running || comparing}
                onClick={compareAction.run}
              >
                {comparing ? '正在对比两轮延迟…' : compareAction.label}
              </Button>
              <Typography variant="caption" color="text.secondary">
                测试默认线路和最多 5 个同组节点，不自动切换。
              </Typography>
              {result !== undefined && !comparing && (
                <Button
                  variant="outlined"
                  data-guide="report.explain"
                  fullWidth
                  onClick={() => show(result)}
                >
                  请莉莉子讲解
                </Button>
              )}
            </Stack>
          </Box>
          {comparing && <LinearProgress />}
          {comparison && (
            <Box
              ref={comparisonRef}
              sx={{ pb: import.meta.env.MODE === 'widget' ? 16 : 0 }}
            >
              {typeof comparison === 'string' ? (
                <Typography variant="body2">{comparison}</Typography>
              ) : (
                <Stack
                  spacing={1}
                  sx={{
                    p: 1.5,
                    bgcolor: 'action.hover',
                    borderRadius: 2,
                    overflowWrap: 'anywhere',
                  }}
                >
                  <Typography variant="body2">
                    <strong>
                      莉莉子的建议
                      {import.meta.env.MODE === 'widget' && '__demo' in window
                        ? '（模拟）'
                        : ''}
                    </strong>{' '}
                    · <bdi>{comparison.group}</bdi>
                  </Typography>
                  <Typography variant="body2">{comparison.summary}</Typography>
                  <Stack
                    direction="row"
                    spacing={1}
                    sx={{ color: 'text.secondary', fontSize: 12 }}
                  >
                    <Box sx={{ flex: 1 }}>节点</Box>
                    <Box sx={{ minWidth: 56, textAlign: 'right' }}>第一轮</Box>
                    <Box sx={{ minWidth: 56, textAlign: 'right' }}>第二轮</Box>
                  </Stack>
                  {comparison.rows.map(({ name, first, second }, i) => (
                    <Stack
                      key={name}
                      direction="row"
                      spacing={1}
                      sx={{
                        alignItems: 'baseline',
                        bgcolor:
                          name === comparison.recommended
                            ? 'action.selected'
                            : undefined,
                        borderRadius: 1,
                        py: 0.25,
                      }}
                    >
                      <Typography
                        variant="body2"
                        sx={{ flex: 1, minWidth: 0 }}
                        color={
                          name === comparison.recommended
                            ? 'success.main'
                            : 'text.primary'
                        }
                      >
                        {i === 0
                          ? '当前 · '
                          : name === comparison.recommended
                            ? '推荐 · '
                            : ''}
                        <bdi>{name}</bdi>
                      </Typography>
                      {Object.entries({ 第一轮: first, 第二轮: second }).map(
                        ([round, sample]) => (
                          <Typography
                            key={round}
                            title={round}
                            variant="caption"
                            sx={{
                              minWidth: 56,
                              textAlign: 'right',
                              fontVariantNumeric: 'tabular-nums',
                            }}
                            color={
                              typeof sample === 'number'
                                ? 'text.secondary'
                                : 'error.main'
                            }
                          >
                            {typeof sample === 'number'
                              ? sample + ' ms'
                              : sample}
                          </Typography>
                        ),
                      )}
                    </Stack>
                  ))}
                  <Button onClick={() => void navigate('/proxies')}>
                    去代理页查看节点
                  </Button>
                </Stack>
              )}
            </Box>
          )}
        </Stack>
      </Box>
    </SettingList>
  )
}

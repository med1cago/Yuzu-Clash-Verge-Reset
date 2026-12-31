import { CloseRounded, RouteRounded } from '@mui/icons-material'
import {
  Box,
  Button,
  Checkbox,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  IconButton,
  MenuItem,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from '@mui/material'
import { useEffect, useRef, useState } from 'react'

import { useGuide } from '@/components/guide/context'
import { useSystemState } from '@/hooks/use-system-state'
import { useVerge } from '@/hooks/use-verge'
import { useSystemData } from '@/providers/app-data-context'
import { listenTrace } from '@/services/bus/trace'
import {
  getTraceEndpoint,
  runTrace,
  cancelTrace,
  saveTrace,
} from '@/services/cmds'
import { mutate } from '@/services/mutate'
import { useQuery } from '@/services/query-client'

import { SettingItem } from './setting-comp'

const historyKey = 'verge-trace-targets'
const readHistory = (): string[] => {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(historyKey) ?? '[]')
    return Array.isArray(list)
      ? list.filter((s): s is string => typeof s === 'string').slice(0, 8)
      : []
  } catch {
    return []
  }
}
const hopPattern =
  /^\s*(\d+)\s+(\*|<?\s*\d+\s*(?:ms|毫秒))\s+(\*|<?\s*\d+\s*(?:ms|毫秒))\s+(\*|<?\s*\d+\s*(?:ms|毫秒))\s*(.*)$/i
const errors: Record<string, string> = {
  domestic:
    '当前仅支持中国大陆目标。此地址位于境外或无法确认地区，未发起追踪。',
  geo: '本地地区数据库不可用，无法确认目标位于中国大陆。',
  inactive: '请先使用东京 VPS 节点，或选择国内追踪。',
  profile: '本机尚未配置东京诊断服务，请检查本地节点和密钥文件。',
  ssh: '东京诊断连接失败，请检查 IPv6、Windows OpenSSH 和本机授权。',
  restricted: '东京诊断仅接受公网 IP 或完整域名。',
  remoteDns: '东京 VPS 无法解析目标，请检查域名或 IP 版本。',
  rate: '东京诊断服务正在使用中，请稍候再试（至少间隔 5 秒）。',
  remoteTimeout: '东京出口探测超过 75 秒，已保留收到的结果。',
  invalid: '请输入单个有效的 IP 地址或域名，不要包含协议、端口或路径。',
  system: '无法启动 Windows 追踪工具。',
  adapter: '无法确认独立的物理网卡出口，请检查网卡、默认网关和 IP 版本。',
  dns: '物理网卡的 DNS 不可直达或没有返回对应地址，请尝试直接输入 IP。',
  virtual: '目标是回环地址或疑似 Fake-IP，请输入真实的目标 IP 或域名。',
  remoteProbe: '东京出口探测工具运行失败。',
  probe: '物理网卡探测失败，请检查 Windows PowerShell 和 ICMP 可用性。',
  failed: '追踪失败，请检查目标和 IP 版本，或查看原始输出。',
  busy: '上一次追踪还在结束，请稍后重试。',
  cancel: '已停止',
}
function color(value: string) {
  if (value === '*') return 'text.secondary'
  const n = Number(value.replace(/\D/g, ''))
  return n < 80 ? 'success.main' : n < 180 ? 'warning.main' : 'error.main'
}
type Job = { id: number; started: boolean; stopped: boolean }
function stop(job: Job | null) {
  if (!job) return
  job.stopped = true
  if (job.started)
    void mutate(() => cancelTrace(job.id), {
      id: 'cancel-trace',
    }).catch(() => {})
}
const sampleTrace = [
  '追踪已完成 docs.example [192.0.2.30]',
  '1  1 ms  1 ms  2 ms  192.0.2.1',
  '2  *  *  *',
  '3  18 ms  19 ms  18 ms  192.0.2.30',
]

export default function TraceSettings({
  open,
  setOpen,
}: {
  open: boolean
  setOpen: (open: boolean) => void
}) {
  const { line } = useGuide()
  const practice = line.startsWith('trace.') && line !== 'trace.open'
  const { data, error } = useQuery({
    queryKey: ['getTraceEndpoint'],
    queryFn: getTraceEndpoint,
    enabled: !line,
    refetchInterval: 4000,
    refetchOnWindowFocus: true,
    retry: false,
  })
  const endpoint = line || error ? '' : data
  return (
    <>
      <SettingItem
        guideTarget="diagnostic.open"
        label="路由追踪（Tracert）"
        secondary={
          endpoint === undefined
            ? '正在检查当前节点…'
            : endpoint
              ? undefined
              : '仅支持中国大陆目标'
        }
        onClick={() => setOpen(true)}
      />

      {(open || practice) && (
        <TraceDialog
          key={line || endpoint || 'domestic'}
          practice={practice ? line : ''}
          endpoint={endpoint}
          close={() => setOpen(false)}
        />
      )}
    </>
  )
}
function TraceDialog({
  practice,
  close,
  endpoint,
}: {
  close: () => void
  practice: string
  endpoint?: string
}) {
  const { sysproxy } = useSystemData()
  const { verge } = useVerge()
  const { runningMode } = useSystemState()
  const result = practice && !['trace.mode', 'trace.start'].includes(practice)
  const [target, setTarget] = useState(practice ? 'docs.example' : '')
  const [hops, setHops] = useState('30')
  const [localTimeout, setLocalTimeout] = useState('2000')
  const [fullTimeout, setFullTimeout] = useState('400')
  const [mode, setMode] = useState('physical')
  const physical = mode === 'physical'
  const full = mode === 'full'
  const timeoutMs = full ? fullTimeout : localTimeout
  const setTimeoutMs = full ? setFullTimeout : setLocalTimeout
  const [family, setFamily] = useState(0)
  const [resolve, setResolve] = useState(false)
  const [history, setHistory] = useState<string[]>(() =>
    practice ? [] : readHistory(),
  )
  const [lines, setLines] = useState<string[]>(result ? sampleTrace : [])
  const [traceError, setTraceError] = useState('')
  const [raw, setRaw] = useState(
    practice === 'trace.share' || practice === 'trace.close',
  )
  const [status, setStatus] = useState(
    result ? '练习完成 · 已到达目标' : '等待追踪',
  )
  const [busy, setBusy] = useState(false)
  const [feedback, setFeedback] = useState('')
  const activeRef = useRef<Job | null>(null)
  const outputRef = useRef<HTMLDivElement>(null)
  const rows = lines
    .map((l) => hopPattern.exec(l))
    .filter((m): m is RegExpExecArray => !!m)
  const split = lines.findIndex((line) => line.startsWith('第二段 ·'))
  const remote = split < 0 ? [] : lines.slice(split + 1)
  const nodeIp = lines[0]?.match(/东京 VPS \[([\d.]+)\]/)?.[1] ?? endpoint
  const replied = lines.includes('已到达目标')
  const sshReply = remote.some((line) => line.startsWith('Tokyo DNS / IP:'))
  const remoteDone = remote.some(
    (line) => line.endsWith('ms reached') || line === 'Hop limit exhausted',
  )
  const localFailed = lines.includes('第一段探测失败')
  const sshWarning = [
    'rate',
    'remoteDns',
    'restricted',
    'remoteProbe',
  ].includes(traceError)
  const pingStatus = replied
    ? '已回应'
    : lines.includes('已达到最大跳数，未确认到达目标')
      ? '未收到回应'
      : localFailed
        ? '探测失败'
        : busy
          ? '探测中'
          : traceError === 'cancel'
            ? '已停止'
            : '未检测'
  const sshStatus = sshWarning
    ? '已连接，任务失败'
    : traceError === 'ssh'
      ? '连接失败'
      : traceError === 'remoteTimeout'
        ? '已超时'
        : remoteDone
          ? '已回传'
          : traceError === 'cancel'
            ? '已停止'
            : sshReply
              ? busy
                ? '已连接'
                : '已回传'
              : busy
                ? '连接中'
                : '未检测'
  const remoteRows = remote.flatMap((line, i) => {
    const hop = /^\s*(\d+):\s+(\S+)\s+(?:(\d+(?:\.\d+)?)ms|reply)/.exec(line)
    if (!hop) return []
    return [
      {
        key: i,
        ttl: hop[1],
        address: hop[2],
        ms: hop[3],
        estimated: line.endsWith('estimated'),
      },
    ]
  })
  const report = lines.join('\r\n')
  const fake = /(?:^|[^\d.])198\.(?:18|19)\.\d+\.\d+\b/.test(report)
  const validHops = /^\d+$/.test(hops) && +hops >= 1 && +hops <= 64
  const validTime =
    /^\d+$/.test(timeoutMs) && +timeoutMs >= 100 && +timeoutMs <= 5000
  useEffect(
    () => () => {
      stop(activeRef.current)
      activeRef.current = null
    },
    [],
  )
  useEffect(() => {
    const el = outputRef.current
    if (el) el.scrollTop = raw || lines.length ? el.scrollHeight : 0
  }, [lines, raw])
  function remember(list: string[]) {
    setHistory(list)
    try {
      localStorage.setItem(historyKey, JSON.stringify(list))
    } catch {
      setFeedback('无法保存本地历史')
    }
  }
  async function start() {
    if (practice) return
    const host = target.trim()
    if (!host || !validHops || !validTime || activeRef.current) return
    const job: Job = {
      id: crypto.getRandomValues(new Uint32Array(1))[0],
      started: false,
      stopped: false,
    }
    activeRef.current = job
    setBusy(true)
    setFeedback('')
    setLines([])
    setTraceError('')
    setStatus(`正在追踪 ${host}`)
    let off: (() => void) | undefined
    try {
      const localLines: string[] = []
      const tokyoLines: string[] = []
      off = await listenTrace(([id, line, second, error]) => {
        if (activeRef.current !== job || job.id !== id || job.stopped) return
        if (error) {
          setTraceError(error)
          setStatus(errors[error] ?? '东京出口追踪中断')
          return
        }
        if (second) tokyoLines.push(line)
        else localLines.push(line)
        setLines([...localLines, ...tokyoLines])
      })
      if (activeRef.current !== job || job.stopped) {
        if (activeRef.current === job) setStatus('已停止')
        return
      }
      job.started = true
      const result = await mutate(
        () =>
          runTrace(
            job.id,
            host,
            +hops,
            +timeoutMs,
            family,
            resolve,
            full ? 2 : physical ? 0 : 1,
          ),
        { id: 'run-trace', errorNotice: false },
      )
      if (activeRef.current !== job) return
      setLines(result.value)
      setStatus(
        job.stopped
          ? '已停止'
          : full
            ? result.value.some((line) => line.endsWith('ms reached'))
              ? '东京出口已到达目标'
              : '东京出口未确认到达目标'
            : physical
              ? (result.value.at(-1) ?? '追踪结束')
              : `追踪结束 · ${host}`,
      )
      if (!job.stopped)
        remember([host, ...history.filter((h) => h !== host)].slice(0, 8))
    } catch (e) {
      if (activeRef.current === job) {
        setTraceError(String(e))
        setStatus(errors[String(e)] ?? '追踪中断，请重试。')
        if (String(e) === 'failed') setRaw(true)
      }
    } finally {
      off?.()
      if (activeRef.current === job) {
        activeRef.current = null
        setBusy(false)
      }
    }
  }
  async function share(save: boolean) {
    if (practice) return
    try {
      if (save) {
        const result = await mutate(() => saveTrace(report), {
          id: 'save-trace',
          errorNotice: false,
        })
        setFeedback(result.value ? '已导出 TXT' : '')
      } else {
        await navigator.clipboard.writeText(report)
        setFeedback('已复制')
      }
    } catch {
      setFeedback(save ? '导出失败，请选择可写的 .txt 文件。' : '复制失败')
    }
  }
  const content = (
    <>
      <DialogTitle
        id="trace-title"
        sx={{ display: 'flex', alignItems: 'center', gap: 1 }}
      >
        <RouteRounded color="primary" />
        路由追踪 {practice ? '· 练习' : ''}
        <Typography color="text.secondary">Tracert</Typography>
        <IconButton
          aria-label="关闭路由追踪"
          onClick={close}
          sx={{ ml: 'auto' }}
        >
          <CloseRounded />
        </IconButton>
      </DialogTitle>
      {full && (
        <Stack
          direction="row"
          aria-label="东京 VPS 诊断状态"
          aria-live="polite"
          sx={{
            mx: 3,
            mb: 1.5,
            p: 1.5,
            gap: 1,
            flexWrap: 'wrap',
            alignItems: 'center',
            bgcolor: 'action.hover',
            borderRadius: 1,
          }}
        >
          <Typography
            variant="subtitle2"
            sx={{ mr: 'auto', fontVariantNumeric: 'tabular-nums' }}
          >
            东京 VPS · IPv4 {nodeIp ?? '读取中…'}
          </Typography>
          <Chip
            size="small"
            variant="outlined"
            label={`ICMP · ${pingStatus}`}
            color={
              replied
                ? 'success'
                : localFailed || pingStatus === '未收到回应'
                  ? 'warning'
                  : 'default'
            }
          />
          <Chip
            size="small"
            variant="outlined"
            label={`诊断服务 · ${sshStatus}`}
            color={
              traceError === 'ssh' || traceError === 'remoteTimeout'
                ? 'error'
                : sshWarning
                  ? 'warning'
                  : sshReply && !traceError
                    ? 'success'
                    : 'default'
            }
          />
        </Stack>
      )}
      <DialogContent dividers>
        <Stack spacing={1.6}>
          <Typography variant="body2">
            系统代理 {practice || sysproxy?.enable ? '已开启' : '已关闭'} · TUN{' '}
            {!practice && verge?.enable_tun_mode ? '已开启' : '已关闭'} · 内核{' '}
            {practice || runningMode === 'Service'
              ? '服务模式'
              : runningMode === 'Sidecar'
                ? '用户模式'
                : '未运行'}
          </Typography>
          <ToggleButtonGroup
            size="small"
            exclusive
            fullWidth
            data-guide="diagnostic.mode"
            aria-label="追踪模式"
            value={mode}
            disabled={busy}
            onChange={(_, value) => {
              if (!value || busy || (!endpoint && value !== 'physical')) return
              setMode(value)
              setLines([])
              setTraceError('')
              setStatus('等待追踪')
              setFeedback('')
            }}
          >
            <ToggleButton value="physical">
              {endpoint ? '真实网络追踪' : '国内追踪'}
            </ToggleButton>
            <ToggleButton disabled={!endpoint || busy} value="system">
              系统追踪
            </ToggleButton>
            <ToggleButton disabled={!endpoint || busy} value="full">
              完整链路追踪
            </ToggleButton>
          </ToggleButtonGroup>
          <Stack direction="row" spacing={1}>
            <TextField
              autoFocus={!practice}
              fullWidth
              size="small"
              label="目标地址"
              placeholder="域名或 IP 地址"
              value={target}
              disabled={busy}
              slotProps={{
                htmlInput: {
                  maxLength: 254,
                  autoComplete: 'off',
                  spellCheck: false,
                },
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing)
                  void start()
              }}
              onChange={(e) => setTarget(e.target.value)}
            />
            <Button
              variant="contained"
              color={busy ? 'error' : 'primary'}
              sx={{ minWidth: 108 }}
              data-guide="diagnostic.start"
              disabled={!busy && (!target.trim() || !validHops || !validTime)}
              onClick={() => (busy ? stop(activeRef.current) : void start())}
            >
              {busy ? '停止追踪' : '开始追踪'}
            </Button>
          </Stack>
          {history.length > 0 && (
            <Stack direction="row" sx={{ alignItems: 'center', gap: 1 }}>
              <TextField
                select
                label="最近目标"
                size="small"
                value=""
                disabled={busy}
                sx={{ minWidth: 150 }}
                onChange={(e) => setTarget(e.target.value)}
              >
                {history.map((h) => (
                  <MenuItem key={h} value={h}>
                    {h}
                  </MenuItem>
                ))}
              </TextField>
              <Button size="small" disabled={busy} onClick={() => remember([])}>
                清除历史
              </Button>
            </Stack>
          )}
          <Stack direction="row" sx={{ gap: 1.5, flexWrap: 'wrap' }}>
            <TextField
              select
              label={full ? '出口 IP 版本' : 'IP 版本'}
              size="small"
              value={family}
              disabled={busy}
              sx={{ width: 110 }}
              onChange={(e) => setFamily(+e.target.value)}
            >
              {[0, 4, 6].map((n) => (
                <MenuItem key={n} value={n}>
                  {n ? `IPv${n}` : '自动'}
                </MenuItem>
              ))}
            </TextField>
            <TextField
              label="最大跳数"
              size="small"
              sx={{ width: 112 }}
              value={hops}
              disabled={busy}
              onChange={(e) => setHops(e.target.value)}
              error={!validHops}
              helperText={!validHops ? '1–64' : null}
            />
            <TextField
              label={full ? '本地超时（ms）' : '超时（ms）'}
              size="small"
              sx={{ width: 140 }}
              value={timeoutMs}
              disabled={busy}
              onChange={(e) => setTimeoutMs(e.target.value)}
              error={!validTime}
              helperText={!validTime ? '100–5000' : null}
            />
            <FormControlLabel
              label={full ? '本地解析主机名' : '解析主机名'}
              disabled={busy}
              control={
                <Checkbox
                  checked={resolve}
                  onChange={(e) => setResolve(e.target.checked)}
                />
              }
            />
          </Stack>
          <Typography
            variant="body2"
            color={
              mode === 'system' && (fake || verge?.enable_tun_mode)
                ? 'warning.main'
                : 'text.secondary'
            }
          >
            {practice
              ? '这是示例记录。实际使用国内追踪时，仅支持中国大陆目标。'
              : !endpoint
                ? '当前未使用东京 VPS，仅通过物理网卡追踪中国大陆目标。域名按实际解析的 IP 判断，地区未知时不发起探测。'
                : full
                  ? '两段并行追踪。本机通过 IPv4 探测东京节点，同时通过 SSH 请求东京出口探测目标（最多 75 秒）。两段延迟不可相加，≈ 含探测进程启动耗时。'
                  : physical
                    ? '仅本次探测使用物理网卡，域名会交给该网卡的 DNS 解析。TUN 和系统代理保持原样。'
                    : fake
                      ? '检测到可能的 Fake-IP，结果可能只反映虚拟路由。'
                      : verge?.enable_tun_mode
                        ? '跟随 Windows 路由，TUN 可能使结果只有 1 跳。'
                        : '使用系统 ICMP 路由，通常不经过 HTTP 代理。'}{' '}
            星号表示该次探测未收到响应。
          </Typography>
          <Stack
            direction="row"
            sx={{
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 1,
              flexWrap: 'wrap',
            }}
          >
            <Typography
              role="status"
              variant="body2"
              sx={{ overflowWrap: 'anywhere' }}
            >
              {status}
              {full
                ? ` · 本地 ${rows.length} 跳 · 东京 ${remoteRows.at(-1)?.ttl ?? 0} 跳`
                : rows.length
                  ? ` · ${rows.length} 跳`
                  : ''}
            </Typography>
            <ToggleButtonGroup
              size="small"
              exclusive
              value={raw ? 'raw' : 'table'}
              onChange={(_, v) => {
                if (v) setRaw(v === 'raw')
              }}
            >
              <ToggleButton value="table">逐跳结果</ToggleButton>
              <ToggleButton data-guide="diagnostic.raw" value="raw">
                原始输出
              </ToggleButton>
            </ToggleButtonGroup>
          </Stack>
          {physical && !raw && lines[0] && (
            <Typography variant="caption" sx={{ overflowWrap: 'anywhere' }}>
              {lines[0]}
            </Typography>
          )}
          <Box
            ref={outputRef}
            sx={{
              height: 'clamp(155px,30vh,340px)',
              overflow: 'auto',
              border: '1px solid',
              borderColor: 'divider',
              borderRadius: 1,
            }}
          >
            {raw ? (
              <Box
                component="pre"
                sx={{
                  px: 2,
                  fontSize: 13,
                  whiteSpace: 'pre-wrap',
                  overflowWrap: 'anywhere',
                }}
              >
                {report || '暂无输出'}
              </Box>
            ) : (
              <Table
                stickyHeader
                size="small"
                sx={{ fontVariantNumeric: 'tabular-nums' }}
              >
                <TableHead>
                  <TableRow>
                    {[
                      '跳数',
                      '地址 / 主机名',
                      '延迟 1',
                      '延迟 2',
                      '延迟 3',
                    ].map((h) => (
                      <TableCell key={h} sx={{ whiteSpace: 'nowrap' }}>
                        {h}
                      </TableCell>
                    ))}
                  </TableRow>
                </TableHead>
                <TableBody>
                  {full && lines.length > 0 && (
                    <TableRow>
                      <TableCell colSpan={5} sx={{ bgcolor: 'action.hover' }}>
                        <strong>{lines[0]}</strong> ·{' '}
                        {split === 1
                          ? busy
                            ? '探测中…'
                            : '未收到本地信息'
                          : lines[1]}
                        {lines
                          .slice(2, split < 0 ? undefined : split)
                          .filter((l) => !hopPattern.test(l))
                          .map((l) => (
                            <div key={l}>{l}</div>
                          ))}
                      </TableCell>
                    </TableRow>
                  )}
                  {rows.map((m) => (
                    <TableRow
                      key={m[1]}
                      data-guide={
                        practice
                          ? 'diagnostic.' +
                            ['hop', 'star', 'end'][Number(m[1]) - 1]
                          : undefined
                      }
                    >
                      <TableCell>{m[1]}</TableCell>
                      <TableCell sx={{ overflowWrap: 'anywhere' }}>
                        {m.slice(2, 5).every((x) => x === '*')
                          ? '请求超时'
                          : m[5] || '—'}
                      </TableCell>
                      {[2, 3, 4].map((i) => (
                        <TableCell
                          key={i}
                          sx={{ color: color(m[i]), whiteSpace: 'nowrap' }}
                        >
                          {m[i]}
                        </TableCell>
                      ))}
                    </TableRow>
                  ))}
                  {full && split >= 0 && (
                    <TableRow>
                      <TableCell
                        colSpan={5}
                        sx={{
                          bgcolor: 'action.hover',
                          overflowWrap: 'anywhere',
                        }}
                      >
                        <strong>{lines[split]}</strong> ·{' '}
                        {remote[0]?.startsWith('Tokyo DNS')
                          ? remote[0]
                          : busy && !traceError
                            ? '连接中…'
                            : '未收到出口信息'}
                      </TableCell>
                    </TableRow>
                  )}
                  {full &&
                    remoteRows.map((hop) => (
                      <TableRow key={`remote-${hop.key}`}>
                        <TableCell>{hop.ttl}</TableCell>
                        <TableCell sx={{ overflowWrap: 'anywhere' }}>
                          {hop.ms ? hop.address : '未收到回应'}
                        </TableCell>
                        <TableCell colSpan={3}>
                          {hop.ms
                            ? `${hop.estimated ? '≈ ' : ''}${hop.ms} ms`
                            : '*'}
                        </TableCell>
                      </TableRow>
                    ))}
                </TableBody>
              </Table>
            )}
          </Box>
        </Stack>
      </DialogContent>
      <DialogActions>
        <Typography variant="body2" sx={{ mr: 'auto', ml: 1 }}>
          {feedback}
        </Typography>
        <Button
          data-guide="diagnostic.share"
          disabled={!report}
          onClick={() => void share(false)}
        >
          复制结果
        </Button>
        <Button disabled={!report} onClick={() => void share(true)}>
          导出 TXT
        </Button>
        <Button
          disabled={busy}
          onClick={() => {
            setLines([])
            setTraceError('')
            setStatus('等待追踪')
            setFeedback('')
          }}
        >
          清空
        </Button>
        <Button data-guide="diagnostic.close" onClick={close}>
          关闭
        </Button>
      </DialogActions>
    </>
  )
  if (practice)
    return (
      <Box
        sx={{
          position: 'fixed',
          inset: '8% 6% 10%',
          mx: 'auto',
          maxWidth: 900,
          display: 'flex',
          flexDirection: 'column',
          bgcolor: 'background.paper',
          borderRadius: 2,
          zIndex: 1200,
          boxShadow: '0 0 0 100vmax #13294b66 !important',
        }}
      >
        {content}
      </Box>
    )
  return (
    <Dialog
      open
      fullWidth
      maxWidth="md"
      onClose={close}
      aria-labelledby="trace-title"
    >
      {content}
    </Dialog>
  )
}

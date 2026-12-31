import {
  CloudOutlined,
  DownloadRounded,
  ShowChartRounded,
  StopRounded,
} from '@mui/icons-material'
import {
  Box,
  Button,
  Chip,
  Divider,
  LinearProgress,
  MenuItem,
  TextField,
  Stack,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
  useTheme,
} from '@mui/material'
import { useEffect, useRef, useState } from 'react'

import { BasePage } from '@/components/base'
import { useGuide } from '@/components/guide/context'
import { EnhancedCard } from '@/components/home/enhanced-card'
import { listenSpeed } from '@/services/bus/speed'
import {
  cancelSpeedTest,
  runSpeedTest,
  type SpeedReading as Reading,
} from '@/services/cmds'

const messages: Record<string, string> = {
  budget: '下载限额须为 1～1000 MB 的整数。',
  empty: '重制版还没有可用节点，请先导入订阅并选择代理。',
  core: '无法连接重制版内核，请检查内核运行状态。',
  direct:
    '测速请求未经过代理节点，请检查 GLOBAL 是否选中了 DIRECT，或检查分流规则。',
  route: '无法确认代理路径，本次测速已停止。',
  changed: '测速期间代理节点发生变化，请重试。',
  adapter: '未找到可用的物理网卡或无法解析测速地址。',
  fake_dns: '物理网卡的 DNS 未返回可用的真实地址，已停止直连测速。',
  response: '测速源返回的数据不符合预期，请稍后重试。',
  range: '无法校验下载区间或直连网卡，请稍后重试。',
  limited: '测速源限流（HTTP 429），请稍后重试或换源。',
  forbidden: '测速源拒绝了本次请求（HTTP 403）。',
  connect: '所有可用连接均失败，请检查当前网络或切换节点后重试。',
  read: '下载中断，本次结果无效。',
  incomplete: '本轮下载中断或未收到数据，未计算中位数。',
  timeout: '等待测速数据超时，请检查网络后重试。',
  busy: '已有测速任务正在运行。',
}
function Chart({ points, limit }: { points: Reading[]; limit?: number }) {
  const color = useTheme().palette.primary.main
  const max = Math.max(1, ...points.map((p) => p.speed ?? 0))
  const ceiling =
    Math.ceil(max / 10 ** Math.floor(Math.log10(max))) *
    10 ** Math.floor(Math.log10(max))
  const coords = points.map((p) => [
    limit ? (p.bytes ?? 0) / (limit * 1000) : p.ms / 10,
    120 - ((p.speed ?? 0) / ceiling) * 115,
  ])
  const path = coords
    .map(([x, y], i) => (i ? 'L' : 'M') + x + ' ' + y)
    .join(' ')
  return (
    <Box sx={{ position: 'relative', mt: 2, pl: 5, pr: 1 }}>
      <Box sx={{ height: 120, position: 'relative' }}>
        {[0, 0.5, 1].map((f) => (
          <Box
            key={f}
            sx={{
              position: 'absolute',
              left: 0,
              right: 0,
              top: f * 100 + '%',
              borderTop: '1px dashed',
              borderColor: 'divider',
            }}
          >
            <Typography
              variant="caption"
              color="text.secondary"
              sx={{ position: 'absolute', right: '101%', top: -11 }}
            >
              {points.length ? ceiling * (1 - f) : '—'}
            </Typography>
          </Box>
        ))}
        <svg
          width="100%"
          height="120"
          viewBox="0 0 1000 120"
          preserveAspectRatio="none"
          role="img"
          aria-label="实时下载速度（近 1 秒）曲线"
          style={{ position: 'relative' }}
        >
          <defs>
            <linearGradient id="download-fill" x1="0" y1="0" x2="0" y2="1">
              <stop stopColor={color} stopOpacity=".28" />
              <stop offset="1" stopColor={color} stopOpacity=".02" />
            </linearGradient>
          </defs>
          {coords.length > 0 && (
            <>
              <path
                d={
                  path +
                  ' L' +
                  coords[coords.length - 1][0] +
                  ' 120 L' +
                  coords[0][0] +
                  ' 120 Z'
                }
                fill="url(#download-fill)"
              />
              <path
                d={path}
                stroke={color}
                strokeWidth="2.5"
                strokeLinejoin="round"
                vectorEffect="non-scaling-stroke"
                fill="none"
              />
            </>
          )}
        </svg>
        {!points.length && (
          <Typography
            variant="body2"
            color="text.secondary"
            sx={{
              position: 'absolute',
              inset: 0,
              display: 'grid',
              placeItems: 'center',
            }}
          >
            <Box
              component="span"
              sx={{
                bgcolor: (t) =>
                  t.palette.mode === 'dark' ? '#282a36' : '#fff',
                px: 1,
              }}
            >
              测速时显示实时曲线
            </Box>
          </Typography>
        )}
      </Box>
      <Stack direction="row" sx={{ justifyContent: 'space-between', mt: 0.75 }}>
        {[0, 2, 4, 6, 8, 10].map((s) => (
          <Typography key={s} variant="caption" color="text.secondary">
            {limit ? Number(((s * limit) / 10).toFixed(1)) + ' MB' : s + ' s'}
          </Typography>
        ))}
      </Stack>
    </Box>
  )
}
function validAmount(text: string) {
  return /^[1-9]\d{0,3}$/.test(text) && Number(text) <= 1000
}
function readSetting(key: string) {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}
export default function SpeedPage() {
  const { line } = useGuide()
  return <SpeedPanel key={line} line={line} />
}

function SpeedPanel({ line }: { line: string }) {
  const practiceSaver = [
    'speed.budget',
    'speed.start',
    'speed.stop',
    'speed.joke',
    'settings.open',
  ].includes(line)
  const [mode, setMode] = useState(
    line && line !== 'speed.choice' ? 'cf' : 'cn',
  )
  const intl = mode === 'cf'
  const [saver, setSaver] = useState(() =>
    line ? practiceSaver : readSetting('speed.saver') === 'true',
  )
  const [amount, setAmount] = useState(() => {
    if (line) return practiceSaver && line !== 'speed.budget' ? '20' : '100'
    const saved = readSetting('speed.mb')
    return saved && validAmount(saved) ? saved : '100'
  })
  const invalid = saver && !validAmount(amount)
  const limit = saver && !invalid ? Number(amount) : undefined
  useEffect(() => {
    if (line) return
    try {
      localStorage.setItem('speed.saver', String(saver))
      if (validAmount(amount)) localStorage.setItem('speed.mb', amount)
    } catch {
      // Storage may be disabled. Keep the selection for this session.
    }
  }, [saver, amount, line])
  const warmupSeconds = intl ? 10 : 1
  const [source, setSource] = useState(practiceSaver ? 1 : 0)
  const choices = intl
    ? ['自动（优先东京）', 'Vultr 东京', 'Vultr 新加坡']
    : ['双源并发', '腾讯云', '华为云']
  const [current, setCurrent] = useState<Reading>()
  const [samples, setSamples] = useState<Reading[]>([])
  const [status, setStatus] = useState(
    line === 'speed.stop'
      ? '演练中 · 未下载'
      : line === 'speed.joke' || line === 'settings.open'
        ? '已停止演练'
        : '待测速',
  )
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(line === 'speed.stop')
  const activeRef = useRef<{ id: number; started: boolean } | null>(null)
  const reset = () => {
    setSamples([])
    setCurrent(undefined)
    setError('')
    setStatus('待测速')
  }
  const stop = () => {
    const job = activeRef.current
    if (!job) return
    if (job.started) {
      void cancelSpeedTest(job.id).catch(() => {})
      return
    }
    activeRef.current = null
    setBusy(false)
    setStatus('已停止')
  }
  useEffect(
    () => () => {
      const job = activeRef.current
      activeRef.current = null
      if (job?.started) void cancelSpeedTest(job.id).catch(() => {})
    },
    [],
  )
  async function start() {
    if (activeRef.current !== null || invalid) return
    reset()
    const id = crypto.getRandomValues(new Uint32Array(1))[0]
    const job = { id, started: false }
    activeRef.current = job
    setBusy(true)
    setStatus(intl ? '正在检查代理' : '正在检查网卡')
    let off: (() => void) | undefined
    try {
      off = await listenSpeed((p) => {
        if (p.id !== id || activeRef.current !== job) return
        setCurrent(p)
        setStatus(
          p.phase === 'connecting'
            ? '正在连接'
            : p.phase === 'warmup'
              ? '预热中'
              : '正在测速',
        )
        if (p.phase === 'measure' && (saver || p.ms >= 250))
          setSamples((prev) => [...prev, p])
      })
      if (activeRef.current !== job) return
      job.started = true
      const result = await runSpeedTest(id, intl, source, limit ?? null)
      if (activeRef.current !== job) return
      setCurrent(result)
      setSamples((prev) => [...prev, result])
      setStatus('测速完成')
    } catch (e) {
      if (activeRef.current !== job) return
      if (String(e) === 'cancel') {
        setStatus('已停止')
      } else {
        setError(
          saver && String(e) === 'incomplete'
            ? '下载未完成，请检查网络或更换测速源。'
            : (messages[String(e)] ?? '测速未完成，请稍后重试。'),
        )
        setStatus('测速失败')
      }
    } finally {
      off?.()
      if (activeRef.current === job) {
        activeRef.current = null
        setBusy(false)
      }
    }
  }
  const volume = current?.phase === 'volume'
  const complete = current?.phase === 'time' || volume
  const points = samples.filter((p) => p.round === current?.round)
  const value = complete
    ? current.average
    : busy && current?.phase === 'measure' && (saver || current.ms >= 250)
      ? current.speed
      : undefined
  const transferred = (current?.bytes ?? 0) / 1048576
  const used = (current?.bytes ?? 0) / 1_000_000
  const summary = saver
    ? [
        ['后半段均速', current?.second_half, 'Mbps'],
        ['测速用时', current?.ms ? current.ms / 1000 : undefined, '秒'],
        ['实际下载', used, 'MB'],
      ]
    : [
        [complete ? '中位轮平均' : '本轮平均', current?.average, 'Mbps'],
        [
          '1 秒峰值',
          points.some((p) => p.ms >= 1000)
            ? Math.max(
                ...points.filter((p) => p.ms >= 1000).map((p) => p.speed ?? 0),
              )
            : undefined,
          'Mbps',
        ],
        ['本轮计入', transferred, 'MiB'],
      ]
  return (
    <BasePage
      title="网络测速"
      header={
        <Button
          variant="contained"
          color={busy ? 'error' : 'primary'}
          startIcon={busy ? <StopRounded /> : <DownloadRounded />}
          disabled={invalid && !busy}
          data-guide={busy ? 'speed.stop' : 'speed.start'}
          onClick={line ? undefined : busy ? stop : start}
        >
          {busy ? '停止测速' : '开始测速'}
        </Button>
      }
    >
      <Stack spacing={1.5} sx={{ fontVariantNumeric: 'tabular-nums' }}>
        <Box
          sx={{
            p: 1.5,
            borderRadius: 2,
            bgcolor: (t) => (t.palette.mode === 'dark' ? '#282a36' : '#fff'),
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 1,
          }}
        >
          <ToggleButtonGroup
            exclusive
            size="small"
            value={mode}
            color="primary"
            disabled={busy}
            onChange={(_, m) => {
              if (m && m !== mode) {
                reset()
                setSource(m === 'cf' && saver ? 1 : 0)
                setMode(m)
              }
            }}
          >
            <ToggleButton value="cn" sx={{ px: 2 }}>
              国内直连
            </ToggleButton>
            <ToggleButton data-guide="speed.route" value="cf" sx={{ px: 2 }}>
              国际代理
            </ToggleButton>
          </ToggleButtonGroup>
          <TextField
            select
            label="测速源"
            size="small"
            value={source}
            disabled={busy}
            sx={{ minWidth: 180 }}
            onChange={(e) => {
              reset()
              setSource(Number(e.target.value))
            }}
          >
            {choices.map((name, index) =>
              intl && saver && index === 0 ? null : (
                <MenuItem key={name} value={index}>
                  {name}
                </MenuItem>
              ),
            )}
          </TextField>
          <ToggleButtonGroup
            exclusive
            size="small"
            color="primary"
            value={saver ? 'saver' : 'standard'}
            disabled={busy}
            aria-label="测速方式"
            onChange={(_, v) => {
              if (!v || (v === 'saver') === saver) return
              reset()
              if (intl && source === 0) setSource(1)
              setSaver(v === 'saver')
            }}
          >
            <ToggleButton data-guide="speed.standard" value="standard">
              标准测速
            </ToggleButton>
            <ToggleButton data-guide="speed.saver" value="saver">
              省流测速
            </ToggleButton>
          </ToggleButtonGroup>
          <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
            <Typography
              variant="body2"
              sx={{ fontVariantNumeric: 'tabular-nums' }}
            >
              {saver ? (
                '单轮测速 · 不预热'
              ) : busy && current ? (
                <>
                  第 {current.round} / 3 轮 ·{' '}
                  {current.phase === 'warmup'
                    ? `预热 ${warmupSeconds} 秒`
                    : current.phase === 'connecting'
                      ? '连接中'
                      : (current.ms / 1000).toFixed(1) + ' / 10 秒'}
                </>
              ) : (
                `3 轮 · 每轮预热 ${warmupSeconds} 秒，测速 10 秒`
              )}
            </Typography>
          </Stack>
          {saver && (
            <Stack
              direction="row"
              useFlexGap
              spacing={1}
              sx={{
                width: '100%',
                alignItems: 'center',
                flexWrap: 'wrap',
                mt: 1,
              }}
            >
              <TextField
                data-guide="speed.budget"
                label="下载限额 (MB)"
                size="small"
                value={amount}
                disabled={busy}
                error={invalid}
                helperText={invalid ? messages.budget : undefined}
                slotProps={{ htmlInput: { inputMode: 'numeric' } }}
                sx={{ minWidth: 145, maxWidth: 210 }}
                onChange={(e) => {
                  reset()
                  setAmount(e.target.value)
                }}
              />
              {!line &&
                [20, 50, 100, 200, 500].map((n) => (
                  <Chip
                    key={n}
                    label={n + ' MB'}
                    color={limit === n ? 'primary' : 'default'}
                    variant={limit === n ? 'filled' : 'outlined'}
                    disabled={busy}
                    onClick={() => {
                      reset()
                      setAmount(String(n))
                    }}
                  />
                ))}
            </Stack>
          )}
        </Box>
        <EnhancedCard
          icon={<ShowChartRounded />}
          title="下载测速"
          action={
            <Chip
              size="small"
              label={status}
              color={
                error
                  ? 'error'
                  : busy
                    ? 'primary'
                    : complete
                      ? 'success'
                      : 'default'
              }
              variant="outlined"
            />
          }
        >
          <Box sx={{ textAlign: 'center', py: 1 }}>
            <Typography color="text.secondary" variant="body2">
              {volume
                ? '平均下载速度'
                : complete
                  ? '三轮下载中位数'
                  : '实时下载速度'}
            </Typography>
            <Typography
              component="div"
              sx={{
                fontWeight: 700,
                fontSize: 44,
                lineHeight: 1.3,
                color: 'primary.main',
              }}
            >
              {value?.toFixed(2) ?? '—'}{' '}
              <Typography component="span" color="text.secondary">
                Mbps
              </Typography>
            </Typography>
            <Typography color="text.secondary" variant="body2">
              {value == null ? '—' : (value / 8).toFixed(2)} MB/s
            </Typography>
          </Box>
          {error && (
            <Typography
              role="alert"
              color="error"
              align="center"
              variant="body2"
            >
              {error}
            </Typography>
          )}
          {saver ? (
            <Typography
              align="center"
              variant="body2"
              color="text.secondary"
              sx={{ mt: 1 }}
            >
              {limit
                ? used.toFixed(2) + ' / ' + limit + ' MB'
                : '请输入下载限额'}
            </Typography>
          ) : (
            <Stack
              direction="row"
              useFlexGap
              spacing={1}
              sx={{ mt: 1, flexWrap: 'wrap', justifyContent: 'center' }}
            >
              {[1, 2, 3].map((n) => {
                const chosen = complete && current.round === n
                const speed = current?.rounds[n - 1]
                return (
                  <Chip
                    key={n}
                    color={chosen ? 'primary' : 'default'}
                    variant={chosen ? 'filled' : 'outlined'}
                    label={
                      <>
                        第 {n} 轮 ·{' '}
                        {speed != null
                          ? speed.toFixed(2) + ' Mbps'
                          : busy && current?.round === n
                            ? '进行中'
                            : '—'}
                        {chosen ? ' · 中位数' : ''}
                      </>
                    }
                  />
                )
              })}
            </Stack>
          )}
          {complete && !saver && (
            <Typography
              align="center"
              variant="body2"
              color="text.secondary"
              sx={{ mt: 1 }}
            >
              曲线、峰值和线路数据来自第 {current.round} 轮
            </Typography>
          )}
          <Chart points={points} limit={limit} />
          <Divider sx={{ my: 1.5 }} />
          <Stack
            direction="row"
            divider={<Divider orientation="vertical" flexItem />}
          >
            {summary.map(([label, v, unit]) => (
              <Box key={label} sx={{ flex: 1, textAlign: 'center' }}>
                <Typography variant="body2" color="text.secondary">
                  {label}
                </Typography>
                <Typography sx={{ fontWeight: 600 }}>
                  {typeof v === 'number' &&
                  (unit === 'MB' ||
                    unit === 'MiB' ||
                    ((busy || complete) && !!current?.ms))
                    ? v.toFixed(2)
                    : '—'}{' '}
                  <Typography component="span" variant="caption">
                    {unit}
                  </Typography>
                </Typography>
              </Box>
            ))}
          </Stack>
        </EnhancedCard>
        <EnhancedCard
          title="测速线路"
          icon={<CloudOutlined />}
          iconColor="info"
          action={
            <Typography variant="body2" color="text.secondary">
              {!intl && current?.route && `直连 ${current.route} · `}最多{' '}
              {intl || source !== 0 ? 4 : 8} 路并发
            </Typography>
          }
        >
          <Stack spacing={1}>
            {(intl ? ['国际下载'] : ['腾讯云', '华为云']).map((name, i) =>
              !intl && source !== 0 && source !== i + 1 ? null : (
                <Stack
                  key={name}
                  direction="row"
                  sx={{
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 1,
                  }}
                >
                  <Typography variant="body2">
                    {name}{' '}
                    {!intl && complete && !current.sources[i] && '· 未收到数据'}{' '}
                    {intl && (current?.route || '· 当前代理')}
                  </Typography>
                  <Typography variant="body2" noWrap>
                    {current?.ms && (busy || complete)
                      ? (current.sources[i]?.toFixed(2) ?? '—')
                      : '—'}{' '}
                    Mbps
                  </Typography>
                </Stack>
              ),
            )}
            <LinearProgress
              variant={busy && !current?.ms ? 'indeterminate' : 'determinate'}
              value={
                complete
                  ? 100
                  : limit
                    ? Math.min(100, (used * 100) / limit)
                    : (((current?.round ?? 1) -
                        1 +
                        (current?.ms ?? 0) / 10000) *
                        100) /
                      3
              }
              sx={{ borderRadius: 1 }}
            />
            <Typography variant="caption" color="text.secondary">
              {intl
                ? saver
                  ? ''
                  : '消耗代理流量，网速越快用量越大。'
                : '自动选择可用的物理网卡。'}
              {saver
                ? '按实际下载量计算，后半段均速取最后一半数据。1 MB = 1,000,000 字节。'
                : '预热流量不计入成绩。三轮完成后取平均速度的中位数。'}
            </Typography>
          </Stack>
        </EnhancedCard>
      </Stack>
    </BasePage>
  )
}

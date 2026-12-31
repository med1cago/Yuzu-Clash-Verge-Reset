import {
  CheckCircleRounded,
  InfoRounded,
  NetworkCheckRounded,
  ReplayRounded,
} from '@mui/icons-material'
import { Box, Button, Stack, Typography } from '@mui/material'

import { SettingList } from '@/components/setting/mods/setting-comp'

const results = [
  ['route', '本地网络', '有可用 IPv4 路由'],
  ['dns', 'DNS 解析', '域名解析成功'],
  ['core', 'Mihomo 内核', '已响应 · 端口 7897'],
  ['proxy', '系统代理', '指向重制版'],
  ['tun', '虚拟网卡', 'TUN 未开启'],
  ['line', '代理线路', '已通过节点访问 Cloudflare'],
]

export function PracticeDiagnostics({ showResults }: { showResults: boolean }) {
  return (
    <Box
      sx={{
        mt: 1.5,
        borderRadius: 2,
        bgcolor: (t) => (t.palette.mode === 'dark' ? '#282a36' : '#fff'),
      }}
    >
      <SettingList title="网络诊断 · 练习">
        <Stack
          component="li"
          spacing={1.25}
          sx={{ px: 2, pb: 1, listStyle: 'none' }}
        >
          {showResults ? (
            results.map(([key, label, detail]) => (
              <Stack
                key={key}
                data-guide={'diagnostic.' + key}
                direction="row"
                spacing={1}
                sx={{ alignItems: 'center' }}
              >
                {key === 'tun' ? (
                  <InfoRounded color="action" fontSize="small" />
                ) : (
                  <CheckCircleRounded color="success" fontSize="small" />
                )}
                <Typography variant="body2">{label}</Typography>
                <Typography
                  variant="body2"
                  sx={{ flex: 1, textAlign: 'right' }}
                >
                  {detail}
                </Typography>
              </Stack>
            ))
          ) : (
            <Typography variant="body2" color="text.secondary">
              检查网络、DNS、内核和代理设置。练习只展示示例结果。
            </Typography>
          )}
          <Button
            variant="contained"
            fullWidth
            data-guide="diagnostic.run"
            startIcon={
              showResults ? <ReplayRounded /> : <NetworkCheckRounded />
            }
          >
            {showResults ? '重新诊断' : '一键诊断'}
          </Button>
        </Stack>
      </SettingList>
    </Box>
  )
}

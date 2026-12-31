import { Box, useTheme } from '@mui/material'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { BasePage } from '@/components/base'
import { useGuide } from '@/components/guide/context'
import { playlist } from '@/components/guide/music'
import { PracticeDiagnostics } from '@/components/guide/practice-diagnostics'
import TraceSettings from '@/components/setting/mods/trace-settings'
import NetworkDiagnostics from '@/components/setting/network-diagnostics'
import SettingClash from '@/components/setting/setting-clash'
import SettingSystem from '@/components/setting/setting-system'
import SettingVergeAdvanced from '@/components/setting/setting-verge-advanced'
import SettingVergeBasic, {
  NetworkAlerts,
  RirikoSettings,
} from '@/components/setting/setting-verge-basic'
import { showNotice } from '@/services/notice-service'

const SettingPage = () => {
  const { line } = useGuide()
  const [traceOpen, setTraceOpen] = useState(false)
  const { t } = useTranslation()

  const onError = (err: any) => {
    showNotice.error(err)
  }

  const isDark = useTheme().palette.mode === 'dark'

  const card = {
    borderRadius: 2,
    bgcolor: isDark ? '#282a36' : '#fff',
    minWidth: 0,
    '&:nth-last-child(2):nth-child(odd)': { gridColumn: '1 / -1' },
    '& > ul': {
      display: 'flex',
      flexDirection: 'column',
      height: '100%',
      boxSizing: 'border-box',
      '& > li:not(.MuiListSubheader-root)': { flexGrow: 1 },
    },
  }
  const hasRiriko = import.meta.env.MODE === 'widget' || playlist.length > 0

  return (
    <BasePage title={t('settings.page.title')}>
      <Box
        sx={{
          display: 'grid',
          gridTemplateColumns: {
            xs: 'minmax(0, 1fr)',
            md: 'repeat(2, minmax(0, 1fr))',
          },
          gap: 1.5,
        }}
      >
        <Box sx={card}>
          <SettingSystem onError={onError} />
        </Box>
        {hasRiriko && (
          <Box sx={card}>
            <RirikoSettings />
          </Box>
        )}
        <Box sx={card}>
          <SettingClash onError={onError} />
        </Box>
        <Box sx={card}>
          <SettingVergeBasic onError={onError} />
        </Box>
        {OS_PLATFORM === 'win32' && (
          <Box sx={card}>
            <NetworkAlerts />
          </Box>
        )}
        <Box sx={card}>
          <SettingVergeAdvanced onError={onError} />
        </Box>
        <Box
          sx={{
            gridColumn: '1 / -1',
            minWidth: 0,
            borderRadius: 2,
            bgcolor: card.bgcolor,
            mb: line.startsWith('report.') ? '34vh' : 0,
          }}
        >
          {(!line || line.startsWith('report.')) && (
            <NetworkDiagnostics openTrace={() => setTraceOpen(true)} />
          )}
          <Box component="ul" sx={{ m: 0, p: 0, listStyle: 'none' }}>
            <TraceSettings open={traceOpen} setOpen={setTraceOpen} />
          </Box>
        </Box>
      </Box>
      {(line.startsWith('diagnosis.') || line.startsWith('trace.')) && (
        <PracticeDiagnostics showResults={line !== 'diagnosis.run'} />
      )}
    </BasePage>
  )
}

export default SettingPage

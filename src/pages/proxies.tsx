import { Box, Button, ButtonGroup } from '@mui/material'
import { useLockFn } from 'ahooks'
import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'

import { BasePage } from '@/components/base'
import { useGuide } from '@/components/guide/context'
import { GlobalPractice } from '@/components/guide/global-practice'
import { PracticeGroup } from '@/components/guide/practice-group'
import { ProviderButton } from '@/components/proxy/provider-button'
import { ProxyGroups } from '@/components/proxy/proxy-groups'
import {
  useAppRefreshers,
  useClashConfigData,
} from '@/providers/app-data-context'
import { patchClashMode } from '@/services/cmds'
import { mutate } from '@/services/mutate'
import { showNotice } from '@/services/notice-service'

const MODES = ['rule', 'global', 'direct'] as const
type Mode = (typeof MODES)[number]
const MODE_SET = new Set<string>(MODES)
const isMode = (value: unknown): value is Mode =>
  typeof value === 'string' && MODE_SET.has(value)

const ProxyPage = () => {
  const { line } = useGuide()
  const globalLesson = line.startsWith('first.G')
  const { t } = useTranslation()

  const { clashConfig } = useClashConfigData()
  const { refreshClashConfig } = useAppRefreshers()

  const normalizedMode = clashConfig?.mode?.toLowerCase()
  const curMode = isMode(normalizedMode) ? normalizedMode : undefined

  const onChangeMode = useLockFn(async (mode: Mode) => {
    try {
      // patchClashMode 在后端 PATCH 失败时会 reject，需提示用户而非静默失败
      await mutate(() => patchClashMode(mode), {
        id: 'patch-clash-mode',
        errorNotice: false,
      })
      await refreshClashConfig()
    } catch (error) {
      showNotice.error(error)
    }
  })

  useEffect(() => {
    if (!line && normalizedMode && !isMode(normalizedMode)) {
      onChangeMode('rule').catch(() => {})
    }
  }, [line, normalizedMode, onChangeMode])

  return (
    <BasePage
      full
      contentStyle={{ height: '100%' }}
      title={
        t('proxies.page.title.default') +
        (globalLesson
          ? ' · 全局模式练习'
          : line.startsWith('first.')
            ? ' · 分组快照'
            : '')
      }
      header={
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <ProviderButton />

          <ButtonGroup data-guide="proxies.mode" size="small">
            {MODES.map((mode) => (
              <Button
                key={mode}
                data-guide={'proxies.' + mode}
                variant={
                  mode === (globalLesson ? 'global' : curMode)
                    ? 'contained'
                    : 'outlined'
                }
                onClick={() => onChangeMode(mode)}
                sx={{ textTransform: 'capitalize' }}
              >
                {t(`proxies.page.modes.${mode}`)}
              </Button>
            ))}
          </ButtonGroup>
        </Box>
      }
    >
      {globalLesson ? (
        <GlobalPractice />
      ) : line && !line.startsWith('first.') ? (
        <PracticeGroup />
      ) : (
        <ProxyGroups mode={curMode ?? 'rule'} />
      )}
    </BasePage>
  )
}

export default ProxyPage

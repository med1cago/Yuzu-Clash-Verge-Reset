import { ContentCopyRounded } from '@mui/icons-material'
import { Grid, MenuItem, Select } from '@mui/material'
import { useCallback, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router'
import type { LogLevel } from 'tauri-plugin-mihomo-api'

import { BasePage, type DialogRef, TooltipIcon } from '@/components/base'
import { AppLogViewer } from '@/components/setting/mods/app-log-viewer'
import { ClashCoreViewer } from '@/components/setting/mods/clash-core-viewer'
import { ConfigViewer } from '@/components/setting/mods/config-viewer'
import { ControllerViewer } from '@/components/setting/mods/controller-viewer'
import { HeaderConfiguration } from '@/components/setting/mods/external-controller-cors'
import { GuardState } from '@/components/setting/mods/guard-state'
import {
  SettingItem,
  SettingList,
} from '@/components/setting/mods/setting-comp'
import { TunnelsViewer } from '@/components/setting/mods/tunnels-viewer'
import { WebUIViewer } from '@/components/setting/mods/web-ui-viewer'
import { useClash } from '@/hooks/use-clash'
import { useClashLog } from '@/hooks/use-clash-log'
import { useVerge } from '@/hooks/use-verge'
import {
  copyClashEnv,
  exportDiagnosticInfo,
  openAppDir,
  openCoreDir,
  openDevTools,
  openLogsDir,
} from '@/services/cmds'
import { mutate } from '@/services/mutate'
import { showNotice } from '@/services/notice-service'
import { useThemeMode } from '@/services/states'

import LogPage from './logs'

const DeveloperPage = () => {
  const [params, setParams] = useSearchParams()
  if (params.get('view') === 'logs') {
    return <LogPage onBack={() => setParams({}, { replace: true })} />
  }
  return <DeveloperTools onLogs={() => setParams({ view: 'logs' })} />
}

function DeveloperTools({ onLogs }: { onLogs: () => void }) {
  const { t } = useTranslation()
  const { clash, version, mutateClash, patchClash } = useClash()
  const [, setClashLog] = useClashLog()
  const logLevel = clash?.['log-level']
  const configRef = useRef<DialogRef>(null)
  const coreRef = useRef<DialogRef>(null)
  const ctrlRef = useRef<DialogRef>(null)
  const corsRef = useRef<DialogRef>(null)
  const webRef = useRef<DialogRef>(null)
  const logRef = useRef<DialogRef>(null)
  const tunnelRef = useRef<DialogRef>(null)
  const { verge, patchVerge, mutateVerge } = useVerge()
  const onCopyClashEnv = useCallback(async () => {
    try {
      await mutate(copyClashEnv, {
        id: 'copy-clash-env',
        onFulfilled: () =>
          showNotice.success(
            'shared.feedback.notifications.common.copySuccess',
            1000,
          ),
      })
    } catch {
      // The shared mutation boundary reports the failure.
    }
  }, [])

  const onExportDiagnosticInfo = useCallback(async () => {
    await mutate(exportDiagnosticInfo, {
      id: 'export-diagnostic-info',
      onFulfilled: () =>
        showNotice.success(
          'shared.feedback.notifications.common.copySuccess',
          1000,
        ),
    }).catch(() => {})
  }, [])

  const panel = {
    borderRadius: 2,
    backgroundColor: useThemeMode() === 'light' ? '#ffffff' : '#282a36',
  }

  return (
    <BasePage title={t('layout.developer.title')}>
      <AppLogViewer ref={logRef} />
      <TunnelsViewer ref={tunnelRef} />
      <ConfigViewer ref={configRef} />
      <ClashCoreViewer ref={coreRef} />
      <ControllerViewer ref={ctrlRef} />
      <HeaderConfiguration ref={corsRef} />
      <WebUIViewer ref={webRef} />
      <Grid container spacing={1.5} columns={{ xs: 6, sm: 6, md: 12 }}>
        <Grid size={6} sx={panel}>
          <SettingList title={t('layout.developer.diagnostics')}>
            <SettingItem
              label={t(
                'settings.components.verge.advanced.fields.openDevTools',
              )}
              onClick={() => {
                void mutate(() => openDevTools(), {
                  id: 'open-devtools',
                }).catch(() => {})
              }}
            />
            <SettingItem
              label={t(
                'settings.components.verge.advanced.fields.runtimeConfig',
              )}
              onClick={() => configRef.current?.open()}
            />
            <SettingItem label={t('logs.page.title')} onClick={onLogs} />
            <SettingItem
              label={t('settings.sections.clash.form.fields.logLevel')}
              extra={
                <TooltipIcon
                  title={t('settings.sections.clash.form.tooltips.logLevel')}
                  sx={{ opacity: '0.7' }}
                />
              }
            >
              <GuardState
                value={logLevel === 'warn' ? 'warning' : (logLevel ?? 'info')}
                onCatch={(err) => showNotice.error(err)}
                onFormat={(e: any) => e.target.value}
                onChange={(e) =>
                  mutateClash((old) => ({ ...old!, 'log-level': e }), false)
                }
                onGuard={async (e) => {
                  await patchClash({ 'log-level': e })
                  setClashLog((pre) => ({
                    ...pre!,
                    logLevel: e.toUpperCase() as LogLevel,
                  }))
                }}
              >
                <Select
                  size="small"
                  sx={{ width: 100, '> div': { py: '7.5px' } }}
                >
                  <MenuItem value="debug">
                    {t('settings.sections.clash.form.options.logLevel.debug')}
                  </MenuItem>
                  <MenuItem value="info">
                    {t('settings.sections.clash.form.options.logLevel.info')}
                  </MenuItem>
                  <MenuItem value="warning">
                    {t('settings.sections.clash.form.options.logLevel.warning')}
                  </MenuItem>
                  <MenuItem value="error">
                    {t('settings.sections.clash.form.options.logLevel.error')}
                  </MenuItem>
                  <MenuItem value="silent">
                    {t('settings.sections.clash.form.options.logLevel.silent')}
                  </MenuItem>
                </Select>
              </GuardState>
            </SettingItem>
            <SettingItem
              label={t('settings.components.verge.advanced.fields.openLogsDir')}
              onClick={openLogsDir}
            />
            <SettingItem
              label="应用日志设置"
              onClick={() => logRef.current?.open()}
            />
            <SettingItem
              onClick={openAppDir}
              label={t('settings.components.verge.advanced.fields.openConfDir')}
              extra={
                <TooltipIcon
                  title={t(
                    'settings.components.verge.advanced.tooltips.openConfDir',
                  )}
                  sx={{ opacity: '0.7' }}
                />
              }
            />
            <SettingItem
              label={t(
                'settings.components.verge.advanced.fields.exportDiagnostics',
              )}
              extra={
                <TooltipIcon
                  icon={ContentCopyRounded}
                  onClick={onExportDiagnosticInfo}
                />
              }
            ></SettingItem>
          </SettingList>
        </Grid>
        <Grid size={6} sx={panel}>
          <SettingList title={t('layout.developer.interfaces')}>
            <SettingItem
              label={t('settings.sections.clash.form.fields.clashCore')}
              secondary={version}
              onClick={() => coreRef.current?.open()}
            />
            <SettingItem
              label={t('settings.components.verge.advanced.fields.openCoreDir')}
              onClick={openCoreDir}
            />
            <SettingItem
              label={t('settings.sections.clash.form.fields.external')}
              onClick={() => ctrlRef.current?.open()}
            />
            <SettingItem
              label={t('settings.sections.externalCors.title')}
              onClick={() => corsRef.current?.open()}
            />
            <SettingItem
              label={t('settings.sections.clash.form.fields.webUI')}
              onClick={() => webRef.current?.open()}
            />
            <SettingItem
              label={t('settings.sections.clash.form.fields.tunnels.title')}
              onClick={() => tunnelRef.current?.open()}
            />
            <SettingItem
              label={t('settings.components.verge.basic.fields.copyEnvType')}
              extra={
                <TooltipIcon
                  icon={ContentCopyRounded}
                  onClick={onCopyClashEnv}
                />
              }
            >
              <GuardState
                value={verge?.env_type ?? 'powershell'}
                onCatch={(err) => showNotice.error(err)}
                onFormat={(e: any) => e.target.value}
                onChange={(e) => mutateVerge({ ...verge, env_type: e }, false)}
                onGuard={(e) => patchVerge({ env_type: e })}
              >
                <Select
                  size="small"
                  sx={{ width: 140, '> div': { py: '7.5px' } }}
                >
                  <MenuItem value="bash">Bash</MenuItem>
                  <MenuItem value="fish">Fish</MenuItem>
                  <MenuItem value="nushell">Nushell</MenuItem>
                  <MenuItem value="cmd">CMD</MenuItem>
                  <MenuItem value="powershell">PowerShell</MenuItem>
                </Select>
              </GuardState>
            </SettingItem>
          </SettingList>
        </Grid>
      </Grid>
    </BasePage>
  )
}

export default DeveloperPage

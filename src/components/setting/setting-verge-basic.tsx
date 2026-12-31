import { NativeSelect } from '@mui/material'
import { useRef } from 'react'
import { useTranslation } from 'react-i18next'

import { DialogRef, Switch } from '@/components/base'
import { useGuide } from '@/components/guide/context'
import {
  requiredTaps,
  useIntroEnabled,
  useIntroProgress,
} from '@/components/guide/intro/preferences'
import {
  useWidgetPortrait,
  useWidgetSize,
  widgetSizes,
} from '@/components/guide/use-widget-portrait'
import { useVerge } from '@/hooks/use-verge'
import { previewPeek } from '@/services/bus/peek'

import { GuideMusic } from './guide-music'
import { GuardState } from './mods/guard-state'
import { MiscViewer } from './mods/misc-viewer'
import { SettingItem, SettingList } from './mods/setting-comp'
import { ThemeModeSwitch } from './mods/theme-mode-switch'

function WidgetSettings() {
  const [count] = useIntroProgress()
  const [enabled, setEnabled] = useIntroEnabled()
  const unlocked = count >= requiredTaps
  const [choice, select] = useWidgetPortrait()
  const [size, resize] = useWidgetSize()
  return (
    <>
      <SettingItem label="常驻形象">
        <NativeSelect
          value={choice}
          onChange={(e) => select(e.target.value === 'head' ? 'head' : 'phone')}
          inputProps={{ 'aria-label': '莉莉子常驻形象' }}
          sx={{ fontSize: 14 }}
        >
          <option value="head">Q 版大头</option>
          <option value="phone">全身</option>
        </NativeSelect>
      </SettingItem>
      <SettingItem label="挂件大小">
        <NativeSelect
          value={size}
          onChange={(e) => resize(Number(e.target.value))}
          inputProps={{ 'aria-label': '莉莉子挂件大小' }}
          sx={{ fontSize: 14 }}
        >
          {widgetSizes.map(({ label, pixels }) => (
            <option key={pixels} value={pixels}>
              {label}
            </option>
          ))}
        </NativeSelect>
      </SettingItem>
      {unlocked && (
        <SettingItem label="开场动画">
          <Switch
            edge="end"
            checked={!!enabled}
            onChange={(_, checked) => setEnabled(checked)}
            slotProps={{ input: { 'aria-label': '开场动画' } }}
          />
        </SettingItem>
      )}
    </>
  )
}

export function RirikoSettings() {
  return (
    <SettingList title="莉莉子">
      {import.meta.env.MODE === 'widget' && <WidgetSettings />}
      <GuideMusic />
    </SettingList>
  )
}

export function NetworkAlerts() {
  const {
    faultEnabled,
    setFaultEnabled,
    recoveryEnabled,
    setRecoveryEnabled,
    quietUntil,
    setQuietUntil,
  } = useGuide()
  return (
    <SettingList title="网络提醒">
      <SettingItem
        label="网络异常时提醒我"
        secondary="莉莉子会在桌面探头，确认后才诊断"
      >
        <Switch
          edge="end"
          checked={faultEnabled}
          onChange={(_, checked) => setFaultEnabled(checked)}
          slotProps={{ input: { 'aria-label': '网络异常时提醒我' } }}
        />
      </SettingItem>

      <SettingItem
        guideTarget="settings.recovery"
        label="网络恢复时让莉莉子报喜"
        secondary="同一条线路恢复后探头一次，几秒后自动离开"
      >
        <Switch
          edge="end"
          checked={recoveryEnabled}
          onChange={(_, checked) => setRecoveryEnabled(checked)}
          slotProps={{ input: { 'aria-label': '网络恢复时让莉莉子报喜' } }}
        />
      </SettingItem>
      {(faultEnabled || recoveryEnabled || !!quietUntil) && (
        <SettingItem
          label={quietUntil ? '提前恢复网络提醒' : '暂停网络提醒 1 小时'}
          secondary={
            quietUntil
              ? '已暂停，' +
                new Date(quietUntil).toLocaleTimeString([], {
                  hour: '2-digit',
                  minute: '2-digit',
                }) +
                ' 自动恢复'
              : '仅暂停异常提醒和恢复报喜'
          }
          onClick={() => setQuietUntil(quietUntil ? 0 : Date.now() + 3600000)}
        />
      )}
    </SettingList>
  )
}

interface Props {
  onError?: (err: Error) => void
}

const SettingVergeBasic = ({ onError }: Props) => {
  const { resetGuide, line, spaceAdvance, setSpaceAdvance } = useGuide()
  const { t } = useTranslation()

  const { verge, patchVerge, mutateVerge } = useVerge()
  const miscRef = useRef<DialogRef>(null)

  const openPeek = async (first: boolean) => {
    try {
      await previewPeek(first)
    } catch (error) {
      onError?.(error instanceof Error ? error : new Error(String(error)))
    }
  }

  const onChangeData = (patch: any) => {
    mutateVerge({ ...verge, ...patch }, false)
  }

  return (
    <SettingList title={t('settings.components.verge.basic.title')}>
      <MiscViewer ref={miscRef} />
      <SettingItem
        guideTarget="settings.replay"
        label="重置新手教程"
        onClick={resetGuide}
      />

      {OS_PLATFORM === 'win32' && !line && (
        <SettingItem label="重温首次连接" onClick={() => openPeek(true)} />
      )}

      {OS_PLATFORM === 'win32' && (
        <SettingItem label="测试桌面探头" onClick={() => openPeek(false)} />
      )}

      <SettingItem label="空格键继续教程对白">
        <Switch
          edge="end"
          checked={spaceAdvance}
          onChange={(_, checked) => setSpaceAdvance(checked)}
          slotProps={{ input: { 'aria-label': '空格键继续教程对白' } }}
        />
      </SettingItem>
      <SettingItem
        label={t('settings.components.verge.basic.fields.themeMode')}
      >
        {line ? (
          <ThemeModeSwitch
            value={line.startsWith('ending.') ? 'dark' : verge?.theme_mode}
          />
        ) : (
          <GuardState
            value={verge?.theme_mode}
            onCatch={onError}
            onChange={(e) => onChangeData({ theme_mode: e })}
            onGuard={(e) => patchVerge({ theme_mode: e })}
          >
            <ThemeModeSwitch />
          </GuardState>
        )}
      </SettingItem>

      <SettingItem
        onClick={() => miscRef.current?.open()}
        label={t('settings.components.verge.basic.fields.misc')}
      />
    </SettingList>
  )
}

export default SettingVergeBasic

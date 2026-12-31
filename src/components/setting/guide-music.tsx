import { Box, Button, NativeSelect, Slider, Typography } from '@mui/material'
import { useLocalStorageState } from 'ahooks'
import { useEffect, useState } from 'react'

import {
  defaultVolume,
  playlist,
  selectionKey,
  requestMusic,
  setMusicVolume,
  volumeKey,
} from '@/components/guide/music'

import { SettingItem } from './mods/setting-comp'

export function GuideMusic() {
  const [volume, saveVolume] = useLocalStorageState<number>(volumeKey, {
    defaultValue: defaultVolume,
  })
  const [saved, select] = useLocalStorageState<string>(selectionKey, {
    defaultValue: 'auto',
  })
  const choice = playlist.some((song) => song.title === saved) ? saved : 'auto'
  const [preview, setPreview] = useState(false)
  useEffect(() => {
    if (!preview) return
    const release = requestMusic(
      'preview',
      playlist.find((t) => t.title === choice)?.scene ?? 'first',
    )
    const timer = window.setTimeout(() => setPreview(false), 15000)
    return () => {
      window.clearTimeout(timer)
      release()
    }
  }, [preview, choice])
  if (!playlist.length) return null
  return (
    <>
      <SettingItem label="配乐">
        <NativeSelect
          value={choice}
          onChange={(e) => select(e.target.value)}
          inputProps={{ 'aria-label': '莉莉子配乐曲目' }}
          sx={{ fontSize: 14 }}
        >
          <option value="auto">跟随场景</option>
          {playlist.map((song) => (
            <option key={song.title} value={song.title}>
              {song.title}
            </option>
          ))}
        </NativeSelect>
      </SettingItem>
      <SettingItem label="配乐与音效音量">
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
          <Button
            size="small"
            disabled={!volume}
            onClick={() => setPreview(!preview)}
          >
            {preview ? '停止' : '试听'}
          </Button>
          <Slider
            aria-label="莉莉子配乐与音效音量"
            size="small"
            sx={{ width: 'clamp(75px,12vw,160px)' }}
            value={volume}
            onChange={(_, value) => {
              if (typeof value !== 'number') return
              saveVolume(value)
              setMusicVolume(value)
              if (!value) setPreview(false)
            }}
          />
          <Typography
            variant="body2"
            sx={{
              width: 40,
              textAlign: 'right',
              fontVariantNumeric: 'tabular-nums',
            }}
          >
            {volume ? volume + '%' : '静音'}
          </Typography>
        </Box>
      </SettingItem>
    </>
  )
}

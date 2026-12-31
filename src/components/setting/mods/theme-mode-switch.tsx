import { Button, ButtonGroup } from '@mui/material'
import { useTranslation } from 'react-i18next'

type ThemeValue = IVergeConfig['theme_mode']

interface Props {
  value?: ThemeValue
  onChange?: (value: ThemeValue) => void
}

export const ThemeModeSwitch = (props: Props) => {
  const { value, onChange } = props
  const { t } = useTranslation()

  const modes = ['light', 'dark', 'system'] as const

  return (
    <ButtonGroup data-guide="settings.theme" size="small" sx={{ my: '4px' }}>
      {modes.map((mode) => (
        <Button
          data-guide={'settings.' + mode}
          key={mode}
          variant={mode === value ? 'contained' : 'outlined'}
          onClick={() => onChange?.(mode)}
          sx={{ textTransform: 'capitalize' }}
        >
          {t(`settings.sections.appearance.${mode}`)}
        </Button>
      ))}
    </ButtonGroup>
  )
}

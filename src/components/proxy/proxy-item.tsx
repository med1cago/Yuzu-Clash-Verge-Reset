import { CheckCircleOutlineRounded } from '@mui/icons-material'
import {
  alpha,
  Box,
  ListItem,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  styled,
  type SxProps,
  type Theme,
} from '@mui/material'
import { useTranslation } from 'react-i18next'

import { BaseLoading } from '@/components/base'
import { useProxyDelayState } from '@/hooks/use-proxy-delay-state'
import delayManager from '@/services/delay'
import {
  memberDetails,
  type ProxyGroupView,
  type ResolvedProxyMember,
} from '@/types/proxy-view'

interface Props {
  group: ProxyGroupView
  member: ResolvedProxyMember
  selected: boolean
  showType?: boolean
  sx?: SxProps<Theme>
  onClick?: (member: ResolvedProxyMember) => void
}

const Widget = styled(Box)(() => ({
  padding: '3px 6px',
  fontSize: 14,
  borderRadius: '4px',
}))

const TypeBox = styled('span')(({ theme }) => ({
  display: 'inline-block',
  border: '1px solid #ccc',
  borderColor: alpha(theme.palette.text.secondary, 0.36),
  color: alpha(theme.palette.text.secondary, 0.42),
  borderRadius: 4,
  fontSize: 10,
  marginRight: '4px',
  padding: '0 2px',
  lineHeight: 1.25,
}))

export const ProxyItem = (props: Props) => {
  const { member, group } = props
  const delay = useProxyDelayState(member, group.name)
  return <ProxyItemView {...props} {...delay} />
}

export const ProxyItemView = (
  props: Props & { guideTarget?: boolean } & Pick<
      ReturnType<typeof useProxyDelayState>,
      'delayValue' | 'isPreset' | 'timeout' | 'onDelay'
    >,
) => {
  const { t } = useTranslation()
  const { guideTarget, member, selected, showType = true, sx, onClick } = props
  const details = memberDetails(member)
  const unresolved = member.kind === 'unresolved'
  const name = member.ref.name
  const type = unresolved ? member.ref.reason : (details?.type ?? '')
  const now = member.kind === 'group' ? member.group.now : undefined

  // -1/<=0 为不显示，-2 为 loading
  const { delayValue, isPreset, timeout, onDelay } = props

  return (
    <ListItem sx={sx}>
      <ListItemButton
        dense
        disabled={unresolved}
        selected={!unresolved && selected}
        onClick={unresolved ? undefined : () => onClick?.(member)}
        sx={[
          { borderRadius: 1 },
          ({ palette: { mode, primary } }) => {
            const bgcolor = mode === 'light' ? '#ffffff' : '#24252f'
            const selectColor = mode === 'light' ? primary.main : primary.light

            return {
              '&.Mui-selected': {
                width: `calc(100% + 3px)`,
                marginLeft: `-3px`,
                borderLeft: `3px solid ${selectColor}`,
                bgcolor:
                  mode === 'light'
                    ? alpha(primary.main, 0.15)
                    : alpha(primary.main, 0.35),
              },
              backgroundColor: bgcolor,
              marginBottom: '8px',
              minHeight: 52,
            }
          },
        ]}
      >
        {selected && !unresolved && (
          <CheckCircleOutlineRounded
            color="primary"
            sx={{ fontSize: 18, mr: 1 }}
          />
        )}
        <ListItemText
          data-guide={guideTarget ? 'proxies.node' : undefined}
          title={name}
          sx={{ minWidth: 0, mr: 1 }}
          primary={name}
          slotProps={{
            primary: { noWrap: true, sx: { fontWeight: selected ? 600 : 500 } },
            secondary: { component: 'div' },
          }}
          secondary={
            showType && (
              <>
                {now && (
                  <Box component="span" sx={{ mr: 1 }}>
                    {now}
                  </Box>
                )}
                <TypeBox>{type}</TypeBox>
                {!unresolved && details?.udp && <TypeBox>UDP</TypeBox>}
                {!unresolved && details?.xudp && <TypeBox>XUDP</TypeBox>}
                {!unresolved && details?.tfo && <TypeBox>TFO</TypeBox>}
                {!unresolved && details?.mptcp && <TypeBox>MPTCP</TypeBox>}
                {!unresolved && details?.smux && <TypeBox>SMUX</TypeBox>}
              </>
            )
          }
        />

        <ListItemIcon
          sx={{
            justifyContent: 'flex-end',
            color: 'primary.main',
            display: isPreset ? 'none' : 'flex',
          }}
        >
          {!unresolved && delayValue === -2 && (
            <Widget>
              <BaseLoading />
            </Widget>
          )}

          {!unresolved && delayValue !== -2 && delayValue <= 0 && (
            <Widget
              className="the-check"
              onClick={(e) => {
                e.preventDefault()
                e.stopPropagation()
                void onDelay()
              }}
              sx={({ palette }) => ({
                color: 'primary.main',
                ':hover': { bgcolor: alpha(palette.primary.main, 0.15) },
              })}
            >
              {t('shared.actions.check')}
            </Widget>
          )}

          {!unresolved && delayValue > 0 && (
            // 显示延迟
            <Widget
              data-guide={guideTarget ? 'proxies.delay' : undefined}
              className="the-delay"
              onClick={(e) => {
                e.preventDefault()
                e.stopPropagation()
                void onDelay()
              }}
              sx={({ palette }) => ({
                color: delayManager.formatDelayColor(delayValue, timeout),
                ':hover': { bgcolor: alpha(palette.primary.main, 0.15) },
              })}
            >
              {delayManager.formatDelay(delayValue, timeout)}
            </Widget>
          )}
        </ListItemIcon>
      </ListItemButton>
    </ListItem>
  )
}

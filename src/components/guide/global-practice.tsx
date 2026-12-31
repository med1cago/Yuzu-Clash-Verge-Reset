import {
  CheckCircleOutlined,
  ExpandLess,
  ExpandMore,
} from '@mui/icons-material'
import { Box, Typography } from '@mui/material'

import { useGuide } from './context'
import { nodes } from './first-path'

const choices = [
  ['Direct', 'DIRECT', 'Direct'],
  ['Reject', 'REJECT', 'Reject'],
  ['Vless', nodes[2][0], 'Vless'],
  ['Trojan', nodes[3][0], 'Trojan'],
  ['Brutal', nodes[1][0], 'Hysteria2'],
  ['Bbr', nodes[0][0], 'Hysteria2'],
  ['Tokyo', 'Tokyo Select', 'Selector'],
] as const

// Only the guide overlay accepts clicks. This exercise must never switch the live exit.
export function GlobalPractice() {
  const { line, live } = useGuide()
  const open = line !== 'first.G01'
  const selected = line === 'first.G10' ? 'Tokyo Select' : live.globalChoice
  return (
    <Box sx={{ p: 1 }}>
      <Box
        data-guide="first.globalGroup"
        sx={{
          display: 'flex',
          alignItems: 'center',
          bgcolor: 'background.paper',
          borderRadius: 2,
          px: 2,
          py: 1,
        }}
      >
        <Box sx={{ flex: 1 }}>
          <Typography sx={{ fontWeight: 700 }}>GLOBAL</Typography>
          <Typography variant="body2" color="text.secondary">
            Selector · {selected ?? '练习模式'}
          </Typography>
        </Box>
        <Typography color="primary" sx={{ mr: 1 }}>
          {choices.length}
        </Typography>
        {open ? <ExpandLess /> : <ExpandMore />}
      </Box>
      {open && (
        <Box
          sx={{
            display: 'grid',
            gridTemplateColumns: 'repeat(2,minmax(0,1fr))',
            gap: 0.75,
            mt: 1,
          }}
        >
          {choices.map(([id, name, type]) => (
            <Box
              key={id}
              data-guide={'first.global' + id}
              sx={{
                display: 'flex',
                alignItems: 'center',
                bgcolor:
                  selected === name ? 'action.selected' : 'background.paper',
                borderRadius: 1,
                px: 1.5,
                py: 0.75,
              }}
            >
              <Box sx={{ flex: 1, minWidth: 0 }}>
                <Typography sx={{ overflowWrap: 'anywhere' }}>
                  {name}
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  {id === 'Tokyo' && live.view?.groups[0].now
                    ? live.view.groups[0].now + ' · '
                    : ''}
                  {type}
                </Typography>
              </Box>
              {selected === name && (
                <CheckCircleOutlined color="primary" fontSize="small" />
              )}
            </Box>
          ))}
        </Box>
      )}
    </Box>
  )
}

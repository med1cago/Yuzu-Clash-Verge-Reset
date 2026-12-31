export const navigationItems = {
  home: { label: 'layout.components.navigation.tabs.home', path: '/' },
  proxies: {
    label: 'layout.components.navigation.tabs.proxies',
    path: '/proxies',
  },
  profiles: {
    label: 'layout.components.navigation.tabs.profiles',
    path: '/profile',
  },
  connections: {
    label: 'layout.components.navigation.tabs.connections',
    path: '/connections',
  },
  rules: { label: 'layout.components.navigation.tabs.rules', path: '/rules' },
  speed: { label: 'layout.components.navigation.tabs.speed', path: '/speed' },
  settings: {
    label: 'layout.components.navigation.tabs.settings',
    path: '/settings',
  },
  developer: {
    label: 'layout.components.navigation.tabs.developer',
    path: '/developer',
  },
} as const

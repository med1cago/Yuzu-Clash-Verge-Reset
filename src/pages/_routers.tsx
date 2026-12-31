import { createBrowserRouter, Navigate } from 'react-router'

import Layout from './_layout'
import { developerItem, navItems } from './_navigation'

export const router = createBrowserRouter([
  {
    path: '/',
    Component: Layout,
    children: [
      ...[...navItems, developerItem].map(({ path, Component }) => ({
        path,
        Component,
      })),
      {
        path: '/logs',
        element: <Navigate to="/developer?view=logs" replace />,
      },
    ],
  },
])

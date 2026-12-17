import type { ReactNode } from 'react'
type IconName =
  | 'Dashboard'
  | 'Products'
  | 'Inventory'
  | 'Orders'
  | 'Discounts'
  | 'Activity log'
  | 'View store'
  | 'Sign out'
  | 'Menu'
const paths: Record<IconName, ReactNode> = {
  Dashboard: (
    <>
      <rect x="3" y="13" width="4" height="8" />
      <rect x="10" y="8" width="4" height="13" />
      <rect x="17" y="3" width="4" height="18" />
    </>
  ),
  Products: (
    <>
      <path d="M3 12 12 3h7l2 2v7l-9 9z" />
      <circle cx="17" cy="7" r="1" />
    </>
  ),
  Inventory: (
    <>
      <path d="M3 8h18v13H3zM3 8l3-5h12l3 5M9 12h6" />
    </>
  ),
  Orders: (
    <>
      <path d="M2 3h3l2 12h12l3-8H6" />
      <circle cx="9" cy="20" r="1.5" />
      <circle cx="18" cy="20" r="1.5" />
    </>
  ),
  Discounts: (
    <>
      <path d="M3 12 12 3h7l2 2v7l-9 9zM9 15l6-6" />
      <circle cx="9" cy="9" r="1" />
      <circle cx="15" cy="15" r="1" />
    </>
  ),
  'Activity log': (
    <>
      <rect x="4" y="3" width="16" height="18" rx="1" />
      <path d="M8 8h8M8 12h8M8 16h5" />
    </>
  ),
  'View store': (
    <>
      <path d="M13 4h7v7M20 4 10 14" />
      <path d="M19 14v6H4V5h6" />
    </>
  ),
  'Sign out': (
    <>
      <path d="M10 4H4v16h6M14 8l4 4-4 4M8 12h10" />
    </>
  ),
  Menu: <path d="M3 6h18M3 12h18M3 18h18" />,
}
export function Icon({ name }: { name: IconName }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="24"
      height="24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {paths[name]}
    </svg>
  )
}

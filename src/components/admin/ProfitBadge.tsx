import React from 'react'

interface Props {
  profit: number | null
  loading: boolean
}

const formatAmount = (value: number) => Math.abs(value).toFixed(2)

const ProfitBadge: React.FC<Props> = ({ profit, loading }) => {
  if (loading) {
    return (
      <span style={{ display: 'inline-flex', alignItems: 'center', lineHeight: 0 }} aria-hidden>
        <svg width="12" height="12" viewBox="0 0 50 50" fill="none" xmlns="http://www.w3.org/2000/svg">
          <circle cx="25" cy="25" r="20" stroke="currentColor" strokeWidth="4" strokeLinecap="round" strokeDasharray="31.4 31.4" fill="none">
            <animateTransform attributeName="transform" type="rotate" from="0 25 25" to="360 25 25" dur="0.8s" repeatCount="indefinite" />
          </circle>
        </svg>
      </span>
    )
  }

  if (profit === null) return null

  const isPositive = profit > 0
  const isZero = profit === 0
  const color = isPositive ? 'var(--admin-green)' : isZero ? 'rgba(255,255,255,0.4)' : 'var(--admin-red)'
  const text = isPositive ? `+$${formatAmount(profit)}` : isZero ? `$0.00` : `-$${formatAmount(profit)}`

  return (
    <span style={{ color, fontSize: 11, fontFamily: 'monospace', display: 'inline-block' }}>
      {text}
    </span>
  )
}

export default ProfitBadge

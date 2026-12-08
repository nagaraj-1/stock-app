export const API_BASE_URL = (
  import.meta.env.VITE_API_BASE_URL || 'https://stock.eatoo.in/api'
).replace(/\/$/, '')

function endpoint(path) {
  return new URL(path.replace(/^\/+/, ''), `${API_BASE_URL}/`)
}

export function priceAtPercentUrl(symbol, percent) {
  const url = endpoint('kite/price-at-percent')
  url.searchParams.set('symbol', symbol)
  url.searchParams.set('percent', String(percent))
  return url.toString()
}

export function stocksUrl() {
  return endpoint('stocks').toString()
}

export function addSkipStockUrl(symbol) {
  const url = endpoint('add-skip-stock')
  url.searchParams.set('symbol', symbol)
  return url.toString()
}

export function skippedStocksUrl(symbol) {
  const url = endpoint('skip-stocks')
  if (symbol) url.searchParams.set('symbol', symbol)
  return url.toString()
}

export function ordersUrl() {
  return endpoint('kite/orders').toString()
}

export function cancelOrderUrl(orderId) {
  const url = endpoint('kite/cancel-order')
  url.searchParams.set('order_id', orderId)
  return url.toString()
}

export function liveTrackUrl(orderId, sellPercentage) {
  const url = endpoint('kite/live-track')
  url.searchParams.set('order_id', orderId)
  url.searchParams.set('sell_percentage', String(sellPercentage))
  return url.toString()
}

export function stopTrackUrl(orderId) {
  const url = endpoint('kite/stop-track')
  url.searchParams.set('order_id', orderId)
  return url.toString()
}

export function sellUrl(symbol, quantity, price) {
  const url = endpoint('kite/sell')
  url.searchParams.set('symbol', symbol)
  url.searchParams.set('qty', String(quantity))
  url.searchParams.set('price', String(price))
  return url.toString()
}

export function loadInvestmentUrl() {
  return endpoint('load-investment').toString()
}

export function saveInvestmentUrl(investment, targetPercentage, run18Percent) {
  const url = endpoint('save-investment')
  url.searchParams.set('investment', String(investment))
  url.searchParams.set('targetPercentage', String(targetPercentage))
  url.searchParams.set('run18Percent', String(run18Percent))
  return url.toString()
}

export function aiModeUrl(mode) {
  const url = endpoint('ai-mode-enable')
  url.searchParams.set('mode', mode)
  return url.toString()
}

export function buyUrl(symbol, quantity, triggerPrice) {
  const url = endpoint('kite/buy')
  url.searchParams.set('symbol', symbol)
  url.searchParams.set('qty', String(quantity))
  url.searchParams.set('trigger_price', String(triggerPrice))
  return url.toString()
}

export function backendWebSocketUrl() {
  const url = new URL('ws', `${API_BASE_URL}/`)
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
  return url.toString()
}

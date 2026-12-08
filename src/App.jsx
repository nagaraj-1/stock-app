import { useEffect, useRef, useState } from 'react'
import {
  addSkipStockUrl,
  aiModeUrl,
  backendWebSocketUrl,
  buyUrl,
  cancelOrderUrl,
  loadInvestmentUrl,
  liveTrackUrl,
  ordersUrl,
  priceAtPercentUrl,
  saveInvestmentUrl,
  sellUrl,
  skippedStocksUrl,
  stopTrackUrl,
  stocksUrl,
} from './config'
import './App.css'

function extractPrice(payload) {
  const data = payload?.data ?? payload?.result ?? payload
  const value = typeof data === 'number'
    ? data
    : data?.price_at_percent ?? data?.priceAtPercent ??
      data?.target_price ?? data?.targetPrice ?? data?.price
  const price = Number(value)
  return Number.isFinite(price) && price > 0 ? price : null
}

async function apiPayload(response) {
  const payload = await response.json().catch(() => null)
  if (!response.ok) {
    const detail = payload?.detail
    const message = typeof detail === 'string'
      ? detail
      : detail?.error ?? payload?.reason ?? `API returned ${response.status}`
    throw new Error(message)
  }
  return payload
}

function extractStocks(payload) {
  function findRows(value, depth = 0) {
    if (!value || depth > 6) return []

    if (Array.isArray(value)) {
      return value.flatMap((item) => findRows(item, depth + 1))
    }

    if (typeof value !== 'object') return []

    const hasSymbol = value.stock || value.symbol || value.tradingsymbol || value.ticker
    const hasPrice = value.currentPrice !== undefined || value.price !== undefined ||
      value.ltp !== undefined || value.last_price !== undefined
    if (hasSymbol && hasPrice) return [value]

    for (const key of ['data', 'stocks', 'results', 'items']) {
      if (value[key] !== undefined) {
        const rows = findRows(value[key], depth + 1)
        if (rows.length > 0) return rows
      }
    }

    return Object.keys(value)
      .filter((key) => /^\d+$/.test(key))
      .flatMap((key) => findRows(value[key], depth + 1))
  }

  return findRows(payload)
}

function displayStockPrice(stock) {
  const value = stock.ltp ?? stock.last_price ?? stock.lastPrice ??
    stock.current_price ?? stock.currentPrice ?? stock.price ?? stock.close
  if (value === undefined || value === null || value === '') return '—'
  const number = Number(value)
  return Number.isFinite(number) ? `₹${number.toLocaleString('en-IN')}` : String(value)
}

function stockPriceNumber(stock) {
  const value = stock.ltp ?? stock.last_price ?? stock.lastPrice ??
    stock.current_price ?? stock.currentPrice ?? stock.price ?? stock.close
  const number = Number(value)
  return Number.isFinite(number) && number > 0 ? number : null
}

function displayPercentage(stock) {
  const value = Number(stock.change_percentage ?? stock.percentage)
  return Number.isFinite(value) ? `${value}%` : '—'
}

function orderTimestamp(order) {
  const timestamp = order.order_timestamp ?? order.exchange_timestamp
  const parsed = Date.parse(String(timestamp ?? '').replace(' ', 'T'))
  return Number.isFinite(parsed) ? parsed : 0
}

function App() {
  const [symbol, setSymbol] = useState('')
  const [targetPercentage, setTargetPercentage] = useState('')
  const [savedTargetPercentage, setSavedTargetPercentage] = useState('')
  const [investmentValue, setInvestmentValue] = useState('')
  const [run18Percent, setRun18Percent] = useState(true)
  const [settingsDraft, setSettingsDraft] = useState({ percentage: '', investment: '', run18Percent: true })
  const [isSettingsOpen, setIsSettingsOpen] = useState(false)
  const [settingsLoading, setSettingsLoading] = useState(true)
  const [settingsSaving, setSettingsSaving] = useState(false)
  const [settingsError, setSettingsError] = useState('')
  const [aiMode, setAiMode] = useState(null)
  const [aiModeSaving, setAiModeSaving] = useState(false)
  const [aiModeError, setAiModeError] = useState('')
  const [price, setPrice] = useState('')
  const [submitted, setSubmitted] = useState(null)
  const [executionPending, setExecutionPending] = useState(null)
  const [executionError, setExecutionError] = useState('')
  const executionInFlight = useRef(false)
  const [orders, setOrders] = useState([])
  const [ordersStatus, setOrdersStatus] = useState('loading')
  const [isOrdersRefreshing, setIsOrdersRefreshing] = useState(true)
  const [ordersRefreshKey, setOrdersRefreshKey] = useState(0)
  const [sellPercentages, setSellPercentages] = useState({})
  const [trackingOrders, setTrackingOrders] = useState({})
  const [actionOrderId, setActionOrderId] = useState(null)
  const [orderActionPending, setOrderActionPending] = useState(null)
  const [orderActionError, setOrderActionError] = useState('')
  const [orderActionMessage, setOrderActionMessage] = useState('')
  const orderActionInFlight = useRef(false)
  const [backendLogs, setBackendLogs] = useState([])
  const [webSocketStatus, setWebSocketStatus] = useState('Connecting')
  const logSequence = useRef(0)
  const liveTrackRef = useRef(null)
  const [lookupStatus, setLookupStatus] = useState('')
  const [stocks, setStocks] = useState([])
  const [skippedStocks, setSkippedStocks] = useState([])
  const [skipPending, setSkipPending] = useState(null)
  const [skipError, setSkipError] = useState('')
  const skippedDialog = useRef(null)
  const [skipsLoading, setSkipsLoading] = useState(false)
  const [restorePending, setRestorePending] = useState(null)
  const [restoreError, setRestoreError] = useState('')
  const [stocksStatus, setStocksStatus] = useState('loading')
  const [stocksUpdatedAt, setStocksUpdatedAt] = useState('')
  const [isRefreshing, setIsRefreshing] = useState(true)
  const [refreshKey, setRefreshKey] = useState(0)

  useEffect(() => {
    let active = true
    let controller

    async function loadOrders() {
      controller?.abort()
      controller = new AbortController()
      setIsOrdersRefreshing(true)
      try {
        const response = await fetch(ordersUrl(), { signal: controller.signal })
        const payload = await apiPayload(response)
        if (payload?.success !== true || !Array.isArray(payload.orders)) {
          throw new Error('Invalid orders response')
        }
        if (!active) return
        setOrders(payload.orders)
        setOrdersStatus('ready')
        setIsOrdersRefreshing(false)
      } catch (error) {
        if (active && error.name !== 'AbortError') {
          setOrdersStatus(error.message)
          setIsOrdersRefreshing(false)
        }
      }
    }

    loadOrders()
    return () => {
      active = false
      controller?.abort()
    }
  }, [ordersRefreshKey])

  useEffect(() => {
    let active = true
    let socket
    let reconnectTimer
    let reconnectAttempts = 0

    function scheduleReconnect() {
      if (!active) return
      setWebSocketStatus('Reconnecting')
      const delay = Math.min(3000 * 2 ** reconnectAttempts, 30000)
      reconnectAttempts += 1
      reconnectTimer = window.setTimeout(connect, delay)
    }

    function connect() {
      if (!active) return
      setWebSocketStatus('Connecting')
      try {
        socket = new WebSocket(backendWebSocketUrl())
      } catch {
        scheduleReconnect()
        return
      }

      socket.onopen = () => {
        if (active) {
          reconnectAttempts = 0
          setWebSocketStatus('Connected')
        }
      }
      socket.onmessage = (event) => {
        if (!active) return
        logSequence.current += 1
        setBackendLogs((current) => [
          { id: logSequence.current, text: String(event.data), time: new Date().toLocaleTimeString('en-IN', { hour12: false }) },
          ...current,
        ].slice(0, 500))
      }
      socket.onclose = () => {
        scheduleReconnect()
      }
    }

    connect()
    return () => {
      active = false
      window.clearTimeout(reconnectTimer)
      socket?.close()
    }
  }, [])

  useEffect(() => {
    if (liveTrackRef.current) {
      liveTrackRef.current.scrollTop = 0
    }
  }, [backendLogs.length])

  useEffect(() => {
    const controller = new AbortController()

    async function loadSettings() {
      try {
        const response = await fetch(loadInvestmentUrl(), { signal: controller.signal })
        if (!response.ok) throw new Error(`API returned ${response.status}`)
        const payload = await response.json()
        const percentage = Number(payload['T-PERCENTAGE'])
        const investment = Number(payload.INVESTMENT)
        if (payload.success === false || !Number.isFinite(percentage) ||
            percentage <= 0 || percentage > 100 || !Number.isFinite(investment) ||
            investment < 0) {
          throw new Error('Invalid investment settings returned by API')
        }

        const nextSettings = {
          percentage: String(percentage),
          investment: String(investment),
          run18Percent: payload['RUN-18-PERCENT'] !== false,
        }
        setTargetPercentage(nextSettings.percentage)
        setSavedTargetPercentage(nextSettings.percentage)
        setInvestmentValue(nextSettings.investment)
        setRun18Percent(nextSettings.run18Percent)
        setSettingsDraft(nextSettings)
        setAiMode(payload['AI-MODE'] === 'ON' ? 'ON' : 'OFF')
        setSettingsError('')
      } catch (error) {
        if (error.name !== 'AbortError') setSettingsError(`Could not load settings: ${error.message}`)
      } finally {
        if (!controller.signal.aborted) setSettingsLoading(false)
      }
    }

    loadSettings()
    return () => controller.abort()
  }, [])

  useEffect(() => {
    let active = true
    let refreshTimer
    const controller = new AbortController()

    async function loadStocks() {
      setIsRefreshing(true)
      try {
        const payload = await apiPayload(await fetch(stocksUrl(), { signal: controller.signal }))
        if (!active) return
        setStocks(extractStocks(payload))
        setStocksUpdatedAt(new Date().toLocaleTimeString())
        setStocksStatus('ready')
      } catch (error) {
        if (active && error.name !== 'AbortError') {
          setStocksStatus(error.message)
        }
      } finally {
        if (active) {
          setIsRefreshing(false)
          refreshTimer = window.setTimeout(loadStocks, 15000)
        }
      }
    }

    loadStocks()
    return () => {
      active = false
      window.clearTimeout(refreshTimer)
      controller.abort()
    }
  }, [refreshKey])

  function openSettings() {
    setSettingsDraft({ percentage: targetPercentage, investment: investmentValue, run18Percent })
    setIsSettingsOpen(true)
  }

  async function toggleAiMode() {
    if (aiModeSaving || aiMode === null) return
    const nextMode = aiMode === 'ON' ? 'OFF' : 'ON'
    setAiModeSaving(true)
    setAiModeError('')
    try {
      const response = await fetch(aiModeUrl(nextMode), { method: 'POST' })
      if (!response.ok) throw new Error(`API returned ${response.status}`)
      const payload = await response.json()
      if (payload.success !== true || payload.mode !== nextMode) {
        throw new Error('API did not confirm the mode change')
      }
      setAiMode(nextMode)
    } catch (error) {
      setAiModeError(`Could not change AI Mode: ${error.message}`)
    } finally {
      setAiModeSaving(false)
    }
  }

  async function saveSettings(event) {
    event.preventDefault()
    const percentage = Number(settingsDraft.percentage)
    const investment = Number(settingsDraft.investment)
    if (!Number.isFinite(percentage) || percentage <= 0 || percentage > 100 ||
        !Number.isFinite(investment) || investment <= 0) return

    const nextSettings = {
      percentage: String(percentage),
      investment: String(investment),
    }
    setSettingsSaving(true)
    setSettingsError('')
    try {
      const response = await fetch(saveInvestmentUrl(investment, percentage, settingsDraft.run18Percent), {
        method: 'POST',
      })
      if (!response.ok) throw new Error(`API returned ${response.status}`)
      const payload = await response.json()
      if (payload.success !== true) throw new Error('API did not confirm the save')

      if (nextSettings.percentage !== targetPercentage) {
        setPrice('')
        setLookupStatus('')
      }
      setTargetPercentage(nextSettings.percentage)
      setSavedTargetPercentage(nextSettings.percentage)
      setInvestmentValue(nextSettings.investment)
      setRun18Percent(payload['RUN-18-PERCENT'] !== false)
      setIsSettingsOpen(false)
    } catch (error) {
      setSettingsError(`Could not save settings: ${error.message}`)
    } finally {
      setSettingsSaving(false)
    }
  }

  useEffect(() => {
    if (!isSettingsOpen) return undefined
    function handleEscape(event) {
      if (event.key === 'Escape') setIsSettingsOpen(false)
    }
    window.addEventListener('keydown', handleEscape)
    return () => window.removeEventListener('keydown', handleEscape)
  }, [isSettingsOpen])

  useEffect(() => {
    const normalizedSymbol = symbol.trim().toUpperCase()
    const percent = Number(targetPercentage)

    if (!normalizedSymbol || !Number.isFinite(percent) || percent <= 0 || percent > 100) {
      return undefined
    }

    const controller = new AbortController()
    const timer = window.setTimeout(async () => {
      setLookupStatus('loading')
      try {
        const response = await fetch(priceAtPercentUrl(normalizedSymbol, percent), {
          signal: controller.signal,
        })
        if (!response.ok) throw new Error(`API returned ${response.status}`)

        const payload = await response.json()
        const nextPrice = extractPrice(payload)
        if (nextPrice === null) throw new Error('The API response has no valid price')

        setPrice(String(nextPrice))
        setLookupStatus('')
      } catch (error) {
        if (error.name !== 'AbortError') {
          setLookupStatus(error.message)
        }
      }
    }, 450)

    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [symbol, targetPercentage])

  async function placeBuy({ stockSymbol, triggerPrice, percent, calculateTrigger = false }) {
    if (executionInFlight.current) return
    executionInFlight.current = true
    const normalizedSymbol = String(stockSymbol ?? '').trim().toUpperCase()
    const investment = Number(investmentValue)
    let buyAttempted = false
    setExecutionPending(normalizedSymbol)
    setExecutionError('')
    setSubmitted(null)

    try {
      if (!normalizedSymbol) throw new Error('Enter a stock symbol')
      if (!Number.isFinite(investment) || investment <= 0) {
        throw new Error('Set a positive investment value in Settings')
      }

      let finalTriggerPrice = Number(triggerPrice)
      if (calculateTrigger) {
        if (!Number.isFinite(percent) || percent <= 0 || percent > 100) {
          throw new Error('Save a valid target percentage in Settings')
        }
        const priceResponse = await fetch(priceAtPercentUrl(normalizedSymbol, percent))
        const pricePayload = await apiPayload(priceResponse)
        finalTriggerPrice = extractPrice(pricePayload)
      }
      if (!Number.isFinite(finalTriggerPrice) || finalTriggerPrice <= 0) {
        throw new Error('Could not calculate a valid trigger price')
      }

      const quantity = Math.floor(investment / finalTriggerPrice)
      if (quantity <= 0) {
        throw new Error('Investment does not allow a positive share quantity')
      }

      buyAttempted = true
      const buyResponse = await fetch(buyUrl(normalizedSymbol, quantity, finalTriggerPrice), {
        method: 'POST',
      })
      const buyPayload = await apiPayload(buyResponse)
      if (buyPayload?.success !== true) {
        throw new Error(buyPayload?.reason || buyPayload?.status || 'Buy order was not accepted')
      }

      const order = {
        id: buyPayload.order_id ?? globalThis.crypto?.randomUUID?.() ?? String(Date.now()),
        symbol: normalizedSymbol,
        targetPercentage: percent,
        price: finalTriggerPrice,
        quantity: Number(buyPayload.final_qty) || quantity,
        status: buyPayload.status ?? 'SUBMITTED',
        time: new Date().toLocaleTimeString(),
      }
      setSubmitted(order)
      setOrdersRefreshKey((current) => current + 1)
    } catch (error) {
      const message = buyAttempted
        ? `${error.message}. Check broker orders before retrying.`
        : error.message
      setExecutionError(message)
    } finally {
      executionInFlight.current = false
      setExecutionPending(null)
    }
  }

  function handleSubmit(event) {
    event.preventDefault()
    placeBuy({
      stockSymbol: symbol,
      triggerPrice: Number(price),
      percent: Number(targetPercentage),
    })
  }

  function executeStock(stock) {
    const stockSymbol = stock.stock ?? stock.symbol ?? stock.tradingsymbol ?? stock.ticker
    placeBuy({
      stockSymbol,
      percent: Number(savedTargetPercentage),
      calculateTrigger: true,
    })
  }

  async function skipStock(stock) {
    if (skipPending !== null) return
    const stockKey = String(stock.stock ?? stock.symbol ?? stock.tradingsymbol ?? stock.ticker ?? '').trim().toUpperCase()
    if (!stockKey) {
      setSkipError('Could not skip stock: symbol is missing.')
      return
    }

    setSkipPending(stockKey)
    setSkipError('')
    try {
      const response = await fetch(addSkipStockUrl(stockKey), { method: 'POST' })
      const payload = await apiPayload(response)
      if (payload?.success !== true) {
        throw new Error(payload?.message || 'API did not confirm the skip')
      }
      setSkippedStocks((current) => [...current, stockKey])
    } catch (error) {
      setSkipError(`Could not skip ${stockKey}: ${error.message}`)
    } finally {
      setSkipPending(null)
    }
  }

  async function openSkippedStocks() {
    skippedDialog.current.showModal()
    setSkipsLoading(true)
    setRestoreError('')
    try {
      const payload = await apiPayload(await fetch(skippedStocksUrl()))
      if (!Array.isArray(payload?.data)) throw new Error('Invalid skip list')
      setSkippedStocks(payload.data)
    } catch (error) {
      setRestoreError(`Could not load skipped stocks: ${error.message}`)
    } finally {
      setSkipsLoading(false)
    }
  }

  async function restoreStock(stockKey) {
    setRestorePending(stockKey)
    setRestoreError('')
    try {
      const payload = await apiPayload(await fetch(skippedStocksUrl(stockKey), { method: 'DELETE' }))
      if (!Array.isArray(payload?.data)) throw new Error('API did not confirm the restore')
      setSkippedStocks(payload.data)
    } catch (error) {
      setRestoreError(`Could not restore ${stockKey}: ${error.message}`)
    } finally {
      setRestorePending(null)
    }
  }

  async function cancelOrder(orderId) {
    if (!orderId || orderActionInFlight.current) return
    orderActionInFlight.current = true
    setActionOrderId(orderId)
    setOrderActionPending(orderId)
    setOrderActionError('')
    setOrderActionMessage('')
    try {
      const response = await fetch(cancelOrderUrl(orderId), { method: 'POST' })
      const payload = await apiPayload(response)
      if (payload?.success !== true) {
        throw new Error(payload?.message || 'Order cancellation was not confirmed')
      }
      setOrdersRefreshKey((current) => current + 1)
    } catch (error) {
      setOrderActionError(`Could not cancel order: ${error.message}`)
    } finally {
      orderActionInFlight.current = false
      setOrderActionPending(null)
    }
  }

  async function startAiTrack(order) {
    if (orderActionInFlight.current) return
    const orderId = String(order.order_id ?? '')
    setActionOrderId(orderId)
    const stopping = Boolean(trackingOrders[orderId])
    const percent = Number(sellPercentages[orderId] ?? '16.8')
    if (!orderId || (!stopping && (!Number.isFinite(percent) || percent <= 0 || percent > 100))) {
      setOrderActionError('Enter a valid sell percentage between 0 and 100.')
      return
    }

    orderActionInFlight.current = true
    setOrderActionPending(orderId)
    setOrderActionError('')
    setOrderActionMessage('')
    try {
      const response = await fetch(
        stopping ? stopTrackUrl(orderId) : liveTrackUrl(orderId, percent),
        stopping ? { method: 'POST' } : undefined,
      )
      const payload = await apiPayload(response)
      const alreadyRunning = !stopping && payload?.message === 'KITE TRACK ALREADY RUNNING'
      const alreadyStopped = stopping && payload?.message === 'KITE TRACK NOT FOUND'
      if (payload?.success !== true && !alreadyRunning && !alreadyStopped) {
        throw new Error(payload?.message || 'Tracking change was not confirmed')
      }
      setTrackingOrders((current) => ({ ...current, [orderId]: !stopping }))
      setOrderActionMessage(stopping ? 'AI tracking stopped.' : 'AI tracking is running.')
    } catch (error) {
      setOrderActionError(`Could not confirm AI tracking: ${error.message}. Check Live Track before retrying.`)
    } finally {
      orderActionInFlight.current = false
      setOrderActionPending(null)
    }
  }

  async function sellOrder(order) {
    if (orderActionInFlight.current) return
    const orderId = String(order.order_id ?? '')
    setActionOrderId(orderId)
    const stockSymbol = String(order.tradingsymbol ?? order.symbol ?? '').trim().toUpperCase()
    const filledQuantity = Number(order.filled_quantity)
    const quantity = filledQuantity > 0 ? filledQuantity : Number(order.quantity)
    const percent = Number(sellPercentages[orderId] ?? '16.8')
    if (!stockSymbol || !Number.isInteger(quantity) || quantity <= 0 ||
        !Number.isFinite(percent) || percent <= 0 || percent > 100) {
      setOrderActionError('A valid symbol, quantity, and sell percentage are required.')
      return
    }

    orderActionInFlight.current = true
    setOrderActionPending(orderId)
    setOrderActionError('')
    setOrderActionMessage('')
    let sellAttempted = false
    try {
      const priceResponse = await fetch(priceAtPercentUrl(stockSymbol, percent))
      const pricePayload = await apiPayload(priceResponse)
      const sellPrice = extractPrice(pricePayload)
      if (sellPrice === null) throw new Error('Could not calculate a valid sell price')


      sellAttempted = true
      const response = await fetch(sellUrl(stockSymbol, quantity, sellPrice), { method: 'POST' })
      const payload = await apiPayload(response)
      if (payload?.success !== true) throw new Error(payload?.message || 'Sell order was not accepted')
      setOrderActionMessage(`SELL order submitted for ${stockSymbol}. ID: ${payload.order_id ?? 'pending'}`)
      setOrdersRefreshKey((current) => current + 1)
    } catch (error) {
      setOrderActionError(sellAttempted
        ? `Sell could not be confirmed: ${error.message}. Check broker orders before retrying.`
        : `Could not calculate sell price: ${error.message}`)
    } finally {
      orderActionInFlight.current = false
      setOrderActionPending(null)
    }
  }

  const visibleStocks = stocks.filter((stock) => {
    const stockKey = String(stock.stock ?? stock.symbol ?? stock.tradingsymbol ?? stock.ticker ?? stock.id ?? '').trim().toUpperCase()
    return !skippedStocks.includes(stockKey)
  })

  return (
    <main className="page-shell">
      <header className="topbar">
        <div className="brand"><span className="brand-mark">↗</span> Stock UI</div>
        <div className="topbar-actions">
          <span className="topbar-label">TRADE SETUP</span>
          <button
            className={`ai-mode-button ${aiMode === 'ON' ? 'is-on' : ''}`}
            type="button"
            onClick={toggleAiMode}
            disabled={aiMode === null || aiModeSaving}
            aria-pressed={aiMode === 'ON'}
          >
            <span className="ai-mode-dot" aria-hidden="true" />
            {aiModeSaving ? 'Updating…' : `AI Mode ${aiMode ?? '…'}`}
          </button>
          <button className="settings-button" type="button" onClick={openSettings} aria-label="Open settings">
            ⚙ <span>Settings</span>
          </button>
        </div>
      </header>

      <section className="content" aria-label="Trade form">
        <form className="order-card" onSubmit={handleSubmit}>
          <div className="fields">
            <div className="field">
              <input
                type="text"
                name="symbol"
                aria-label="Symbol"
                placeholder="Symbol"
                autoComplete="off"
                maxLength="20"
                required
                value={symbol}
                onChange={(event) => {
                  setSymbol(event.target.value)
                  setPrice('')
                  setLookupStatus('')
                  setSubmitted(null)
                }}
              />
            </div>

            <div className="field">
              <input
                type="number"
                name="targetPercentage"
                aria-label="Target percentage"
                placeholder="Target %"
                min="0.01"
                max="100"
                step="any"
                required
                value={targetPercentage}
                onChange={(event) => {
                  setTargetPercentage(event.target.value)
                  setPrice('')
                  setLookupStatus('')
                  setSubmitted(null)
                }}
              />
            </div>

            <div className="field">
              <input
                type="number"
                name="price"
                aria-label="Trigger price"
                placeholder="Trigger ₹"
                min="0.01"
                step="any"
                required
                value={price}
                onChange={(event) => { setPrice(event.target.value); setSubmitted(null) }}
              />
            </div>
            <button className="execute-button" type="submit" disabled={executionPending !== null || settingsLoading}>
              {executionPending ? 'Submitting…' : 'Execute'} <span aria-hidden="true">↗</span>
            </button>
          </div>
        </form>

        {settingsLoading && <p className="lookup-status" role="status">Loading investment settings…</p>}
        {settingsError && !isSettingsOpen && (
          <p className="lookup-status lookup-error" role="alert">{settingsError}</p>
        )}
        {aiModeError && <p className="lookup-status lookup-error" role="alert">{aiModeError}</p>}
        {executionError && <p className="lookup-status lookup-error" role="alert">{executionError}</p>}
        {lookupStatus && (
          <p className={lookupStatus === 'loading' ? 'lookup-status' : 'lookup-status lookup-error'} role="status">
            {lookupStatus === 'loading' ? 'Getting price…' : `Could not get price: ${lookupStatus}`}
          </p>
        )}

        {submitted && (
          <p className="confirmation" role="status">
            Buy order {submitted.status} · {submitted.symbol} · Qty {submitted.quantity} · Trigger ₹{submitted.price.toFixed(2)}
          </p>
        )}

        <div className="dashboard-grid">
          <div className="left-column">
            <section className="data-panel stock-panel" aria-labelledby="live-stock-title">
              <div className="panel-heading">
                <h2 id="live-stock-title">Live Stock</h2>
                <div className="live-stock-actions">
                  <button
                    className="refresh-button"
                    type="button"
                    aria-haspopup="dialog"
                    onClick={openSkippedStocks}
                    disabled={skipPending !== null || skipsLoading || restorePending !== null}
                  >
                    Skipped stocks
                  </button>
                  <button
                    className="refresh-button"
                    type="button"
                    onClick={() => setRefreshKey((current) => current + 1)}
                    disabled={isRefreshing}
                  >
                    {isRefreshing ? 'Refreshing…' : '↻ Refresh'}
                  </button>
                </div>
              </div>
              {visibleStocks.length > 0 ? (
                <>
                  <div className="stock-table-head" aria-hidden="true">
                    <span>STOCK</span><span>CURRENT PRICE</span><span>PERCENTAGE</span><span /><span />
                  </div>
                  <ul className="stock-list">
                    {visibleStocks.map((stock, index) => (
                      <li className="stock-row" key={stock.id ?? stock.stock ?? stock.symbol ?? index}>
                        <strong>{stock.stock ?? stock.symbol ?? stock.tradingsymbol ?? stock.ticker ?? stock.name ?? 'Stock'}</strong>
                        <strong className="stock-price">{displayStockPrice(stock)}</strong>
                        <span className="stock-percent">{displayPercentage(stock)}</span>
                        <button
                          className="stock-execute"
                          type="button"
                          onClick={() => executeStock(stock)}
                          disabled={
                            executionPending !== null ||
                            settingsLoading ||
                            !stockPriceNumber(stock) ||
                            !(stock.stock ?? stock.symbol ?? stock.tradingsymbol ?? stock.ticker) ||
                            !Number.isFinite(Number(savedTargetPercentage)) ||
                            Number(savedTargetPercentage) <= 0 ||
                            Number(savedTargetPercentage) > 100
                          }
                          aria-label={`Execute ${stock.stock ?? stock.symbol ?? 'stock'}`}
                        >
                          {executionPending === String(stock.stock ?? stock.symbol ?? stock.tradingsymbol ?? stock.ticker).toUpperCase()
                            ? 'Wait…'
                            : 'Execute'}
                        </button>
                        <button
                          className="stock-skip"
                          type="button"
                          onClick={() => skipStock(stock)}
                          disabled={skipPending !== null}
                          aria-label={`Skip ${stock.stock ?? stock.symbol ?? stock.tradingsymbol ?? stock.ticker ?? 'stock'}`}
                        >
                          {skipPending === String(stock.stock ?? stock.symbol ?? stock.tradingsymbol ?? stock.ticker ?? '').trim().toUpperCase() ? 'Saving…' : 'Skip'}
                        </button>
                      </li>
                    ))}
                  </ul>
                </>
              ) : (
                <p className="panel-empty">
                  {stocksStatus === 'loading' ? 'Loading stocks…' : 'No stocks to display.'}
                </p>
              )}
              {skipError && <p className="panel-footnote panel-error" role="alert">{skipError}</p>}
              <p className={stocksStatus === 'ready' ? 'panel-footnote' : 'panel-footnote panel-error'}>
                {stocksStatus === 'ready'
                  ? `Checked ${stocksUpdatedAt} · Execute uses saved target %`
                  : stocksStatus === 'loading'
                    ? 'Connecting to stocks API…'
                    : `Stock API error: ${stocksStatus}`}
              </p>
            </section>

            <section className="data-panel orders-panel" aria-labelledby="order-list-title">
              <div className="panel-heading">
                <h2 id="order-list-title">Order List</h2>
                <div className="panel-actions">
                  <span className="panel-count">{orders.length}</span>
                  <button
                    className="refresh-button"
                    type="button"
                    onClick={() => setOrdersRefreshKey((current) => current + 1)}
                    disabled={isOrdersRefreshing}
                  >
                    {isOrdersRefreshing ? 'Refreshing…' : '↻ Refresh'}
                  </button>
                </div>
              </div>
              {orders.length === 0 ? (
                <p className="panel-empty">
                  {ordersStatus === 'loading' ? 'Loading broker orders…' : ordersStatus === 'ready' ? 'No broker orders found.' : `Orders API error: ${ordersStatus}`}
                </p>
              ) : (
                <ul className="record-list">
                  {orders.slice().sort((a, b) => orderTimestamp(b) - orderTimestamp(a)).map((order, index) => {
                    const orderId = String(order.order_id ?? '')
                    const symbol = order.tradingsymbol ?? order.symbol ?? '—'
                    const type = String(order.transaction_type ?? '').toUpperCase()
                    const status = String(order.status ?? '').toUpperCase()
                    const supportedBuy = type === 'BUY' && order.exchange === 'NSE' &&
                      order.product === 'MIS' && Number(order.quantity) > 0 && Boolean(orderId)
                    const tracking = Boolean(trackingOrders[orderId])
                    const canTrack = tracking || (supportedBuy && status !== 'CANCELLED' && status !== 'REJECTED')
                    const timestamp = String(order.order_timestamp ?? order.exchange_timestamp ?? '')
                    const timePart = timestamp.split(/[T ]/)[1] ?? timestamp
                    const statusTone = status === 'COMPLETE' ? 'complete'
                      : status.startsWith('CANCELLED') || status.startsWith('REJECTED') ? 'failed' : 'pending'
                    return (
                      <li className="order-entry" key={order.order_id ?? index}>
                        <div className="order-details">
                          <div className="order-symbol-block" title={order.order_id ?? ''}>
                            <strong className="order-symbol">{symbol}</strong>
                          </div>
                          <small className={`order-symbol-status ${statusTone}`} title={status || 'UNKNOWN'} aria-label={`Status: ${status || 'UNKNOWN'}`} tabIndex={0}>{status.slice(0, 3) || '—'}</small>
                          <span className="order-time" title={timestamp}>{timePart?.slice(0, 5) || '—'}</span>
                          <span className="order-quantity">Qty {order.quantity ?? '—'}</span>
                          <strong className={`order-side ${type.toLowerCase()}`}>{type || '—'}</strong>
                        </div>
                        <div className="order-controls">
                          {type !== 'SELL' && (
                            <>
                              <label className="sell-percent-field">
                                <input
                                  type="number"
                                  min="0.01"
                                  max="100"
                                  step="any"
                                  value={sellPercentages[orderId] ?? '16.8'}
                                  disabled={tracking || orderActionPending === orderId}
                                  onChange={(event) => setSellPercentages((current) => ({
                                    ...current,
                                    [orderId]: event.target.value,
                                  }))}
                                  aria-label={`Sell percentage for ${symbol}`}
                                />
                              </label>
                              <button
                                className={`order-action-button ai-action ${tracking ? 'is-tracking' : ''} ${orderActionPending === orderId ? 'is-pending' : ''}`}
                                type="button"
                                onClick={() => startAiTrack(order)}
                                disabled={!canTrack || orderActionPending !== null}
                                title={tracking ? 'Stop AI tracking' : 'Start AI tracking'}
                                aria-label={tracking ? `Stop AI tracking for ${symbol}` : `Start AI tracking for ${symbol}`}
                                aria-pressed={tracking}
                              >
                                {tracking ? (
                                  <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="2" /></svg>
                                ) : (
                                  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 2 1.7 6.3L20 10l-6.3 1.7L12 18l-1.7-6.3L4 10l6.3-1.7L12 2Z" /><path d="m19 17 .7 2.3L22 20l-2.3.7L19 23l-.7-2.3L16 20l2.3-.7L19 17Z" /></svg>
                                )}
                              </button>
                              <button
                                className={`order-action-button sell-action ${orderActionPending === orderId ? 'is-pending' : ''}`}
                                type="button"
                                onClick={() => sellOrder(order)}
                                disabled={orderActionPending !== null}
                                title="Place sell order"
                                aria-label={`Sell ${symbol}`}
                              >
                                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5h14v14H5z" /><path d="m8 9 8 7m0 0V9m0 7H9" /></svg>
                              </button>
                            </>
                          )}
                          <button
                            className="order-action-button cancel-action"
                            type="button"
                            onClick={() => cancelOrder(orderId)}
                            disabled={!orderId || ['COMPLETE', 'CANCELLED', 'REJECTED'].includes(status) || orderActionPending !== null}
                            title="Cancel order"
                            aria-label={`Cancel ${symbol} order`}
                          >
                            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M10 4h4m-8 3 1 13h10l1-13M10 11v6m4-6v6" /></svg>
                          </button>
                        </div>
                      </li>
                    )
                  })}
                </ul>
              )}
              {actionOrderId && orderActionError && <p className="order-action-feedback is-error" role="alert">{orderActionError}</p>}
              {actionOrderId && orderActionMessage && <p className="order-action-feedback" role="status">{orderActionMessage}</p>}
            </section>
          </div>

          <section className="data-panel track-panel" aria-labelledby="live-track-title">
            <div className="panel-heading">
              <h2 id="live-track-title">Live Track</h2>
              <div className="panel-actions">
                <span className={`socket-status ${webSocketStatus === 'Connected' ? 'is-connected' : ''}`}>
                  <span aria-hidden="true" />{webSocketStatus}
                </span>
                <button
                  className="clear-button"
                  type="button"
                  onClick={() => setBackendLogs([])}
                  disabled={backendLogs.length === 0}
                  aria-label="Clear Live Track logs"
                >
                  Clear
                </button>
              </div>
            </div>
            {backendLogs.length === 0 ? (
              <p className="panel-empty">Waiting for backend logs…</p>
            ) : (
              <div className="console-output" role="log" aria-label="Backend logs" ref={liveTrackRef}>
                {backendLogs.map((item) => (
                  <div className="console-line" key={item.id}>
                    <time className="console-time">{item.time}</time>
                    <span>{item.text}</span>
                  </div>
                ))}
              </div>
            )}
            <p className="panel-footnote">Backend output from /ws.</p>
          </section>
        </div>
      </section>
      <dialog ref={skippedDialog} className="settings-dialog skipped-stock-dialog" aria-labelledby="skipped-stocks-title">
        <div className="settings-heading">
          <h2 id="skipped-stocks-title">Skipped stocks</h2>
          <button type="button" className="settings-close" onClick={() => skippedDialog.current.close()} aria-label="Close skipped stocks">×</button>
        </div>
        {skipsLoading ? (
          <p className="panel-empty" role="status">Loading skipped stocks…</p>
        ) : skippedStocks.length > 0 ? (
          <ul className="skipped-stock-list">
            {skippedStocks.map((stockKey) => (
              <li key={stockKey}>
                <strong>{stockKey}</strong>
                <button
                  className="refresh-button"
                  type="button"
                  disabled={restorePending !== null}
                  onClick={() => restoreStock(stockKey)}
                  aria-label={`Restore ${stockKey}`}
                >
                  {restorePending === stockKey ? 'Restoring…' : 'Restore'}
                </button>
              </li>
            ))}
          </ul>
        ) : !restoreError && <p className="panel-empty">No skipped stocks.</p>}
        {restoreError && <p className="settings-error" role="alert">{restoreError}</p>}
      </dialog>
      {isSettingsOpen && (
        <div className="settings-backdrop" onMouseDown={(event) => {
          if (event.target === event.currentTarget) setIsSettingsOpen(false)
        }}>
          <div className="settings-dialog" role="dialog" aria-modal="true" aria-labelledby="settings-title">
            <div className="settings-heading">
              <h2 id="settings-title">Settings</h2>
              <button type="button" className="settings-close" onClick={() => setIsSettingsOpen(false)} aria-label="Close settings">×</button>
            </div>
            <form onSubmit={saveSettings}>
              <label className="settings-field">
                <span>Target percentage</span>
                <input
                  type="number"
                  min="0.01"
                  max="100"
                  step="any"
                  required
                  autoFocus
                  value={settingsDraft.percentage}
                  onChange={(event) => setSettingsDraft((current) => ({ ...current, percentage: event.target.value }))}
                />
              </label>
              <label className="settings-field">
                <span>Investment value (₹)</span>
                <input
                  type="number"
                  min="0.01"
                  step="any"
                  placeholder="Enter amount"
                  required
                  value={settingsDraft.investment}
                  onChange={(event) => setSettingsDraft((current) => ({ ...current, investment: event.target.value }))}
                />
              </label>
              <p className="settings-help">Investment estimates whole-share quantity for new orders.</p>
              <label className="settings-toggle">
                <input
                  type="checkbox"
                  checked={settingsDraft.run18Percent}
                  onChange={(event) => setSettingsDraft((current) => ({ ...current, run18Percent: event.target.checked }))}
                />
                Run 18% follow-up after a completed sell
              </label>
              {settingsError && <p className="settings-error" role="alert">{settingsError}</p>}
              <button className="settings-save" type="submit" disabled={settingsLoading || settingsSaving}>
                {settingsSaving ? 'Saving…' : 'Save settings'}
              </button>
            </form>
          </div>
        </div>
      )}
    </main>
  )
}

export default App

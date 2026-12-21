import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, ChevronRight, ExternalLink } from 'lucide-react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { ApiClientError } from '@/api/client'
import { formatMoney, salesApi } from '@/api/endpoints/sales'
import { MobileListSkeleton } from '@/components/mobile/loading-skeletons'
import { MobileError, mobileButton } from '@/components/mobile/mobile-shared'
import { Badge } from '@/components/ui'

const ordersPath = '/m/orders'
const panel = 'rounded-xl border border-border bg-surface p-4'

function positiveInteger(value: string | null) {
  if (!value || !/^\d+$/.test(value)) return null
  const number = Number(value)
  return Number.isSafeInteger(number) && number > 0 ? number : null
}

function listSearch(page: number) {
  return page > 1 ? `?page=${page}` : ''
}

function statusLabel(status: string) {
  const words = status.replace(/_/g, ' ')
  return words.charAt(0).toUpperCase() + words.slice(1)
}

function trackingLink(value: string | null) {
  if (!value) return null
  try {
    const url = new URL(value)
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null
  } catch {
    return null
  }
}

const queryOptions = {
  refetchOnWindowFocus: true,
  retry: (failureCount: number, error: Error) =>
    failureCount < 1 && !(error instanceof ApiClientError && error.status < 500),
  meta: { silent: true },
}

function OrderMessage({ children, alert = false }: { children: string; alert?: boolean }) {
  return (
    <p className={`${panel} text-sm text-text-secondary`} role={alert ? 'alert' : 'status'}>
      {children}
    </p>
  )
}

function OrdersList({ page }: { page: number }) {
  const query = useQuery({
    ...queryOptions,
    queryKey: ['orders', 'mobile', page],
    queryFn: () => salesApi.listOrders({ page }),
  })

  if (query.error instanceof ApiClientError && query.error.status === 403) {
    return <OrderMessage alert>You don’t have access to orders in this workspace.</OrderMessage>
  }
  if (query.isPending) {
    return query.isPaused ? (
      <OrderMessage>Reconnect to load orders.</OrderMessage>
    ) : (
      <MobileListSkeleton label="Loading orders" />
    )
  }
  if (query.isError || !query.data) {
    return <MobileError message="Could not load orders." retry={() => void query.refetch()} />
  }

  const { data: orders, pages } = query.data
  return (
    <div className="space-y-3">
      {orders.length ? (
        <ul
          role="list"
          className="divide-y divide-border-subtle rounded-xl border border-border bg-surface"
        >
          {orders.map((order) => (
            <li key={order.id}>
              <Link
                to={{ pathname: `${ordersPath}/${order.id}`, search: listSearch(page) }}
                className="flex min-h-16 items-center gap-3 rounded-xl px-3 py-3 active:bg-surface-raised focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="truncate font-semibold">{order.orderNumber}</span>
                    <span className="shrink-0 text-right text-sm font-semibold tabular-nums">
                      {formatMoney(order.total, order.currency)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-sm text-text-secondary">
                      {order.customerName}
                    </span>
                    <span className="shrink-0 text-right">
                      <Badge className="h-auto min-h-5 py-0.5">{statusLabel(order.status)}</Badge>
                    </span>
                  </div>
                </div>
                <ChevronRight className="size-4 shrink-0 text-text-secondary" aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <OrderMessage>
          {page > pages ? 'There are no orders on this page.' : 'No orders to show.'}
        </OrderMessage>
      )}
      {page > pages ? (
        <Link className={mobileButton} to={ordersPath}>
          Back to the first page
        </Link>
      ) : (
        pages > 1 && (
          <nav
            aria-label="Orders pages"
            className="grid grid-cols-[1fr_auto_1fr] items-center gap-2"
          >
            {page > 1 && (
              <Link
                className={`${mobileButton} col-start-1 justify-self-start`}
                to={listSearch(page - 1) || ordersPath}
              >
                Previous
              </Link>
            )}
            <p className="col-start-2 text-center text-sm text-text-secondary">
              Page {page} of {pages}
            </p>
            {page < pages && (
              <Link
                className={`${mobileButton} col-start-3 justify-self-end`}
                to={listSearch(page + 1)}
              >
                Next
              </Link>
            )}
          </nav>
        )
      )}
    </div>
  )
}

function OrderDetail({ id }: { id: number }) {
  const query = useQuery({
    ...queryOptions,
    queryKey: ['order', id, 'mobile'],
    queryFn: () => salesApi.getOrder(id),
  })

  if (query.error instanceof ApiClientError) {
    if (query.error.status === 404) return <OrderMessage alert>Order not found.</OrderMessage>
    if (query.error.status === 403)
      return <OrderMessage alert>You don’t have access to this order.</OrderMessage>
  }
  if (query.isPending) {
    return query.isPaused ? (
      <OrderMessage>Reconnect to load the order.</OrderMessage>
    ) : (
      <MobileListSkeleton label="Loading order details" />
    )
  }
  if (query.isError || !query.data) {
    return <MobileError message="Could not load the order." retry={() => void query.refetch()} />
  }

  const order = query.data
  return (
    <div className="space-y-3 wrap-anywhere">
      <section aria-labelledby="mobile-order-number" className={panel}>
        <h2 id="mobile-order-number" className="text-lg font-semibold">
          {order.orderNumber}
        </h2>
        <p className="mt-1 text-sm text-text-secondary">{order.customerName}</p>
        <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
          <div>
            <dt className="text-text-secondary">Status</dt>
            <dd className="mt-1">
              <Badge className="h-auto min-h-5 py-0.5">{statusLabel(order.status)}</Badge>
            </dd>
          </div>
          <div>
            <dt className="text-text-secondary">Order total</dt>
            <dd className="mt-1 font-semibold tabular-nums">
              {formatMoney(order.total, order.currency)}
            </dd>
          </div>
        </dl>
      </section>
      <section aria-labelledby="mobile-invoices" className={panel}>
        <h2 id="mobile-invoices" className="font-semibold">
          Invoices
        </h2>
        {order.invoices.length ? (
          <ul role="list" className="mt-2 divide-y divide-border-subtle text-sm">
            {order.invoices.map((invoice) => (
              <li key={invoice.id} className="grid grid-cols-2 gap-3 py-2">
                <div>
                  <p className="font-medium">{invoice.number}</p>
                  <p className="text-text-secondary">{statusLabel(invoice.status)}</p>
                </div>
                <p className="text-right font-medium tabular-nums">
                  {formatMoney(invoice.total, invoice.currency)}
                </p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-sm text-text-secondary">No invoices yet.</p>
        )}
      </section>
      <section aria-labelledby="mobile-shipments" className={panel}>
        <h2 id="mobile-shipments" className="font-semibold">
          Shipments
        </h2>
        {order.shipments.length ? (
          <ul role="list" className="mt-2 divide-y divide-border-subtle text-sm">
            {order.shipments.map((shipment) => {
              const url = trackingLink(shipment.trackingUrl)
              return (
                <li key={shipment.id} className="space-y-1 py-2">
                  <p className="font-medium">
                    {shipment.carrier ? statusLabel(shipment.carrier) : 'Shipment'}
                  </p>
                  <p className="text-text-secondary">{statusLabel(shipment.status)}</p>
                  {shipment.trackingNumber && <p>Tracking number {shipment.trackingNumber}</p>}
                  {url ? (
                    <a
                      className={`${mobileButton} max-w-full text-accent`}
                      href={url}
                      target="_blank"
                      rel="noreferrer"
                    >
                      <ExternalLink className="size-4 shrink-0" aria-hidden="true" />
                      Track shipment (opens in a new tab)
                    </a>
                  ) : (
                    !shipment.trackingNumber && (
                      <p className="text-text-secondary">Tracking isn’t available yet.</p>
                    )
                  )}
                </li>
              )
            })}
          </ul>
        ) : (
          <p className="mt-2 text-sm text-text-secondary">No shipments yet.</p>
        )}
      </section>
    </div>
  )
}

export default function MobileOrdersPage() {
  const { orderId } = useParams()
  const [params] = useSearchParams()
  const page = positiveInteger(params.get('page')) ?? 1
  if (orderId === undefined) return <OrdersList page={page} />

  const id = positiveInteger(orderId)
  return (
    <div className="space-y-3">
      <Link className={mobileButton} to={{ pathname: ordersPath, search: listSearch(page) }}>
        <ArrowLeft className="size-4" aria-hidden="true" />
        Back to orders
      </Link>
      {id === null ? <OrderMessage alert>Order not found.</OrderMessage> : <OrderDetail id={id} />}
    </div>
  )
}

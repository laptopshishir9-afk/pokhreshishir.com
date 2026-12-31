import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import {
  AlertCircle,
  ClipboardList,
  Eye,
  Mail,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import type { OrderRecord } from '../../types';
import {
  deleteOrder,
  fetchAdminOrder,
  fetchAdminOrdersPage,
  updateOrderStatus,
} from '../../utils/portfolioFirestore';
import {
  ORDER_STATUSES,
  ORDER_STATUS_LABELS,
  formatOrderTimestamp,
  mergeUniqueOrders,
} from '../../utils/orderValidation';

const ORDERS_PAGE_SIZE = 10;

const STATUS_BADGE_CLASSES: Record<OrderRecord['status'], string> = {
  pending: 'bg-amber-400/20 text-amber-300 border-amber-400/40',
  accepted: 'bg-sky-500/20 text-sky-300 border-sky-400/40',
  in_progress: 'bg-blue-500/20 text-blue-300 border-blue-400/40',
  completed: 'bg-emerald-500/20 text-emerald-300 border-emerald-400/40',
  cancelled: 'bg-rose-500/20 text-rose-300 border-rose-400/40',
};

export const OrdersManager: React.FC = () => {
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [lastCursor, setLastCursor] = useState<QueryDocumentSnapshot<DocumentData> | null>(
    null
  );
  const [hasMore, setHasMore] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<'all' | OrderRecord['status']>('all');
  const [pendingActions, setPendingActions] = useState<
    Record<string, 'status' | 'delete'>
  >({});
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [selectedOrder, setSelectedOrder] = useState<OrderRecord | null>(null);
  const [isDetailLoading, setIsDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  const mountedRef = useRef(true);
  const pendingIdsRef = useRef<Set<string>>(new Set());
  const loadMoreBusyRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const loadFirstPage = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const page = await fetchAdminOrdersPage({ pageSize: ORDERS_PAGE_SIZE });
      if (!mountedRef.current) return;
      setOrders(page.items);
      setLastCursor(page.lastCursor);
      setHasMore(page.hasMore);
    } catch (err) {
      if (!mountedRef.current) return;
      setError(
        err instanceof Error ? err.message : 'Unable to load orders from Cloud Firestore.'
      );
    } finally {
      if (mountedRef.current) {
        setIsLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    void loadFirstPage();
  }, [loadFirstPage]);

  const handleLoadMore = async () => {
    if (!hasMore || !lastCursor || loadMoreBusyRef.current || isLoading) return;
    loadMoreBusyRef.current = true;
    setIsLoadingMore(true);
    setError(null);
    try {
      const page = await fetchAdminOrdersPage({
        pageSize: ORDERS_PAGE_SIZE,
        cursor: lastCursor,
      });
      if (!mountedRef.current) return;
      setOrders((prev) => mergeUniqueOrders(prev, page.items));
      setLastCursor(page.lastCursor);
      setHasMore(page.hasMore);
    } catch (err) {
      if (!mountedRef.current) return;
      setError(err instanceof Error ? err.message : 'Unable to load more orders.');
    } finally {
      loadMoreBusyRef.current = false;
      if (mountedRef.current) {
        setIsLoadingMore(false);
      }
    }
  };

  const handleViewOrder = async (order: OrderRecord) => {
    setSelectedOrder(order);
    setDetailError(null);
    setIsDetailLoading(true);
    try {
      const fresh = await fetchAdminOrder(order.id);
      if (!mountedRef.current) return;
      if (fresh) {
        setSelectedOrder(fresh);
        setOrders((prev) => prev.map((item) => (item.id === fresh.id ? fresh : item)));
      } else {
        setDetailError('This order may have been deleted from Firestore.');
      }
    } catch (err) {
      if (!mountedRef.current) return;
      setDetailError(
        err instanceof Error ? err.message : 'Could not refresh order details.'
      );
    } finally {
      if (mountedRef.current) {
        setIsDetailLoading(false);
      }
    }
  };

  const handleStatusChange = async (orderId: string, nextStatus: OrderRecord['status']) => {
    if (pendingIdsRef.current.has(orderId)) return;
    const current = orders.find((o) => o.id === orderId);
    if (!current || current.status === nextStatus) return;

    pendingIdsRef.current.add(orderId);
    setPendingActions((prev) => ({ ...prev, [orderId]: 'status' }));
    setError(null);
    setDetailError(null);

    try {
      await updateOrderStatus(orderId, nextStatus);
      if (!mountedRef.current) return;
      const updatedAt = new Date();
      setOrders((prev) =>
        prev.map((item) =>
          item.id === orderId ? { ...item, status: nextStatus, updatedAt } : item
        )
      );
      setSelectedOrder((prev) =>
        prev && prev.id === orderId ? { ...prev, status: nextStatus, updatedAt } : prev
      );
    } catch (err) {
      if (!mountedRef.current) return;
      const message =
        err instanceof Error ? err.message : 'Failed to update order status.';
      setError(message);
      if (selectedOrder?.id === orderId) {
        setDetailError(message);
      }
    } finally {
      pendingIdsRef.current.delete(orderId);
      if (mountedRef.current) {
        setPendingActions((prev) => {
          const next = { ...prev };
          delete next[orderId];
          return next;
        });
      }
    }
  };

  const handleConfirmDelete = async (orderId: string) => {
    if (pendingIdsRef.current.has(orderId)) return;
    pendingIdsRef.current.add(orderId);
    setPendingActions((prev) => ({ ...prev, [orderId]: 'delete' }));
    setError(null);
    setDetailError(null);

    try {
      await deleteOrder(orderId);
      if (!mountedRef.current) return;
      setOrders((prev) => prev.filter((item) => item.id !== orderId));
      setConfirmDeleteId(null);
      setSelectedOrder((prev) => (prev && prev.id === orderId ? null : prev));
    } catch (err) {
      if (!mountedRef.current) return;
      const message = err instanceof Error ? err.message : 'Failed to delete order.';
      setError(message);
      if (selectedOrder?.id === orderId) {
        setDetailError(message);
      }
    } finally {
      pendingIdsRef.current.delete(orderId);
      if (mountedRef.current) {
        setPendingActions((prev) => {
          const next = { ...prev };
          delete next[orderId];
          return next;
        });
      }
    }
  };

  const visibleOrders =
    statusFilter === 'all' ? orders : orders.filter((o) => o.status === statusFilter);

  return (
    <div className="space-y-4">
      {/* Header / Filter Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-2">
        <div>
          <h4 className="font-bold text-sm text-white flex items-center gap-2">
            <ClipboardList className="w-4 h-4 text-amber-400" />
            <span>Service Orders</span>
          </h4>
          <p className="text-xs text-slate-400 mt-0.5">
            {isLoading
              ? 'Loading orders...'
              : `Showing ${visibleOrders.length} of ${orders.length} loaded order${orders.length === 1 ? '' : 's'}${hasMore ? ' (more available)' : ''}.`}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <select
            aria-label="Filter orders by status"
            value={statusFilter}
            onChange={(e) =>
              setStatusFilter(e.target.value as 'all' | OrderRecord['status'])
            }
            className="px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-700 text-xs font-semibold text-slate-200 focus:outline-none focus:ring-2 focus:ring-amber-400/60"
          >
            <option value="all">All Statuses</option>
            {ORDER_STATUSES.map((st) => (
              <option key={st} value={st}>
                {ORDER_STATUS_LABELS[st]}
              </option>
            ))}
          </select>

          <button
            type="button"
            disabled={isLoading || isLoadingMore}
            onClick={() => void loadFirstPage()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-700 disabled:opacity-50 border border-slate-700 text-xs font-bold text-amber-300 transition-colors cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Error Banner */}
      {error && (
        <div className="p-3 rounded-xl bg-rose-950 border border-rose-800 text-rose-200 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => void loadFirstPage()}
            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-amber-300 font-bold transition-colors cursor-pointer shrink-0"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Retry</span>
          </button>
        </div>
      )}

      {/* Main Content States */}
      {isLoading ? (
        <div className="p-12 text-center rounded-2xl bg-slate-900/70 border border-slate-700/60">
          <RefreshCw className="w-8 h-8 text-amber-400 animate-spin mx-auto mb-3" />
          <h4 className="text-white font-bold text-sm">Loading service orders...</h4>
          <p className="text-xs text-slate-400 mt-1 max-w-sm mx-auto">
            Fetching submitted orders from Cloud Firestore.
          </p>
        </div>
      ) : error && orders.length === 0 ? (
        <div className="p-12 text-center rounded-2xl bg-slate-900/70 border border-rose-800/60">
          <AlertCircle className="w-10 h-10 text-rose-400 mx-auto mb-3" />
          <h4 className="text-white font-bold text-sm">Could not load orders</h4>
          <p className="text-xs text-slate-400 mt-1 max-w-sm mx-auto mb-4">{error}</p>
          <button
            type="button"
            onClick={() => void loadFirstPage()}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-blue-950 text-xs font-extrabold transition-colors cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Try Again</span>
          </button>
        </div>
      ) : visibleOrders.length === 0 ? (
        <div className="p-12 text-center rounded-2xl bg-slate-900/70 border border-slate-700/60">
          <ClipboardList className="w-10 h-10 text-slate-500 mx-auto mb-3" />
          <h4 className="text-white font-bold text-sm">
            {orders.length === 0 ? 'No service orders yet' : 'No orders match this status'}
          </h4>
          <p className="text-xs text-slate-400 mt-1 max-w-sm mx-auto">
            {orders.length === 0
              ? 'When visitors place an order on an active service card, it will appear here.'
              : 'Change the status filter above or load more orders to view others.'}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {visibleOrders.map((order) => {
            const pendingAction = pendingActions[order.id];
            const isPending = Boolean(pendingAction);
            const isConfirmingDelete = confirmDeleteId === order.id;

            return (
              <div
                key={order.id}
                className={`p-5 rounded-2xl border transition-all ${
                  order.status === 'pending'
                    ? 'bg-slate-900 border-amber-400/60 shadow-md'
                    : 'bg-slate-900/70 border-slate-700/70'
                }`}
              >
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 pb-3 border-b border-slate-800">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-extrabold text-sm text-amber-300">
                        {order.clientName}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full border text-[10px] font-bold ${STATUS_BADGE_CLASSES[order.status]}`}
                      >
                        {ORDER_STATUS_LABELS[order.status]}
                      </span>
                    </div>
                    <p className="text-xs text-slate-400 break-all">{order.clientEmail}</p>
                    <p className="text-xs text-sky-300 font-semibold">
                      {order.serviceTitle}
                      {order.budgetLabel ? ` • ${order.budgetLabel}` : ''}
                    </p>
                  </div>

                  <div className="flex flex-col sm:items-end gap-2 shrink-0">
                    <span className="text-[11px] text-slate-500">
                      {formatOrderTimestamp(order.createdAt)}
                    </span>

                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        aria-label={`Update status for order ${order.id}`}
                        disabled={isPending}
                        value={order.status}
                        onChange={(e) =>
                          void handleStatusChange(
                            order.id,
                            e.target.value as OrderRecord['status']
                          )
                        }
                        className="px-2.5 py-1.5 rounded-lg bg-slate-800 border border-slate-700 text-[11px] font-bold text-slate-200 focus:outline-none focus:ring-2 focus:ring-amber-400/60 disabled:opacity-50"
                      >
                        {ORDER_STATUSES.map((st) => (
                          <option key={st} value={st}>
                            {ORDER_STATUS_LABELS[st]}
                          </option>
                        ))}
                      </select>

                      <button
                        type="button"
                        disabled={isPending}
                        onClick={() => void handleViewOrder(order)}
                        title="View order details"
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-sky-300 text-[11px] font-bold transition-colors cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>View</span>
                      </button>

                      {isConfirmingDelete ? (
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            disabled={isPending}
                            onClick={() => void handleConfirmDelete(order.id)}
                            className="px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white text-[11px] font-bold cursor-pointer"
                          >
                            {pendingAction === 'delete' ? 'Deleting...' : 'Confirm'}
                          </button>
                          <button
                            type="button"
                            disabled={isPending}
                            onClick={() => setConfirmDeleteId(null)}
                            className="px-2 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-[11px] font-bold cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={isPending}
                          onClick={() => setConfirmDeleteId(order.id)}
                          title="Delete order"
                          className="p-1.5 rounded-lg bg-slate-800 hover:bg-rose-950 disabled:opacity-50 text-slate-400 hover:text-rose-400 transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                <p className="text-xs text-slate-300 mt-3 line-clamp-2 whitespace-pre-line">
                  {order.details}
                </p>
              </div>
            );
          })}
        </div>
      )}

      {/* Pagination */}
      {!isLoading && hasMore && (
        <div className="pt-2 flex justify-center">
          <button
            type="button"
            disabled={isLoadingMore}
            onClick={() => void handleLoadMore()}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-700 disabled:opacity-60 border border-slate-700 text-amber-300 text-xs font-bold transition-colors cursor-pointer"
          >
            {isLoadingMore && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
            <span>{isLoadingMore ? 'Loading more...' : 'Load More Orders'}</span>
          </button>
        </div>
      )}

      {/* Order Detail Modal */}
      {selectedOrder && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-xs overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-labelledby="admin-order-detail-title"
          onClick={(e) => {
            if (e.target === e.currentTarget && !pendingActions[selectedOrder.id]) {
              setSelectedOrder(null);
            }
          }}
        >
          <div className="relative w-full max-w-xl rounded-3xl bg-slate-900 border border-amber-400/50 p-6 sm:p-7 shadow-2xl space-y-5 my-auto max-h-[90vh] overflow-y-auto">
            <button
              type="button"
              onClick={() => setSelectedOrder(null)}
              disabled={Boolean(pendingActions[selectedOrder.id])}
              aria-label="Close order details"
              className="absolute top-4 right-4 p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="pr-8">
              <div className="flex flex-wrap items-center gap-2">
                <h4
                  id="admin-order-detail-title"
                  className="font-display font-extrabold text-lg text-white"
                >
                  Order Details
                </h4>
                <span
                  className={`px-2 py-0.5 rounded-full border text-[10px] font-bold ${STATUS_BADGE_CLASSES[selectedOrder.status]}`}
                >
                  {ORDER_STATUS_LABELS[selectedOrder.status]}
                </span>
                {isDetailLoading && (
                  <RefreshCw className="w-3.5 h-3.5 text-amber-400 animate-spin" />
                )}
              </div>
              <p className="text-[11px] font-mono text-slate-400 mt-1 break-all">
                ID: {selectedOrder.id}
              </p>
            </div>

            {detailError && (
              <div className="p-3 rounded-xl bg-rose-950 border border-rose-800 text-rose-200 text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
                <span>{detailError}</span>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="p-3 rounded-xl bg-slate-950/70 border border-slate-800">
                <span className="text-[10px] font-bold uppercase text-slate-500 block">
                  Customer
                </span>
                <span className="font-bold text-amber-300 mt-0.5 block">
                  {selectedOrder.clientName}
                </span>
                <a
                  href={`mailto:${encodeURIComponent(selectedOrder.clientEmail)}?subject=${encodeURIComponent(`Re: Your service order (${selectedOrder.serviceTitle})`)}`}
                  className="inline-flex items-center gap-1 text-sky-300 hover:text-sky-200 mt-1 break-all"
                >
                  <Mail className="w-3 h-3 shrink-0" />
                  <span>{selectedOrder.clientEmail}</span>
                </a>
              </div>

              <div className="p-3 rounded-xl bg-slate-950/70 border border-slate-800">
                <span className="text-[10px] font-bold uppercase text-slate-500 block">
                  Service & Price
                </span>
                <span className="font-bold text-white mt-0.5 block">
                  {selectedOrder.serviceTitle}
                </span>
                <span className="text-amber-300 font-semibold block mt-0.5">
                  {selectedOrder.budgetLabel || 'Not specified'}
                </span>
                <span className="text-[10px] font-mono text-slate-500 block mt-0.5 break-all">
                  serviceId: {selectedOrder.serviceId}
                </span>
              </div>

              <div className="p-3 rounded-xl bg-slate-950/70 border border-slate-800">
                <span className="text-[10px] font-bold uppercase text-slate-500 block">
                  Created
                </span>
                <span className="text-slate-200 mt-0.5 block">
                  {formatOrderTimestamp(selectedOrder.createdAt)}
                </span>
              </div>

              <div className="p-3 rounded-xl bg-slate-950/70 border border-slate-800">
                <span className="text-[10px] font-bold uppercase text-slate-500 block">
                  Last Updated
                </span>
                <span className="text-slate-200 mt-0.5 block">
                  {formatOrderTimestamp(selectedOrder.updatedAt)}
                </span>
              </div>
            </div>

            <div className="p-4 rounded-xl bg-slate-950/70 border border-slate-800">
              <span className="text-[10px] font-bold uppercase text-slate-500 block mb-1.5">
                Requirements / Details
              </span>
              <p className="text-xs text-slate-200 leading-relaxed whitespace-pre-line">
                {selectedOrder.details}
              </p>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-slate-800">
              <div className="flex items-center gap-2">
                <label
                  htmlFor="detail-order-status"
                  className="text-xs font-bold text-slate-300"
                >
                  Status:
                </label>
                <select
                  id="detail-order-status"
                  disabled={Boolean(pendingActions[selectedOrder.id])}
                  value={selectedOrder.status}
                  onChange={(e) =>
                    void handleStatusChange(
                      selectedOrder.id,
                      e.target.value as OrderRecord['status']
                    )
                  }
                  className="px-3 py-1.5 rounded-lg bg-slate-800 border border-slate-700 text-xs font-bold text-white focus:outline-none focus:ring-2 focus:ring-amber-400/60"
                >
                  {ORDER_STATUSES.map((st) => (
                    <option key={st} value={st}>
                      {ORDER_STATUS_LABELS[st]}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center gap-2 justify-end">
                {confirmDeleteId === selectedOrder.id ? (
                  <>
                    <button
                      type="button"
                      disabled={Boolean(pendingActions[selectedOrder.id])}
                      onClick={() => void handleConfirmDelete(selectedOrder.id)}
                      className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
                    >
                      {pendingActions[selectedOrder.id] === 'delete'
                        ? 'Deleting...'
                        : 'Confirm Delete'}
                    </button>
                    <button
                      type="button"
                      disabled={Boolean(pendingActions[selectedOrder.id])}
                      onClick={() => setConfirmDeleteId(null)}
                      className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-bold cursor-pointer"
                    >
                      Cancel
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    disabled={Boolean(pendingActions[selectedOrder.id])}
                    onClick={() => setConfirmDeleteId(selectedOrder.id)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-rose-950 border border-slate-700 text-rose-300 text-xs font-bold cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setSelectedOrder(null)}
                  className="px-4 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

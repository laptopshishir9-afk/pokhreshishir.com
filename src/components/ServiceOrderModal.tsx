import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  AlertCircle,
  Briefcase,
  CheckCircle2,
  Clock,
  RefreshCw,
  Send,
  X,
} from 'lucide-react';
import type { ServiceRecord } from '../types';
import { submitServiceOrder } from '../utils/portfolioFirestore';
import {
  ORDER_FIELD_LIMITS,
  validateOrderFormInput,
  type OrderValidationErrors,
} from '../utils/orderValidation';

interface ServiceOrderModalProps {
  isOpen: boolean;
  activeServices: ServiceRecord[];
  initialServiceId: string | null;
  onClose: () => void;
  onServiceMismatch?: () => Promise<void> | void;
}

export const ServiceOrderModal: React.FC<ServiceOrderModalProps> = ({
  isOpen,
  activeServices,
  initialServiceId,
  onClose,
  onServiceMismatch,
}) => {
  const [selectedServiceId, setSelectedServiceId] = useState<string>('');
  const [clientName, setClientName] = useState('');
  const [clientEmail, setClientEmail] = useState('');
  const [details, setDetails] = useState('');
  const [fieldErrors, setFieldErrors] = useState<OrderValidationErrors>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submittedOrder, setSubmittedOrder] = useState<{
    id: string;
    serviceTitle: string;
    budgetLabel: string;
    clientName: string;
  } | null>(null);

  const submittingRef = useRef(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const preferred =
      activeServices.find((s) => s.id === initialServiceId && s.active === true) ||
      activeServices.find((s) => s.active === true);
    setSelectedServiceId(preferred?.id || '');
    setFieldErrors({});
    setSubmitError(null);
    setSubmittedOrder(null);
  }, [isOpen, initialServiceId, activeServices]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submittingRef.current) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  const selectedService = useMemo(
    () => activeServices.find((s) => s.id === selectedServiceId && s.active === true) || null,
    [activeServices, selectedServiceId]
  );

  const handleClose = () => {
    if (submittingRef.current) return;
    onClose();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingRef.current || isSubmitting) return;

    setSubmitError(null);
    const validation = validateOrderFormInput(
      { clientName, clientEmail, details },
      selectedService
    );

    if (!validation.valid) {
      setFieldErrors(validation.errors);
      return;
    }

    setFieldErrors({});
    submittingRef.current = true;
    setIsSubmitting(true);

    try {
      const orderId = await submitServiceOrder(validation.normalized);
      if (!mountedRef.current) return;
      setSubmittedOrder({
        id: orderId,
        serviceTitle: validation.normalized.serviceTitle,
        budgetLabel: validation.normalized.budgetLabel,
        clientName: validation.normalized.clientName,
      });
      setClientName('');
      setClientEmail('');
      setDetails('');
    } catch (err) {
      if (!mountedRef.current) return;
      const message =
        err instanceof Error
          ? err.message
          : 'Could not submit your order right now. Please try again.';
      setSubmitError(message);

      // Refresh public services if the service was changed, priced differently, or deactivated.
      if (
        onServiceMismatch &&
        /does not match|no longer active|does not exist|unavailable/i.test(message)
      ) {
        void onServiceMismatch();
      }
    } finally {
      submittingRef.current = false;
      if (mountedRef.current) {
        setIsSubmitting(false);
      }
    }
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-blue-950/45 backdrop-blur-xs overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-labelledby="service-order-modal-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) handleClose();
          }}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={{ duration: 0.2 }}
            className="relative w-full max-w-lg rounded-3xl bg-white border-2 border-amber-300 p-6 sm:p-8 shadow-2xl my-auto max-h-[90vh] overflow-y-auto"
          >
            <button
              type="button"
              onClick={handleClose}
              disabled={isSubmitting}
              className="absolute top-4 right-4 p-1.5 rounded-lg text-slate-500 hover:text-blue-950 hover:bg-sky-50 disabled:opacity-40 cursor-pointer"
              aria-label="Close order form"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="flex items-center gap-2.5 mb-4 pr-8">
              <div className="w-10 h-10 rounded-xl bg-amber-50 border border-amber-300 flex items-center justify-center text-blue-700 shrink-0">
                <Briefcase className="w-5 h-5" />
              </div>
              <div>
                <h3
                  id="service-order-modal-title"
                  className="font-display font-extrabold text-xl text-blue-950 leading-tight"
                >
                  Order a Service
                </h3>
                <p className="text-xs text-slate-600">
                  Submit your requirements securely. Status updates are handled directly by the owner.
                </p>
              </div>
            </div>

            {submittedOrder ? (
              <div className="p-6 rounded-2xl bg-amber-50 border-2 border-amber-300 text-center space-y-3">
                <CheckCircle2 className="w-10 h-10 text-amber-600 mx-auto" />
                <h4 className="font-display font-extrabold text-lg text-amber-950">
                  Order Request Received!
                </h4>
                <p className="text-xs text-slate-700 leading-relaxed">
                  Thank you, <strong>{submittedOrder.clientName}</strong>. Your order for{' '}
                  <strong>{submittedOrder.serviceTitle}</strong> (
                  <strong>{submittedOrder.budgetLabel}</strong>) has been submitted with status{' '}
                  <strong>Pending</strong>.
                </p>
                <div className="inline-block px-3 py-1.5 rounded-xl bg-white border border-amber-200 text-[11px] font-mono font-bold text-blue-950">
                  Reference ID: {submittedOrder.id}
                </div>
                <div className="pt-2">
                  <button
                    type="button"
                    onClick={handleClose}
                    className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs transition-colors shadow-xs cursor-pointer"
                  >
                    Done
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleSubmit} noValidate className="space-y-4">
                {/* Selected Service Selector */}
                <div>
                  <label
                    htmlFor="order-service"
                    className="block text-xs font-bold text-blue-950 mb-1.5"
                  >
                    Selected Service *
                  </label>
                  <select
                    id="order-service"
                    value={selectedServiceId}
                    disabled={isSubmitting || activeServices.length === 0}
                    onChange={(e) => {
                      setSelectedServiceId(e.target.value);
                      setFieldErrors((prev) => ({ ...prev, service: undefined }));
                      setSubmitError(null);
                    }}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-sky-50/50 border border-sky-200 text-slate-900 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 focus:bg-white focus:border-amber-300"
                  >
                    {activeServices.length === 0 && (
                      <option value="">No active services available</option>
                    )}
                    {activeServices.map((svc) => (
                      <option key={svc.id} value={svc.id}>
                        {svc.title} — {svc.priceLabel}
                        {svc.currency ? ` (${svc.currency})` : ''}
                      </option>
                    ))}
                  </select>
                  {fieldErrors.service && (
                    <p className="mt-1 text-[11px] font-semibold text-rose-600">
                      {fieldErrors.service}
                    </p>
                  )}
                </div>

                {/* Canonical Read-Only Service & Price Summary */}
                {selectedService && (
                  <div className="p-3.5 rounded-2xl bg-sky-50/80 border border-sky-200 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="text-[10px] font-extrabold uppercase tracking-wider text-blue-700 block">
                        Canonical Package Price
                      </span>
                      <span className="text-sm font-extrabold text-blue-950">
                        {selectedService.title}
                      </span>
                    </div>
                    <div className="text-right">
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-100 border border-amber-300 text-amber-950 text-xs font-extrabold">
                        {selectedService.priceLabel}
                        {selectedService.currency && (
                          <span className="text-amber-800 font-bold">
                            ({selectedService.currency})
                          </span>
                        )}
                      </span>
                      {selectedService.deliveryTime && (
                        <span className="flex items-center justify-end gap-1 text-[11px] text-slate-600 font-semibold mt-1">
                          <Clock className="w-3 h-3 text-blue-600" />
                          <span>{selectedService.deliveryTime}</span>
                        </span>
                      )}
                    </div>
                  </div>
                )}

                {/* Customer Name */}
                <div>
                  <label
                    htmlFor="order-client-name"
                    className="block text-xs font-bold text-blue-950 mb-1.5"
                  >
                    Your Name *
                  </label>
                  <input
                    id="order-client-name"
                    type="text"
                    required
                    maxLength={ORDER_FIELD_LIMITS.clientName}
                    disabled={isSubmitting}
                    placeholder="e.g. Aarav Sharma"
                    value={clientName}
                    onChange={(e) => {
                      setClientName(e.target.value);
                      if (fieldErrors.clientName) {
                        setFieldErrors((prev) => ({ ...prev, clientName: undefined }));
                      }
                    }}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-sky-50/50 border border-sky-200 text-slate-900 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 focus:bg-white focus:border-amber-300"
                  />
                  {fieldErrors.clientName && (
                    <p className="mt-1 text-[11px] font-semibold text-rose-600">
                      {fieldErrors.clientName}
                    </p>
                  )}
                </div>

                {/* Customer Email */}
                <div>
                  <label
                    htmlFor="order-client-email"
                    className="block text-xs font-bold text-blue-950 mb-1.5"
                  >
                    Your Email *
                  </label>
                  <input
                    id="order-client-email"
                    type="email"
                    required
                    maxLength={ORDER_FIELD_LIMITS.clientEmail}
                    disabled={isSubmitting}
                    placeholder="e.g. aarav@example.com"
                    value={clientEmail}
                    onChange={(e) => {
                      setClientEmail(e.target.value);
                      if (fieldErrors.clientEmail) {
                        setFieldErrors((prev) => ({ ...prev, clientEmail: undefined }));
                      }
                    }}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-sky-50/50 border border-sky-200 text-slate-900 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 focus:bg-white focus:border-amber-300"
                  />
                  {fieldErrors.clientEmail && (
                    <p className="mt-1 text-[11px] font-semibold text-rose-600">
                      {fieldErrors.clientEmail}
                    </p>
                  )}
                </div>

                {/* Customer Requirements / Details */}
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label
                      htmlFor="order-details"
                      className="block text-xs font-bold text-blue-950"
                    >
                      Project Requirements / Message *
                    </label>
                    <span className="text-[10px] text-slate-500 font-medium">
                      {details.length}/{ORDER_FIELD_LIMITS.details}
                    </span>
                  </div>
                  <textarea
                    id="order-details"
                    required
                    rows={4}
                    maxLength={ORDER_FIELD_LIMITS.details}
                    disabled={isSubmitting}
                    placeholder="Describe what you need, goals, references, or timeline..."
                    value={details}
                    onChange={(e) => {
                      setDetails(e.target.value);
                      if (fieldErrors.details) {
                        setFieldErrors((prev) => ({ ...prev, details: undefined }));
                      }
                    }}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-sky-50/50 border border-sky-200 text-slate-900 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 focus:bg-white focus:border-amber-300"
                  />
                  {fieldErrors.details && (
                    <p className="mt-1 text-[11px] font-semibold text-rose-600">
                      {fieldErrors.details}
                    </p>
                  )}
                </div>

                {submitError && (
                  <div
                    role="alert"
                    className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-start gap-2"
                  >
                    <AlertCircle className="w-4 h-4 shrink-0 text-rose-600 mt-0.5" />
                    <span>{submitError}</span>
                  </div>
                )}

                <div className="pt-2 flex items-center justify-end gap-2.5">
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={handleClose}
                    className="px-4 py-2.5 rounded-xl bg-sky-100 hover:bg-sky-200 disabled:opacity-50 text-blue-950 font-bold text-xs transition-colors cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmitting || !selectedService}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white font-bold text-xs shadow-sm transition-colors cursor-pointer"
                  >
                    {isSubmitting ? (
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Send className="w-3.5 h-3.5" />
                    )}
                    <span>{isSubmitting ? 'Submitting...' : 'Place Order'}</span>
                  </button>
                </div>
              </form>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};

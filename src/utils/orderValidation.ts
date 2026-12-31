import type { OrderRecord, ServiceRecord } from '../types';

export const ORDER_STATUSES: readonly OrderRecord['status'][] = [
  'pending',
  'accepted',
  'in_progress',
  'completed',
  'cancelled',
] as const;

export const ORDER_STATUS_LABELS: Record<OrderRecord['status'], string> = {
  pending: 'Pending',
  accepted: 'Accepted',
  in_progress: 'In Progress',
  completed: 'Completed',
  cancelled: 'Cancelled',
};

export const ORDER_FIELD_LIMITS = {
  clientName: 120,
  clientEmail: 160,
  serviceId: 128,
  serviceTitle: 160,
  budgetLabel: 64,
  details: 4000,
} as const;

const EMAIL_REGEX = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
const VALID_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;

export interface OrderFormFields {
  clientName: string;
  clientEmail: string;
  details: string;
}

export interface OrderValidationErrors {
  service?: string;
  clientName?: string;
  clientEmail?: string;
  details?: string;
}

export interface ValidatedOrderInput {
  clientName: string;
  clientEmail: string;
  serviceId: string;
  serviceTitle: string;
  budgetLabel: string;
  details: string;
}

export type OrderValidationResult =
  | { valid: true; normalized: ValidatedOrderInput; errors: OrderValidationErrors }
  | { valid: false; errors: OrderValidationErrors };

/**
 * Validates public service order form fields against the existing `orders`
 * Firestore schema and firestore.rules constraints.
 * Only allows active services and uses canonical title + priceLabel.
 */
export function validateOrderFormInput(
  fields: OrderFormFields,
  service: ServiceRecord | null | undefined
): OrderValidationResult {
  const errors: OrderValidationErrors = {};

  if (!service || !VALID_ID_REGEX.test(service.id?.trim() || '')) {
    errors.service = 'Please select an available service.';
  } else if (service.active !== true) {
    errors.service = 'This service is currently inactive and cannot be ordered.';
  } else if (
    typeof service.title !== 'string' ||
    !service.title.trim() ||
    service.title.trim().length > ORDER_FIELD_LIMITS.serviceTitle
  ) {
    errors.service = 'The selected service has an invalid title.';
  } else if (
    typeof service.priceLabel !== 'string' ||
    !service.priceLabel.trim() ||
    service.priceLabel.trim().length > ORDER_FIELD_LIMITS.budgetLabel
  ) {
    errors.service = 'The selected service has invalid pricing details.';
  }

  const clientName = typeof fields.clientName === 'string' ? fields.clientName.trim() : '';
  if (!clientName) {
    errors.clientName = 'Please enter your name.';
  } else if (clientName.length > ORDER_FIELD_LIMITS.clientName) {
    errors.clientName = `Name must be ${ORDER_FIELD_LIMITS.clientName} characters or fewer.`;
  }

  const clientEmail = typeof fields.clientEmail === 'string' ? fields.clientEmail.trim() : '';
  if (!clientEmail) {
    errors.clientEmail = 'Please enter your email address.';
  } else if (
    clientEmail.length < 5 ||
    clientEmail.length > ORDER_FIELD_LIMITS.clientEmail ||
    !EMAIL_REGEX.test(clientEmail)
  ) {
    errors.clientEmail = 'Please enter a valid email address.';
  }

  const details = typeof fields.details === 'string' ? fields.details.trim() : '';
  if (!details) {
    errors.details = 'Please describe your project requirements.';
  } else if (details.length > ORDER_FIELD_LIMITS.details) {
    errors.details = `Requirements must be ${ORDER_FIELD_LIMITS.details} characters or fewer.`;
  }

  if (Object.keys(errors).length > 0 || !service) {
    return { valid: false, errors };
  }

  return {
    valid: true,
    errors: {},
    normalized: {
      clientName,
      clientEmail,
      serviceId: service.id.trim(),
      serviceTitle: service.title.trim(),
      budgetLabel: service.priceLabel.trim(),
      details,
    },
  };
}

export function isValidOrderStatus(status: unknown): status is OrderRecord['status'] {
  return (
    typeof status === 'string' &&
    (ORDER_STATUSES as readonly string[]).includes(status)
  );
}

/**
 * Formats Firestore Timestamp, Date, number, or ISO string values safely for display.
 */
export function formatOrderTimestamp(value: unknown): string {
  if (!value) return 'Just now';
  try {
    let date: Date | null = null;
    if (value instanceof Date) {
      date = value;
    } else if (typeof value === 'object' && value !== null && 'toDate' in value) {
      const maybeToDate = (value as { toDate?: unknown }).toDate;
      if (typeof maybeToDate === 'function') {
        const converted = maybeToDate.call(value);
        if (converted instanceof Date) date = converted;
      }
    } else if (typeof value === 'number' || typeof value === 'string') {
      const parsed = new Date(value);
      if (!Number.isNaN(parsed.getTime())) date = parsed;
    }

    if (!date || Number.isNaN(date.getTime())) return 'Pending timestamp';
    return date.toLocaleString(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return 'Pending timestamp';
  }
}

/**
 * Merges a newly fetched page of orders into an existing list without duplicate IDs.
 */
export function mergeUniqueOrders(
  existing: OrderRecord[],
  incoming: OrderRecord[]
): OrderRecord[] {
  const seen = new Set(existing.map((o) => o.id));
  const merged = [...existing];
  for (const item of incoming) {
    if (!seen.has(item.id)) {
      seen.add(item.id);
      merged.push(item);
    }
  }
  return merged;
}

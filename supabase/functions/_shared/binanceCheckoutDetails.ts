interface TransferPayment {
  recipient_pay_id: string;
  amount: number | string;
  transfer_expires_at: string;
  read_only_reference_required: boolean;
  transfer_discount_percentage?: number;
  transfer_discount_amount?: number;
  transfer_discount_source?: 'binance' | 'quantity';
}

export function readOnlyCheckoutDetails(payment: TransferPayment) {
  return {
    receiver: payment.recipient_pay_id,
    amount: payment.amount,
    expiresAt: payment.transfer_expires_at,
    referenceRequired: payment.read_only_reference_required,
    discountPercentage: payment.transfer_discount_percentage ?? 0,
    discountAmount: payment.transfer_discount_amount ?? 0,
    discountSource: payment.transfer_discount_source ?? 'binance',
  };
}

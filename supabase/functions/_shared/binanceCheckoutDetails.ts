interface TransferPayment {
  recipient_pay_id: string;
  amount: number | string;
  transfer_expires_at: string;
  read_only_reference_required: boolean;
}

export function readOnlyCheckoutDetails(payment: TransferPayment) {
  return {
    receiver: payment.recipient_pay_id,
    amount: payment.amount,
    expiresAt: payment.transfer_expires_at,
    referenceRequired: payment.read_only_reference_required,
  };
}

export const ERROR_CODES = [
  'invalid', 'login_failed', 'signup_failed', 'weak_password', 'email_taken', 'email_rate_limit', 'password_mismatch', 'household_failed',
  'forbidden', 'invalid_invitation', 'too_many_attempts', 'already_member', 'expiry_required', 'not_allowed', 'invalid_file', 'rate_limit', 'reset_link_invalid', 'already_linked', 'transfer_ownership', 'duplicate_household', 'duplicate_category', 'not_due', 'quota', 'email_not_confirmed', 'confirm_delete', 'bank_failed', 'generic',
] as const;
export const INFO_CODES = [
  'link_code_created', 'link_created', 'link_updated', 'event_shared', 'push_prefs_saved', 'email_confirmed', 'confirm_try_login', 'event_invited', 'rsvp_saved', 'check_email', 'reset_sent', 'password_changed', 'created', 'invitation_created', 'invitation_revoked', 'role_changed', 'expiry_changed',
  'member_revoked', 'ownership_transferred', 'expense_updated', 'occurrence_cancelled', 'occurrence_restored', 'left', 'permission_saved', 'profile_added', 'profile_archived', 'joined',
  'event_created', 'event_updated', 'event_cancelled', 'event_responded', 'task_created', 'task_updated',
  'task_cancelled', 'responsibility_saved',
  'list_created', 'list_updated', 'item_added', 'item_updated',
  'expense_created', 'expense_deleted', 'settlement_created',
  'income_created', 'income_updated', 'income_deleted', 'income_status_set',
  'pot_saved', 'pot_movement_added', 'pot_movement_deleted',
  'contract_created', 'contract_updated', 'contract_cancelled', 'contract_paid',
  'bank_linked', 'bank_synced', 'bank_disconnected', 'alerts_saved', 'budget_saved', 'budget_deleted',
  'health_saved', 'dose_logged', 'stock_saved', 'card_saved', 'checked_in', 'feed_saved', 'feed_removed',
  'document_saved', 'document_deleted', 'sent',
] as const;

export function pick<T extends readonly string[]>(codes: T, value?: string): T[number] | null {
  return value && (codes as readonly string[]).includes(value) ? (value as T[number]) : null;
}

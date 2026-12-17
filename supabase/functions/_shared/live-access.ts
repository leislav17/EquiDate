// Only trusted app metadata returned by auth.getUser is consulted.
export function isLiveAdmin(metadata: Record<string, unknown> | undefined) {
  return metadata?.equidate_admin === true || metadata?.role === 'superadmin';
}

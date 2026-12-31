// The only fields allowed to leave Supabase in a wake call.
// No message body, no count, no timestamp, no admin identity.
export function wakePayload(row) {
  if (!row || typeof row.wake_token !== 'string' || typeof row.agent_slug !== 'string') {
    throw new Error('invalid wake row');
  }
  return {
    type: 'kargo.ai.wake',
    wake_id: row.wake_token,
    agent_slug: row.agent_slug,
  };
}

export function assertWakePayload(payload) {
  const keys = Object.keys(payload).sort();
  const allowed = ['agent_slug', 'type', 'wake_id'];
  if (JSON.stringify(keys) !== JSON.stringify(allowed)) throw new Error('wake payload has forbidden fields');
  if (payload.type !== 'kargo.ai.wake') throw new Error('bad wake type');
  return true;
}

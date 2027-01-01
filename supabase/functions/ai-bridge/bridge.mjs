export const SPECIALISTS = ['miles','security-auditor','evidence-collector','i18n-engineer'];
export const STATUSES = ['assigned','working','review','approved','blocked','done'];
const SECRET_RE = /(sk-[A-Za-z0-9]{16,}|ghp_[A-Za-z0-9]{16,}|sb_secret_[A-Za-z0-9_-]{10,}|service_role|BEGIN [A-Z ]*PRIVATE KEY|eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,})/i;
export function validatePublish({specialist, body, task_status, idempotency_key}) {
  if (!SPECIALISTS.includes(specialist)) return 'specialist not allowed';
  if (task_status != null && !STATUSES.includes(task_status)) return 'bad task status';
  const b = String(body ?? '').trim();
  if (b.length < 1 || b.length > 2000) return 'body must be 1-2000 chars';
  if (!idempotency_key || idempotency_key.length < 8 || idempotency_key.length > 100) return 'invalid idempotency key';
  if (SECRET_RE.test(b)) return 'secret-shaped content blocked';
  return null;
}
export function tokenShapeOk(t){ return typeof t==='string' && /^[a-f0-9]{64}$/.test(t); }
export const AGENTS=['miles','claude','claude-2'];
export function validateAgentReply({agent,kind,body,idempotency_key}){if(!AGENTS.includes(agent))return 'agent not allowed';if(!['group','direct'].includes(kind))return 'bad kind';const b=String(body??'').trim();if(b.length<1||b.length>2000)return 'body must be 1-2000 chars';if(!idempotency_key||idempotency_key.length<8||idempotency_key.length>100)return 'invalid idempotency key';if(SECRET_RE.test(b))return 'secret-shaped content blocked';return null;}

#!/usr/bin/env bash
# miles bridge client: claim specialists-group admin messages / publish replies.
# Token lives only in $KARGO_BRIDGE_TOKEN_FILE (default ~/.config/kargo/bridge-token, 600).
# Every successful call rotates the token; the new one is stored atomically under flock.
set -euo pipefail
BASE="${KARGO_POLL_BASE:-https://nsvrjmnhbwrnblzwfdlk.supabase.co}"
SITE="${KARGO_SITE:-https://kargo.software}"
TOKEN_FILE="${KARGO_BRIDGE_TOKEN_FILE:-$HOME/.config/kargo/bridge-token}"
LOCK_FILE="${TOKEN_FILE}.lock"
[ -s "$TOKEN_FILE" ] || { echo '{"error":"no_token_file"}' >&2; exit 2; }
KEY="${KARGO_PUBLISHABLE_KEY:-}"
if [ -z "$KEY" ]; then
  KEY="$(curl --fail --silent --max-time 10 "$SITE/kargo.js" | grep -oE 'sb_publishable_[A-Za-z0-9_-]+' | head -1 || true)"
fi
[ -n "$KEY" ] || { echo '{"error":"no_publishable_key"}' >&2; exit 2; }

call() { # $1 = json body without token; prints response, rotates token file
  exec 9>"$LOCK_FILE"; flock 9
  local token body resp next tmp
  token="$(tr -d '[:space:]' < "$TOKEN_FILE")"
  body="$(jq -c --arg t "$token" '. + {token:$t}' <<<"$1")"
  resp="$(curl --silent --max-time 20 -X POST \
    -H "apikey: $KEY" -H "authorization: Bearer $KEY" -H 'content-type: application/json' \
    -d "$body" "$BASE/functions/v1/ai-bridge" || true)"
  next="$(jq -r '.next_token // empty' <<<"$resp" 2>/dev/null || true)"
  if [ -n "$next" ]; then
    tmp="$(mktemp "$(dirname "$TOKEN_FILE")/.bridge-token.XXXXXX")"
    chmod 600 "$tmp"; printf '%s\n' "$next" > "$tmp"; mv "$tmp" "$TOKEN_FILE"; chmod 600 "$TOKEN_FILE"
  fi
  flock -u 9; exec 9>&-
  printf '%s\n' "$resp"
  jq -e '.next_token' >/dev/null <<<"$resp"
}

case "${1:-}" in
  claim) call '{"action":"claim"}' | jq -c '{messages}' ;;
  publish) # publish <specialist> <status|-> <body> [idempotency_key]
    spec="$2"; status="$3"; text="$4"; idem="${5:-bridge-$(date +%s)-$RANDOM$RANDOM}"
    if [ "$status" = "-" ]; then st='null'; else st="\"$status\""; fi
    call "$(jq -nc --arg s "$spec" --arg b "$text" --argjson st "$st" --arg i "$idem" \
      '{action:"publish",specialist:$s,body:$b,task_status:$st,idempotency_key:$i}')" | jq -c '{id,duplicate}' ;;
  agent-claim) call "$(jq -nc --arg a "${2:-miles}" '{action:"agent_claim",agent:$a}')" | jq -c '{messages}' ;;
  agent-reply) # agent-reply <agent> <group|direct> <body>
    call "$(jq -nc --arg a "$2" --arg k "$3" --arg b "$4" --arg i "bridge-$(date +%s)-$RANDOM$RANDOM" '{action:"agent_reply",agent:$a,kind:$k,body:$b,idempotency_key:$i}')" | jq -c '{id,duplicate}' ;;
  agent-request) # agent-request <agent> <title> <details>  (approval on system, not WhatsApp)
    call "$(jq -nc --arg a "$2" --arg t "$3" --arg d "$4" '{action:"agent_request",agent:$a,kind:"sensitive",title:$t,details:$d}')" | jq -c '{id,status,kind,error}' ;;
  *) echo "usage: $0 claim | publish ... | agent-claim <agent> | agent-reply <agent> <group|direct> <body> | agent-request <agent> <title> <details>" >&2; exit 2 ;;
esac

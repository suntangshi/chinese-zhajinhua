// Human inactivity never expires a connected room or changes a hand.
// Transport heartbeats are independent of clicks, speech, or camera motion.
export const SESSION_POLICY=Object.freeze({minimumIdleHoldMs:10*60*1000,heartbeatMs:15000,reconnectGraceMs:3000,offlineRetentionMs:24*60*60*1000});
export function touchPresence(room,now=Date.now()){if(room)room.lastPresenceAt=now;}
export function shouldExpireRoom(room,hasConnectedPlayer,now=Date.now()){if(hasConnectedPlayer)return false;return now-(room.lastPresenceAt??room.updated??now)>SESSION_POLICY.offlineRetentionMs;}

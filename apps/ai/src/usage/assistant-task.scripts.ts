export const CREATE_TASK = `
if redis.call('EXISTS', KEYS[1]) == 1 then return 0 end
redis.call('SET', KEYS[1], ARGV[1], 'PXAT', ARGV[2])
return 1
`;

const loadTask = `
local raw = redis.call('GET', KEYS[1])
if not raw then return nil end
local task = cjson.decode(raw)
local clock = redis.call('TIME')
local now = tonumber(clock[1]) * 1000 + math.floor(tonumber(clock[2]) / 1000)
if task.deadline <= now then return nil end
`;

export const SUSPEND_TASK = `${loadTask}
if task.state ~= 'running' or task.revision ~= tonumber(ARGV[1]) then return nil end
local update = cjson.decode(ARGV[2])
if update.stepsUsed < 1 or update.stepsUsed >= task.remainingSteps then return nil end
if task.targetNoteId and task.targetNoteId ~= update.targetNoteId then return nil end
task.messages = update.messages
task.pendingCalls = update.pendingCalls
task.pendingApproval = nil
task.targetNoteId = update.targetNoteId
task.remainingSteps = task.remainingSteps - update.stepsUsed
task.tokenHash = ARGV[3]
task.state = 'awaiting-client'
task.revision = task.revision + 1
local encoded = cjson.encode(task)
if string.len(encoded) > 512000 then return nil end
redis.call('SET', KEYS[1], encoded, 'KEEPTTL')
return tostring(task.deadline)
`;

export const CLAIM_TASK = `${loadTask}
if task.owner.userId ~= ARGV[1] or task.owner.workspaceId ~= ARGV[2] then return nil end
if (task.owner.sessionId or '') ~= ARGV[4] or (task.owner.runId or '') ~= ARGV[5] then return nil end
if task.state ~= 'awaiting-client' or task.tokenHash ~= ARGV[3] then return nil end
task.tokenHash = nil
task.state = 'running'
task.revision = task.revision + 1
local encoded = cjson.encode(task)
redis.call('SET', KEYS[1], encoded, 'KEEPTTL')
return encoded
`;

export const FINISH_TASK = `${loadTask}
if task.owner.userId ~= ARGV[1] or task.owner.workspaceId ~= ARGV[2] then return nil end
if (task.owner.sessionId or '') ~= ARGV[4] or (task.owner.runId or '') ~= ARGV[5] then return nil end
if ARGV[6] ~= '' and task.revision ~= tonumber(ARGV[6]) then return nil end
if task.state == 'running' or task.state == 'awaiting-client' or task.state == 'awaiting-approval' then
  task.state = ARGV[3]
  task.tokenHash = nil
  task.pendingApproval = nil
  task.revision = task.revision + 1
  redis.call('SET', KEYS[1], cjson.encode(task), 'KEEPTTL')
end
return 1
`;

export const REGISTER_APPROVAL = `${loadTask}
if task.state ~= 'running' or task.revision ~= tonumber(ARGV[1]) then return nil end
local update = cjson.decode(ARGV[2])
if update.stepsUsed < 1 or update.stepsUsed >= task.remainingSteps then return nil end
local decisions = cjson.decode(task.approvalDecisions or '{}')
if decisions[ARGV[3]] ~= nil then return nil end
task.messages = update.messages
task.pendingCalls = '[]'
task.tokenHash = nil
task.pendingApproval = update.pendingApproval
task.remainingSteps = task.remainingSteps - update.stepsUsed
task.state = 'awaiting-approval'
task.revision = task.revision + 1
local encoded = cjson.encode(task)
if string.len(encoded) > 512000 then return nil end
redis.call('SET', KEYS[1], encoded, 'KEEPTTL')
return encoded
`;

const approvalOwner = `
if task.owner.userId ~= ARGV[1] or task.owner.workspaceId ~= ARGV[2] then return nil end
if (task.owner.sessionId or '') ~= ARGV[3] or (task.owner.runId or '') ~= ARGV[4] then return nil end
`;

export const READ_APPROVAL = `${loadTask}${approvalOwner}
if ARGV[5] and ARGV[5] ~= '' then
  local decisions = cjson.decode(task.approvalDecisions or '{}')
  local previous = decisions[ARGV[5]]
  if previous ~= nil then
    if previous == (ARGV[6] == 'true') then return 'approvalAlreadyApplied' end
    return 'approvalDecisionConflict'
  end
end
if task.state ~= 'awaiting-approval' or not task.pendingApproval then return nil end
return raw
`;

export const CHECK_APPROVAL_EXECUTION = `${loadTask}${approvalOwner}
if task.state ~= 'running' or task.revision ~= tonumber(ARGV[5]) or not task.pendingApproval then return nil end
local pending = cjson.decode(task.pendingApproval)
local decisions = cjson.decode(task.approvalDecisions or '{}')
if pending.approvalId ~= ARGV[6] or pending.toolCallId ~= ARGV[7] or decisions[ARGV[6]] ~= true then return nil end
return 1
`;

export const CLAIM_APPROVAL = `${loadTask}${approvalOwner}
local decisions = cjson.decode(task.approvalDecisions or '{}')
local approved = ARGV[7] == 'true'
local previous = decisions[ARGV[6]]
if previous ~= nil then
  if previous == approved then return 'approvalAlreadyApplied' end
  return 'approvalDecisionConflict'
end
if task.state ~= 'awaiting-approval' or task.revision ~= tonumber(ARGV[5]) or not task.pendingApproval then return nil end
local pending = cjson.decode(task.pendingApproval)
if pending.approvalId ~= ARGV[6] then return nil end
decisions[ARGV[6]] = approved
task.approvalDecisions = cjson.encode(decisions)
task.state = 'running'
task.revision = task.revision + 1
local encoded = cjson.encode(task)
if string.len(encoded) > 512000 then return nil end
redis.call('SET', KEYS[1], encoded, 'KEEPTTL')
return encoded
`;

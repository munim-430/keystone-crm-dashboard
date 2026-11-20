import { canManage, type Role } from '../../shared/roles.js';

// Outreach messages and recruitment pipeline cards: the pure half of ticket 12.
// Everything here is dependency-free so the page, the API wrapper and the unit
// tests share one description of what a message, a thread and a board are.

// The database checks own these lists. A form must offer exactly these values,
// never free text: an unknown value is rejected before it reaches Supabase.
export const MESSAGE_CHANNELS = ['whatsapp', 'sms', 'call', 'email'] as const;
export type MessageChannel = (typeof MESSAGE_CHANNELS)[number];

export const MESSAGE_DIRECTIONS = ['in', 'out'] as const;
export type MessageDirection = (typeof MESSAGE_DIRECTIONS)[number];

export const PIPELINE_STAGES = ['sourced', 'screened', 'interview', 'offer', 'visa', 'deployed'] as const;
export type PipelineStage = (typeof PIPELINE_STAGES)[number];

export const CHANNEL_META: Record<MessageChannel, { label: string }> = {
  whatsapp: { label: 'WhatsApp' },
  sms: { label: 'SMS' },
  call: { label: 'Call' },
  email: { label: 'Email' },
};

export const DIRECTION_META: Record<MessageDirection, { label: string; sentence: string }> = {
  in: { label: 'Inbound', sentence: 'from the centre' },
  out: { label: 'Outbound', sentence: 'to the centre' },
};

export const STAGE_META: Record<PipelineStage, { label: string; hint: string }> = {
  sourced: { label: 'Sourced', hint: 'Named and ready to screen' },
  screened: { label: 'Screened', hint: 'Documents and fit checked' },
  interview: { label: 'Interview', hint: 'Employer conversation booked' },
  offer: { label: 'Offer', hint: 'Offer issued or accepted' },
  visa: { label: 'Visa', hint: 'Visa lodged or entry permit pending' },
  deployed: { label: 'Deployed', hint: 'Arrived and started work' },
};

export type PipelineStatus = 'open' | 'paused' | 'closed';

export const PIPELINE_STATUS_META: Record<PipelineStatus, { label: string }> = {
  open: { label: 'Open' },
  paused: { label: 'Paused' },
  closed: { label: 'Closed' },
};

// A missing author (a legacy row, or a row read before the attribution
// migration is applied) renders as a neutral person, never as an empty cell.
export const NEUTRAL_AUTHOR = 'Team member';
export const PLACEHOLDER_LABEL = 'Sample';

export interface OutreachMessage {
  id: string;
  threadKey: string;
  centerId: string | null;
  centerName: string;
  channel: MessageChannel | null;
  direction: MessageDirection | null;
  body: string;
  status: string;
  sentAt: Date | null;
  authorUserId: string | null;
  authorLabel: string;
  isPlaceholder: boolean;
}

export interface Pipeline {
  id: string;
  name: string;
  employer: string;
  country: string;
  quota: number;
  status: PipelineStatus;
  isPlaceholder: boolean;
}

export interface PipelineCard {
  id: string;
  pipelineId: string | null;
  title: string;
  stage: PipelineStage | null;
  position: number;
  candidateName: string;
  centerId: string | null;
  notes: string;
  movedByUserId: string | null;
  movedByLabel: string | null;
  movedAt: Date | null;
  isPlaceholder: boolean;
}

export interface Conversation {
  threadKey: string;
  centerId: string;
  centerName: string;
  messages: OutreachMessage[];
  lastAt: Date | null;
  count: number;
  placeholderOnly: boolean;
}

export interface PersonNames {
  get(id: string): string | undefined;
}

export type Validated<T> = { ok: true; value: T } | { ok: false; error: string };

export interface MessageDraft {
  channel: string;
  direction: string;
  body: string;
}

export interface ValidMessage {
  channel: MessageChannel;
  direction: MessageDirection;
  body: string;
}

export interface CardDraft {
  candidateName: string;
  stage: string;
}

export interface ValidCard {
  candidateName: string;
  stage: PipelineStage;
}

export interface MessagePayload {
  thread_key: string;
  center_id: string;
  center_name: string;
  channel: MessageChannel;
  direction: MessageDirection;
  body: string;
  status: string;
  is_placeholder: false;
}

export interface CardPayload {
  pipeline_id: string;
  title: string;
  candidate_name: string;
  center_id: string | null;
  notes: string;
  stage: PipelineStage;
  position: number;
  is_placeholder: false;
}

export interface MovePayload {
  stage: PipelineStage;
  position: number;
}

const text = (value: unknown): string => (value == null ? '' : String(value).trim());

const dateOrNull = (value: unknown): Date | null => {
  const raw = text(value);
  if (!raw) return null;
  const date = new Date(raw);
  return Number.isNaN(date.getTime()) ? null : date;
};

const bool = (value: unknown): boolean => value === true;

export function normalizeChannel(value: unknown): MessageChannel | null {
  const raw = text(value).toLowerCase();
  return (MESSAGE_CHANNELS as readonly string[]).includes(raw) ? (raw as MessageChannel) : null;
}

export function normalizeDirection(value: unknown): MessageDirection | null {
  const raw = text(value).toLowerCase();
  return (MESSAGE_DIRECTIONS as readonly string[]).includes(raw) ? (raw as MessageDirection) : null;
}

export function normalizeStage(value: unknown): PipelineStage | null {
  const raw = text(value).toLowerCase();
  return (PIPELINE_STAGES as readonly string[]).includes(raw) ? (raw as PipelineStage) : null;
}

export function channelLabel(value: MessageChannel | null): string {
  return value ? CHANNEL_META[value].label : 'Other';
}

export function directionLabel(value: MessageDirection | null): string {
  return value ? DIRECTION_META[value].label : 'Direction unknown';
}

export function stageLabel(value: PipelineStage | null): string {
  return value ? STAGE_META[value].label : 'Stage unknown';
}

export function validateMessage(draft: MessageDraft): Validated<ValidMessage> {
  const body = draft.body.trim();
  if (!body) return { ok: false, error: 'Write the message body before saving.' };
  const channel = normalizeChannel(draft.channel);
  if (!channel) return { ok: false, error: 'Choose a channel from the list.' };
  const direction = normalizeDirection(draft.direction);
  if (!direction) return { ok: false, error: 'Choose a direction from the list.' };
  return { ok: true, value: { channel, direction, body } };
}

export function validateStageMove(stage: string, currentStage: PipelineStage | null): Validated<PipelineStage> {
  const next = normalizeStage(stage);
  if (!next) return { ok: false, error: 'Choose a stage from the board.' };
  if (currentStage === next) {
    return { ok: false, error: `This card is already in ${STAGE_META[next].label}.` };
  }
  return { ok: true, value: next };
}

export function validateCard(draft: CardDraft): Validated<ValidCard> {
  const candidateName = draft.candidateName.trim();
  if (!candidateName) return { ok: false, error: 'Add the candidate name before saving the card.' };
  const stage = normalizeStage(draft.stage);
  if (!stage) return { ok: false, error: 'Choose a stage from the board.' };
  return { ok: true, value: { candidateName, stage } };
}

// The inserts deliberately omit attribution and tenancy columns. The author is
// set by the before-insert trigger and the tenant by the column default plus
// the insert policy; a client that sends either fails the trigger or the check.
export function messagePayload(value: ValidMessage, center: { id: string; name: string }): MessagePayload {
  return {
    thread_key: center.id,
    center_id: center.id,
    center_name: center.name,
    channel: value.channel,
    direction: value.direction,
    body: value.body,
    status: value.direction === 'out' ? 'sent' : 'read',
    is_placeholder: false,
  };
}

export function cardPayload(
  value: ValidCard,
  pipelineId: string,
  position: number,
  centerId: string | null,
  notes: string,
): CardPayload {
  return {
    pipeline_id: pipelineId,
    title: value.candidateName,
    candidate_name: value.candidateName,
    center_id: centerId,
    notes: notes.trim(),
    stage: value.stage,
    position,
    is_placeholder: false,
  };
}

export function movePayload(stage: PipelineStage, position: number): MovePayload {
  return { stage, position };
}

export function normalizeMessage(row: Record<string, unknown>, people: PersonNames): OutreachMessage {
  const rawThreadKey = text(row.thread_key);
  const rawCenterId = text(row.center_id) || null;
  const threadKey = rawThreadKey || rawCenterId || 'unthreaded';
  const centerId = rawCenterId || threadKey;
  const authorUserId = text(row.author_user_id) || null;
  return {
    id: text(row.id),
    threadKey,
    centerId,
    centerName: text(row.center_name),
    channel: normalizeChannel(row.channel),
    direction: normalizeDirection(row.direction),
    body: text(row.body),
    status: text(row.status),
    sentAt: dateOrNull(row.sent_at),
    authorUserId,
    authorLabel: (authorUserId && people.get(authorUserId)) || NEUTRAL_AUTHOR,
    isPlaceholder: bool(row.is_placeholder),
  };
}

export function normalizePipeline(row: Record<string, unknown>): Pipeline {
  const status = text(row.status).toLowerCase();
  const quota = Number(row.quota);
  return {
    id: text(row.id),
    name: text(row.name) || 'Untitled pipeline',
    employer: text(row.employer),
    country: text(row.country),
    quota: Number.isFinite(quota) ? quota : 0,
    status: (['open', 'paused', 'closed'] as string[]).includes(status) ? (status as PipelineStatus) : 'open',
    isPlaceholder: bool(row.is_placeholder),
  };
}

export function normalizeCard(row: Record<string, unknown>, people: PersonNames): PipelineCard {
  const movedByUserId = text(row.moved_by_user_id) || null;
  const candidateName = text(row.candidate_name);
  const position = Number(row.position);
  return {
    id: text(row.id),
    pipelineId: text(row.pipeline_id) || null,
    title: candidateName || text(row.title) || 'Untitled card',
    stage: normalizeStage(row.stage),
    position: Number.isFinite(position) ? position : 0,
    candidateName: candidateName || text(row.title) || 'Unnamed candidate',
    centerId: text(row.center_id) || null,
    notes: text(row.notes),
    movedByUserId,
    movedByLabel: movedByUserId ? people.get(movedByUserId) || NEUTRAL_AUTHOR : null,
    movedAt: dateOrNull(row.moved_at),
    isPlaceholder: bool(row.is_placeholder),
  };
}

const moment = (date: Date | null): number => date?.getTime() ?? 0;

const byMoment = (a: OutreachMessage, b: OutreachMessage): number =>
  moment(a.sentAt) - moment(b.sentAt) || a.id.localeCompare(b.id);

export function conversationsFrom(messages: OutreachMessage[]): Conversation[] {
  const groups = new Map<string, OutreachMessage[]>();
  for (const message of messages) {
    const key = message.threadKey || 'unthreaded';
    const group = groups.get(key);
    if (group) group.push(message);
    else groups.set(key, [message]);
  }

  const conversations = [...groups.entries()].map(([threadKey, rows]) => {
    const ordered = [...rows].sort(byMoment);
    const last = ordered[ordered.length - 1];
    return {
      threadKey,
      centerId: last.centerId || threadKey,
      centerName: last.centerName || 'Centre',
      messages: ordered,
      lastAt: last.sentAt,
      count: ordered.length,
      placeholderOnly: ordered.every((message) => message.isPlaceholder),
    };
  });

  return conversations.sort(
    (a, b) => moment(b.lastAt) - moment(a.lastAt) || a.centerName.localeCompare(b.centerName) || a.threadKey.localeCompare(b.threadKey),
  );
}

export function emptyConversation(threadKey: string, centerName: string): Conversation {
  return {
    threadKey,
    centerId: threadKey,
    centerName: centerName || 'Centre',
    messages: [],
    lastAt: null,
    count: 0,
    placeholderOnly: false,
  };
}

export function filterConversations(conversations: Conversation[], query: string): Conversation[] {
  const term = query.trim().toLowerCase();
  if (!term) return conversations;
  return conversations.filter((conversation) => {
    const haystack = [
      conversation.centerName,
      ...conversation.messages.flatMap((message) => [
        message.body,
        message.authorLabel,
        channelLabel(message.channel),
        directionLabel(message.direction),
      ]),
    ]
      .join(' ')
      .toLowerCase();
    return term.split(/\s+/).filter(Boolean).every((part) => haystack.includes(part));
  });
}

const compareCards = (a: PipelineCard, b: PipelineCard): number =>
  a.position - b.position || a.candidateName.localeCompare(b.candidateName) || a.id.localeCompare(b.id);

export function groupCards(cards: PipelineCard[]): {
  byStage: Record<PipelineStage, PipelineCard[]>;
  unknown: PipelineCard[];
} {
  const byStage = Object.fromEntries(PIPELINE_STAGES.map((stage) => [stage, [] as PipelineCard[]])) as Record<
    PipelineStage,
    PipelineCard[]
  >;
  const unknown: PipelineCard[] = [];
  for (const card of cards) {
    if (card.stage) byStage[card.stage].push(card);
    else unknown.push(card);
  }
  for (const stage of PIPELINE_STAGES) byStage[stage].sort(compareCards);
  unknown.sort(compareCards);
  return { byStage, unknown };
}

export function nextPosition(cards: PipelineCard[], stage: PipelineStage): number {
  return cards.filter((card) => card.stage === stage).reduce((max, card) => Math.max(max, card.position), 0) + 1;
}

// Role gates. The ticket 05 policy matrix is the authority: owner/admin manage
// the tenant, a caller may insert messages (select-only on pipelines and cards),
// and a viewer reads. The UI mirrors that so a denied write is never offered.
export function canLogMessages(role: Role | null): boolean {
  return canManage(role) || role === 'caller';
}

export function canMoveCards(role: Role | null): boolean {
  return canManage(role);
}

export function formatMoment(date: Date | null): string {
  return date
    ? date.toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
    : 'Not recorded';
}

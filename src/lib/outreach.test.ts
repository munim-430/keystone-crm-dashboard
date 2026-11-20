import { describe, expect, it } from 'vitest';
import {
  canLogMessages,
  canMoveCards,
  cardPayload,
  channelLabel,
  conversationsFrom,
  directionLabel,
  emptyConversation,
  filterConversations,
  groupCards,
  messagePayload,
  movePayload,
  NEUTRAL_AUTHOR,
  nextPosition,
  normalizeCard,
  normalizeMessage,
  normalizePipeline,
  stageLabel,
  validateCard,
  validateMessage,
  validateStageMove,
  type OutreachMessage,
  type PersonNames,
} from './outreach';

const names = (entries: Record<string, string>): PersonNames => new Map(Object.entries(entries));

const message = (overrides: Partial<OutreachMessage> = {}): OutreachMessage => ({
  id: 'm1',
  threadKey: 'center-0001',
  centerId: 'center-0001',
  centerName: 'Alpha Learning',
  channel: 'whatsapp',
  direction: 'out',
  body: 'Hello',
  status: 'sent',
  sentAt: new Date('2026-11-18T10:00:00Z'),
  authorUserId: null,
  authorLabel: NEUTRAL_AUTHOR,
  isPlaceholder: false,
  ...overrides,
});

describe('validateMessage', () => {
  it('rejects an empty or whitespace-only body with a clear error', () => {
    for (const body of ['', '   ', '\n\t ']) {
      const result = validateMessage({ channel: 'whatsapp', direction: 'out', body });
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error).toMatch(/message body/i);
    }
  });

  it('rejects a channel or direction the database does not define', () => {
    const channel = validateMessage({ channel: 'telegram', direction: 'out', body: 'Hello' });
    expect(channel.ok).toBe(false);
    if (!channel.ok) expect(channel.error).toMatch(/channel/i);

    const direction = validateMessage({ channel: 'sms', direction: 'sideways', body: 'Hello' });
    expect(direction.ok).toBe(false);
    if (!direction.ok) expect(direction.error).toMatch(/direction/i);
  });

  it('accepts a valid message and trims the body', () => {
    const result = validateMessage({ channel: 'call', direction: 'in', body: '  Wants the fee sheet.  ' });
    expect(result).toEqual({
      ok: true,
      value: { channel: 'call', direction: 'in', body: 'Wants the fee sheet.' },
    });
  });
});

describe('validateStageMove', () => {
  it('rejects a move to the stage the card is already in', () => {
    const result = validateStageMove('offer', 'offer');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe('This card is already in Offer.');
  });

  it('rejects an unknown stage', () => {
    const result = validateStageMove('hired', 'interview');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/stage/i);
  });

  it('accepts a valid move, including a repair from an unknown stage', () => {
    expect(validateStageMove('visa', 'offer')).toEqual({ ok: true, value: 'visa' });
    expect(validateStageMove('sourced', null)).toEqual({ ok: true, value: 'sourced' });
  });
});

describe('validateCard', () => {
  it('requires a candidate name and a known stage', () => {
    const noName = validateCard({ candidateName: '  ', stage: 'sourced' });
    expect(noName.ok).toBe(false);
    if (!noName.ok) expect(noName.error).toMatch(/candidate name/i);

    const noStage = validateCard({ candidateName: 'Rafiul Islam', stage: 'hired' });
    expect(noStage.ok).toBe(false);
    if (!noStage.ok) expect(noStage.error).toMatch(/stage/i);
  });

  it('accepts a named card and trims the name', () => {
    expect(validateCard({ candidateName: '  Rafiul Islam ', stage: 'screened' })).toEqual({
      ok: true,
      value: { candidateName: 'Rafiul Islam', stage: 'screened' },
    });
  });
});

describe('write payloads', () => {
  it('never sends the attribution or tenancy columns', () => {
    const payload = messagePayload(
      { channel: 'whatsapp', direction: 'out', body: 'Hello' },
      { id: 'center-0001', name: 'Alpha Learning' },
    );
    expect(Object.keys(payload).sort()).toEqual([
      'body',
      'center_id',
      'center_name',
      'channel',
      'direction',
      'is_placeholder',
      'status',
      'thread_key',
    ]);
    expect(payload).toMatchObject({
      thread_key: 'center-0001',
      center_id: 'center-0001',
      center_name: 'Alpha Learning',
      status: 'sent',
      is_placeholder: false,
    });
  });

  it('marks an inbound message read and a new card unsampled', () => {
    const inbound = messagePayload(
      { channel: 'sms', direction: 'in', body: 'Thanks' },
      { id: 'center-0001', name: 'Alpha Learning' },
    );
    expect(inbound.status).toBe('read');

    const card = cardPayload({ candidateName: 'Rafiul Islam', stage: 'sourced' }, 'pipeline-1', 4, 'center-0001', '  Passport copy. ');
    expect(card).toMatchObject({
      pipeline_id: 'pipeline-1',
      title: 'Rafiul Islam',
      candidate_name: 'Rafiul Islam',
      center_id: 'center-0001',
      notes: 'Passport copy.',
      stage: 'sourced',
      position: 4,
      is_placeholder: false,
    });
    expect(card).not.toHaveProperty('moved_by_user_id');
    expect(card).not.toHaveProperty('moved_at');
    expect(card).not.toHaveProperty('tenant_id');
  });

  it('sends only the stage and position on a move', () => {
    expect(movePayload('deployed', 2)).toEqual({ stage: 'deployed', position: 2 });
  });
});

describe('normalizeMessage', () => {
  it('maps a row to the UI shape and labels a missing author neutrally', () => {
    const row = normalizeMessage(
      {
        id: 'm2',
        thread_key: 'center-0011',
        center_id: 'center-0011',
        center_name: 'Esperto Learning',
        channel: 'call',
        direction: 'out',
        body: 'Call outcome: eager.',
        status: 'delivered',
        sent_at: '2026-11-18T11:05:00Z',
        is_placeholder: true,
      },
      names({}),
    );
    expect(row).toMatchObject({
      id: 'm2',
      threadKey: 'center-0011',
      centerId: 'center-0011',
      channel: 'call',
      direction: 'out',
      sentAt: new Date('2026-11-18T11:05:00Z'),
      authorUserId: null,
      authorLabel: NEUTRAL_AUTHOR,
      isPlaceholder: true,
    });
  });

  it('resolves the author when the directory knows the profile', () => {
    const row = normalizeMessage({ id: 'm3', thread_key: 't', body: 'x', author_user_id: 'u1' }, names({ u1: 'Hasibul Munim' }));
    expect(row.authorLabel).toBe('Hasibul Munim');
  });

  it('keeps a neutral label when the author id is unreadable', () => {
    // A caller reads only their own profile, so another caller's id has no name.
    const row = normalizeMessage({ id: 'm3b', thread_key: 't', body: 'x', author_user_id: 'other-profile' }, names({}));
    expect(row.authorUserId).toBe('other-profile');
    expect(row.authorLabel).toBe(NEUTRAL_AUTHOR);
  });

  it('falls back safely on unknown enums and a bad timestamp', () => {
    const row = normalizeMessage(
      { id: 'm4', thread_key: 't', body: 'x', channel: 'telegram', direction: 'sideways', sent_at: 'not-a-date' },
      names({}),
    );
    expect(row.channel).toBeNull();
    expect(row.direction).toBeNull();
    expect(row.sentAt).toBeNull();
    expect(channelLabel(row.channel)).toBe('Other');
    expect(directionLabel(row.direction)).toBe('Direction unknown');
  });

  it('derives the centre identity from the thread when the column is null', () => {
    const row = normalizeMessage({ id: 'm5', thread_key: 'center-0087', body: 'x' }, names({}));
    expect(row.centerId).toBe('center-0087');
  });
});

describe('normalizeCard and normalizePipeline', () => {
  it('maps attribution and falls back safely', () => {
    const card = normalizeCard(
      {
        id: 'c1',
        pipeline_id: 'p1',
        title: 'Rafiul Islam',
        candidate_name: 'Rafiul Islam',
        stage: 'interview',
        position: '3',
        notes: 'Thursday',
        moved_by_user_id: 'u1',
        moved_at: '2026-11-20T09:00:00Z',
      },
      names({ u1: 'Caller One' }),
    );
    expect(card).toMatchObject({
      stage: 'interview',
      position: 3,
      movedByLabel: 'Caller One',
      movedAt: new Date('2026-11-20T09:00:00Z'),
    });

    const legacy = normalizeCard({ id: 'c2', title: 'Old card', stage: 'hired' }, names({}));
    expect(legacy.stage).toBeNull();
    expect(legacy.movedByLabel).toBeNull();
    expect(legacy.movedAt).toBeNull();
    expect(stageLabel(legacy.stage)).toBe('Stage unknown');
  });

  it('keeps a pipeline readable when a field is missing', () => {
    const pipeline = normalizePipeline({ id: 'p1', name: 'KRAZ Poland', status: 'paused', quota: '40' });
    expect(pipeline).toMatchObject({ name: 'KRAZ Poland', status: 'paused', quota: 40, employer: '', country: '' });
  });
});

describe('conversationsFrom', () => {
  it('groups by thread, orders each thread oldest first and lists the newest thread first', () => {
    const older = message({ id: 'a1', threadKey: 'center-1', centerId: 'center-1', centerName: 'Alpha', sentAt: new Date('2026-11-16T09:00:00Z') });
    const newer = message({ id: 'a2', threadKey: 'center-1', centerId: 'center-1', centerName: 'Alpha', sentAt: new Date('2026-11-16T10:00:00Z') });
    const other = message({ id: 'b1', threadKey: 'center-2', centerId: 'center-2', centerName: 'Beta', sentAt: new Date('2026-11-17T09:00:00Z') });

    const conversations = conversationsFrom([newer, other, older]);
    expect(conversations.map((conversation) => conversation.threadKey)).toEqual(['center-2', 'center-1']);
    expect(conversations[1].messages.map((row) => row.id)).toEqual(['a1', 'a2']);
    expect(conversations[1]).toMatchObject({ count: 2, centerName: 'Alpha', placeholderOnly: false });
  });

  it('marks a thread whose rows are all samples, and searches bodies and authors', () => {
    const sample = message({ id: 'p1', centerName: 'Zen English', isPlaceholder: true, body: 'Five seats reserved.' });
    const live = message({ id: 'p2', threadKey: 'center-2', centerName: 'Impul', body: 'Deck attached.', authorLabel: 'Caller One' });
    const conversations = conversationsFrom([sample, live]);
    expect(conversations.find((conversation) => conversation.centerName === 'Zen English')?.placeholderOnly).toBe(true);
    expect(filterConversations(conversations, 'deck caller')).toHaveLength(1);
    expect(filterConversations(conversations, 'nothing')).toHaveLength(0);
  });

  it('builds an empty thread that still names the centre', () => {
    const conversation = emptyConversation('center-9999', 'New Centre');
    expect(conversation).toMatchObject({ threadKey: 'center-9999', centerId: 'center-9999', count: 0, messages: [] });
  });
});

describe('groupCards', () => {
  it('fills all six stages and separates an unknown stage', () => {
    const base = {
      pipelineId: 'p1',
      title: 'Card',
      position: 1,
      candidateName: 'Card',
      centerId: null,
      notes: '',
      movedByUserId: null,
      movedByLabel: null,
      movedAt: null,
      isPlaceholder: false,
    };
    const cards = [
      { ...base, id: 'c1', stage: 'sourced' as const, candidateName: 'Later', position: 2 },
      { ...base, id: 'c2', stage: 'sourced' as const, candidateName: 'First', position: 1 },
      { ...base, id: 'c3', stage: null, candidateName: 'Unknown' },
    ];
    const grouped = groupCards(cards);
    expect(grouped.byStage.sourced.map((card) => card.candidateName)).toEqual(['First', 'Later']);
    expect(grouped.byStage.deployed).toEqual([]);
    expect(grouped.unknown.map((card) => card.id)).toEqual(['c3']);
    expect(nextPosition(cards, 'sourced')).toBe(3);
  });
});

describe('role gates', () => {
  it('lets staff and callers log, and only staff move cards', () => {
    for (const role of ['owner', 'admin', 'caller'] as const) expect(canLogMessages(role)).toBe(true);
    for (const role of ['viewer', null] as const) expect(canLogMessages(role)).toBe(false);

    for (const role of ['owner', 'admin'] as const) expect(canMoveCards(role)).toBe(true);
    // Ticket 05 gives a caller select-only access to pipelines and cards.
    for (const role of ['caller', 'viewer', null] as const) expect(canMoveCards(role)).toBe(false);
  });
});

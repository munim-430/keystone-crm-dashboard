import { supabase } from './supabase';
import {
  cardPayload,
  messagePayload,
  movePayload,
  normalizeCard,
  normalizeMessage,
  normalizePipeline,
  type OutreachMessage,
  type PersonNames,
  type Pipeline,
  type PipelineCard,
  type PipelineStage,
  type ValidCard,
  type ValidMessage,
} from './outreach';

// The only module that talks to Supabase for ticket 12. Reads select `*` so a
// deployment where the attribution migration has not been applied still works:
// the normalizers treat a missing author or mover as absent, and the columns
// appear in the same rows once the migration lands without a code change.
// Writes never send an attribution or tenancy column; the triggers and the
// column defaults own them.

const PAGE = 1000;

async function selectAll(table: string, orderBy: string): Promise<Record<string, unknown>[]> {
  const rows: Record<string, unknown>[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from(table)
      .select('*')
      .order(orderBy, { ascending: true })
      .range(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    rows.push(...((data ?? []) as Record<string, unknown>[]));
    if (!data || data.length < PAGE) return rows;
  }
}

async function profileNames(): Promise<PersonNames> {
  // Callers may read only their own profile under the ticket 05 matrix; an
  // unknown id then falls back to the neutral author label rather than failing
  // the page.
  const { data, error } = await supabase.from('users').select('id,name').limit(PAGE);
  if (error || !data) return new Map();
  const map = new Map<string, string>();
  for (const row of data as Array<{ id?: unknown; name?: unknown }>) {
    const id = row.id == null ? '' : String(row.id);
    const name = row.name == null ? '' : String(row.name).trim();
    if (id && name) map.set(id, name);
  }
  return map;
}

export interface OutreachData {
  messages: OutreachMessage[];
  pipelines: Pipeline[];
  cards: PipelineCard[];
  people: PersonNames;
}

export async function fetchOutreach(): Promise<OutreachData> {
  const [messageRows, pipelineRows, cardRows, people] = await Promise.all([
    selectAll('ks_outreach_messages', 'sent_at'),
    selectAll('ks_pipelines', 'created_at'),
    selectAll('ks_pipeline_cards', 'position'),
    profileNames(),
  ]);
  return {
    messages: messageRows.map((row) => normalizeMessage(row, people)),
    pipelines: pipelineRows.map(normalizePipeline),
    cards: cardRows.map((row) => normalizeCard(row, people)),
    people,
  };
}

export async function logMessage(value: ValidMessage, center: { id: string; name: string }): Promise<void> {
  const { data, error } = await supabase
    .from('ks_outreach_messages')
    .insert(messagePayload(value, center))
    .select('id');
  if (error) throw new Error(error.message);
  if (!data?.length) throw new Error('The server did not save the message. Try again.');
}

export async function createCard(
  value: ValidCard,
  pipelineId: string,
  position: number,
  centerId: string | null,
  notes: string,
): Promise<void> {
  const { data, error } = await supabase
    .from('ks_pipeline_cards')
    .insert(cardPayload(value, pipelineId, position, centerId, notes))
    .select('id');
  if (error) throw new Error(error.message);
  if (!data?.length) throw new Error('The server did not save the card. Try again.');
}

export async function moveCard(cardId: string, stage: PipelineStage, position: number): Promise<void> {
  // A ticket 05 policy denial on UPDATE is silent in PostgREST: the statement
  // succeeds and changes zero rows. The zero-row answer is the error signal.
  const { data, error } = await supabase
    .from('ks_pipeline_cards')
    .update(movePayload(stage, position))
    .eq('id', cardId)
    .select('id');
  if (error) throw new Error(error.message);
  if (!data?.length) throw new Error('The server did not allow this move. Ask an owner or admin.');
}

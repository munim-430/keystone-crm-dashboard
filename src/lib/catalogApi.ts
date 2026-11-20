import { supabase } from './supabase';
import {
  candidateInsertPayload,
  candidateUpdatePayload,
  describeWriteError,
  normalizeCandidateFile,
  normalizeService,
  serviceInsertPayload,
  serviceUpdatePayload,
  type CandidateFile,
  type Service,
  type ValidCandidateFile,
  type ValidService,
} from './catalog';

// The only module that talks to Supabase for ticket 11.
//
// Every write goes through the browser client with the signed-in user's JWT.
// There is no service-role path here on purpose: the ticket 05 policies on
// ks_services and ks_candidate_files are the authority, and the UI's role gate
// only mirrors them. An insert names the active tenant explicitly; the column
// default is the first tenant, which must never decide where a new tenant's
// first row lands.

const PAGE = 1000;

async function selectAll(
  table: string,
  orderBy: string,
  ascending = true,
): Promise<Record<string, unknown>[]> {
  const rows: Record<string, unknown>[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from(table)
      .select('*')
      .order(orderBy, { ascending })
      .range(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    rows.push(...((data ?? []) as Record<string, unknown>[]));
    if (!data || data.length < PAGE) return rows;
  }
}

export interface CatalogData {
  services: Service[];
  candidates: CandidateFile[];
}

// The service page never needs candidate rows, and the candidate page needs
// both. Splitting the reads keeps a service list from loading candidate names
// it does not render.
export async function fetchServices(): Promise<Service[]> {
  const rows = await selectAll('ks_services', 'name');
  return rows.map(normalizeService);
}

export async function fetchCandidateFiles(): Promise<CandidateFile[]> {
  const rows = await selectAll('ks_candidate_files', 'created_at', false);
  return rows.map(normalizeCandidateFile);
}

export async function fetchCatalog(): Promise<CatalogData> {
  const [services, candidates] = await Promise.all([fetchServices(), fetchCandidateFiles()]);
  return { services, candidates };
}

// A tenant id is not optional. An empty one means the tenant configuration has
// not answered; writing anyway would either fail the policy or, worse, land a
// row in whichever tenant the database default names.
function requiredTenant(tenantId: string): string {
  const id = tenantId.trim();
  if (!id) throw new Error('Your session has no active tenant. Refresh and try again.');
  return id;
}

const DENIED = 'The server did not allow this change. Ask an owner or admin.';

export async function createService(value: ValidService, tenantId: string): Promise<void> {
  const { data, error } = await supabase
    .from('ks_services')
    .insert(serviceInsertPayload(value, requiredTenant(tenantId)))
    .select('id');
  if (error) throw new Error(describeWriteError(error, 'service'));
  if (!data?.length) throw new Error('The server did not save the service. Try again.');
}

export async function updateService(id: string, value: ValidService): Promise<void> {
  // RLS on UPDATE filters the row out rather than raising: zero rows changed is
  // the denial signal, exactly as with the pipeline board.
  const { data, error } = await supabase
    .from('ks_services')
    .update(serviceUpdatePayload(value))
    .eq('id', id)
    .select('id');
  if (error) throw new Error(describeWriteError(error, 'service'));
  if (!data?.length) throw new Error(DENIED);
}

export async function setServiceActive(id: string, active: boolean): Promise<void> {
  const { data, error } = await supabase
    .from('ks_services')
    .update({ active })
    .eq('id', id)
    .select('id');
  if (error) throw new Error(describeWriteError(error, 'service'));
  if (!data?.length) throw new Error(DENIED);
}

export async function createCandidateFile(value: ValidCandidateFile, tenantId: string): Promise<void> {
  const { data, error } = await supabase
    .from('ks_candidate_files')
    .insert(candidateInsertPayload(value, requiredTenant(tenantId)))
    .select('id');
  if (error) throw new Error(describeWriteError(error, 'candidate'));
  if (!data?.length) throw new Error('The server did not save the candidate file. Try again.');
}

export async function updateCandidateFile(id: string, value: ValidCandidateFile): Promise<void> {
  const { data, error } = await supabase
    .from('ks_candidate_files')
    .update(candidateUpdatePayload(value))
    .eq('id', id)
    .select('id');
  if (error) throw new Error(describeWriteError(error, 'candidate'));
  if (!data?.length) throw new Error(DENIED);
}

export async function deleteCandidateFile(id: string): Promise<void> {
  const { data, error } = await supabase
    .from('ks_candidate_files')
    .delete()
    .eq('id', id)
    .select('id');
  if (error) throw new Error(describeWriteError(error, 'candidate'));
  if (!data?.length) throw new Error(DENIED);
}

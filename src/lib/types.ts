export type Status = 'new' | 'eager' | 'follow_up' | 'cold' | 'rejected' | 'partnered';

export interface RawNote {
  date?: string;
  text?: string;
  author?: string;
}

export interface CenterNote {
  at: Date | null;
  dayKey: string | null;
  text: string;
  author: string | null;
  statusChange: string | null;
}

export interface Center {
  id: string;
  name: string;
  district: string;
  phone: string;
  carrier: string;
  url: string;
  whatsappType: string;
  whatsappBusinessName: string;
  status: Status;
  priority: string;
  assignedCallerPin: string | null;
  notes: CenterNote[];
  lastNoteAt: Date | null;
  updatedAt: string;
}

export interface TableCounts {
  callLogs: number | null;
  reviewQueue: number | null;
  students: number | null;
}

export interface Snapshot {
  centers: Center[];
  counts: TableCounts;
  fetchedAt: Date;
}

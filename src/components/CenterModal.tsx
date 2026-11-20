import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { STATUS_META } from '../lib/data';
import type { Center } from '../lib/types';
import { Glass } from './Glass';
import { Close } from './icons';

const NOTE_FORMAT: Intl.DateTimeFormatOptions = { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' };

export function CenterModal({ center, onClose }: { center: Center; onClose: () => void }) {
  const [shown, setShown] = useState(false);

  useEffect(() => {
    document.body.classList.add('modal-open');
    const frame = requestAnimationFrame(() => setShown(true));
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => {
      cancelAnimationFrame(frame);
      document.body.classList.remove('modal-open');
      document.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  const status = STATUS_META[center.status];
  const facts: Array<[string, React.ReactNode]> = [
    ['District', center.district],
    ['Phone', <a href={`tel:${center.phone}`}>{center.phone}</a>],
    ['Carrier', center.carrier],
    ['WhatsApp', center.whatsappType === 'BUSINESS_ACCOUNT' ? 'Business account' : 'Standard account'],
    ['WhatsApp name', center.whatsappBusinessName || '—'],
    ['Priority', center.priority],
    ['Assigned caller', center.assignedCallerPin ?? 'Unassigned'],
    ['Status', <span className={`status status-${status.tone}`}>{status.label}</span>],
  ];
  const notes = [...center.notes].reverse();

  return createPortal(
    <div className={`modal-backdrop modal-glass${shown ? ' show' : ''}`} onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <Glass radius={14} blur={0.35} displacement={56} measureKey={center.id}>
        <div className="modal-dialog in-glass" role="dialog" aria-modal="true" aria-labelledby="center-modal-title">
          <div className="modal-header">
            <h2 className="modal-title" id="center-modal-title">{center.name}</h2>
            <button type="button" className="modal-close" aria-label="Close" onClick={onClose}><Close width={14} height={14} /></button>
          </div>
          <div className="modal-body">
            <dl className="fact-grid">
              {facts.map(([label, value]) => (
                <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
              ))}
            </dl>
            <div className="fact-heading">Call notes ({notes.length})</div>
            {notes.length ? (
              <ul className="note-list">
                {notes.map((note, index) => (
                  <li key={index}>
                    <span className="note-date">{note.at ? note.at.toLocaleString('en-GB', NOTE_FORMAT) : 'Undated'}</span>
                    <span className="note-text" lang="bn">{note.text}</span>
                    {note.author ? <span className="note-author">{note.author}</span> : null}
                  </li>
                ))}
              </ul>
            ) : (
              <div className="empty-inline">No call notes yet.</div>
            )}
          </div>
          <div className="modal-footer">
            <Link className="btn btn-outline" to={`/messages?thread=${encodeURIComponent(center.id)}`}>
              Conversation
            </Link>
            <button type="button" className="btn btn-outline" onClick={onClose}>Close</button>
            {center.url ? <a className="btn btn-primary" href={center.url} target="_blank" rel="noopener noreferrer">Open Facebook page</a> : null}
          </div>
        </div>
      </Glass>
    </div>,
    document.body,
  );
}

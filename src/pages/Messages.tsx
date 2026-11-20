import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { PageState } from '../components/PageState';
import { Mail, Refresh } from '../components/icons';
import { effectiveRole } from '../../shared/roles.js';
import type { Center } from '../lib/types';
import { useData } from '../lib/store';
import { useTenant } from '../lib/tenant';
import {
  canLogMessages,
  channelLabel,
  conversationsFrom,
  directionLabel,
  emptyConversation,
  filterConversations,
  formatMoment,
  MESSAGE_CHANNELS,
  MESSAGE_DIRECTIONS,
  validateMessage,
  CHANNEL_META,
  DIRECTION_META,
  PLACEHOLDER_LABEL,
  type Conversation,
  type OutreachMessage,
} from '../lib/outreach';
import { fetchOutreach, logMessage, type OutreachData } from '../lib/outreachApi';

function MessageBubble({ message }: { message: OutreachMessage }) {
  return (
    <li className={`msg-bubble ${message.direction ?? 'unknown'}`}>
      <div className="msg-bubble-meta">
        <span>{channelLabel(message.channel)}</span>
        <span aria-hidden="true">·</span>
        <span>{directionLabel(message.direction)}</span>
        <span aria-hidden="true">·</span>
        <span>{message.authorLabel}</span>
        <span aria-hidden="true">·</span>
        <span>{formatMoment(message.sentAt)}</span>
        {message.isPlaceholder ? <span className="status status-blue">{PLACEHOLDER_LABEL}</span> : null}
      </div>
      <div className="msg-body">{message.body}</div>
    </li>
  );
}

interface ComposerProps {
  centres: Center[];
  lockedCentre: Center | null;
  defaultCentreId: string;
  canLog: boolean;
  onSaved: (centre: Center) => Promise<void>;
}

function MessageComposer({ centres, lockedCentre, defaultCentreId, canLog, onSaved }: ComposerProps) {
  const [centreId, setCentreId] = useState(lockedCentre?.id ?? defaultCentreId);
  const [channel, setChannel] = useState<string>(MESSAGE_CHANNELS[0]);
  const [direction, setDirection] = useState<string>(MESSAGE_DIRECTIONS[1]);
  const [body, setBody] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);

  if (!canLog) {
    return (
      <div className="composer">
        <p className="composer-note">Only an owner, admin or caller can add a message to this log.</p>
      </div>
    );
  }

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setSaved(false);
    const checked = validateMessage({ channel, direction, body });
    if (!checked.ok) {
      setError(checked.error);
      return;
    }
    const centre = lockedCentre ?? centres.find((item) => item.id === centreId);
    if (!centre) {
      setError('Choose a centre for this message.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await logMessage(checked.value, { id: centre.id, name: centre.name });
      setBody('');
      setSaved(true);
      await onSaved(centre);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save the message.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <form className="composer" onSubmit={(event) => void onSubmit(event)}>
      <div className="composer-grid">
        <label className="composer-field">
          <span>Centre</span>
          {lockedCentre ? (
            <input className="form-control" value={lockedCentre.name} readOnly aria-label="Centre" />
          ) : (
            <select
              className="form-control"
              value={centreId}
              aria-label="Centre"
              onChange={(event) => { setCentreId(event.target.value); setSaved(false); }}
            >
              <option value="">Choose a centre…</option>
              {centres.map((centre) => (
                <option key={centre.id} value={centre.id}>{centre.name}</option>
              ))}
            </select>
          )}
        </label>
        <label className="composer-field">
          <span>Channel</span>
          <select className="form-control" value={channel} aria-label="Channel" onChange={(event) => { setChannel(event.target.value); setSaved(false); }}>
            {MESSAGE_CHANNELS.map((value) => (
              <option key={value} value={value}>{CHANNEL_META[value].label}</option>
            ))}
          </select>
        </label>
        <label className="composer-field">
          <span>Direction</span>
          <select className="form-control" value={direction} aria-label="Direction" onChange={(event) => { setDirection(event.target.value); setSaved(false); }}>
            {MESSAGE_DIRECTIONS.map((value) => (
              <option key={value} value={value}>{DIRECTION_META[value].label}</option>
            ))}
          </select>
        </label>
      </div>
      <label className="composer-field">
        <span>Message</span>
        <textarea
          className="form-control"
          rows={3}
          value={body}
          placeholder="What was said, in one or two lines…"
          aria-label="Message body"
          onChange={(event) => { setBody(event.target.value); setSaved(false); }}
        />
      </label>
      {error ? <p className="auth-error" role="alert">{error}</p> : null}
      <div className="composer-actions">
        <span className="composer-note" role="status" aria-live="polite">
          {saved ? 'Message logged.' : 'The author is recorded from your membership.'}
        </span>
        <button className="btn btn-primary" type="submit" disabled={saving || (!lockedCentre && !centres.length)}>
          {saving ? 'Saving…' : 'Log message'}
        </button>
      </div>
    </form>
  );
}

export function Messages() {
  const { snapshot } = useData();
  const { config } = useTenant();
  const role = effectiveRole(config.role, config.mode);
  const canLog = canLogMessages(role);
  const [data, setData] = useState<OutreachData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState('');
  const threadPanel = useRef<HTMLDivElement>(null);
  const threadKey = params.get('thread') ?? '';

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setData(await fetchOutreach());
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not load outreach messages.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const centres = snapshot?.centers ?? [];
  const centreById = useMemo(() => new Map(centres.map((centre) => [centre.id, centre])), [centres]);
  // The live centre record is the identity; the message row keeps a snapshot of
  // the name it was logged against. Prefer the record so the log, the thread
  // and the composer agree after a rename.
  const conversations = useMemo(
    () =>
      conversationsFrom(data?.messages ?? []).map((conversation) => {
        const centre = centreById.get(conversation.centerId);
        return centre?.name ? { ...conversation, centerName: centre.name } : conversation;
      }),
    [data, centreById],
  );
  const active = useMemo<Conversation | null>(() => {
    if (!threadKey) return null;
    const existing = conversations.find((conversation) => conversation.threadKey === threadKey);
    return existing ?? emptyConversation(threadKey, centreById.get(threadKey)?.name ?? 'Centre');
  }, [threadKey, conversations, centreById]);
  const filtered = useMemo(() => filterConversations(conversations, search), [conversations, search]);
  const lockedCentre = active ? centreById.get(active.centerId) ?? null : null;

  const openThread = (key: string) => {
    const next = new URLSearchParams(params);
    if (key) next.set('thread', key);
    else next.delete('thread');
    setParams(next, { replace: false });
  };

  const focusComposer = () => {
    const panel = threadPanel.current;
    if (!panel) return;
    panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
    panel.querySelector<HTMLTextAreaElement>('textarea')?.focus();
  };

  const onSaved = async (centre: Center) => {
    openThread(centre.id);
    await load();
  };

  if (!data) {
    return <PageState pretitle="Outreach" title="Messages" loading={loading} error={error} onRetry={load} />;
  }

  const roleNote =
    role === 'caller'
      ? 'Caller membership: you can log messages for your centres; messages cannot be edited or deleted.'
      : role === 'viewer'
        ? 'Viewer membership: read-only. An owner, admin or caller logs outreach messages.'
        : !canLog
          ? 'Read-only: this membership has no write role.'
          : null;

  return (
    <div className="page-wrapper">
      <div className="page-header">
        <div className="page-header-row">
          <div>
            <div className="page-pretitle">Outreach</div>
            <h1 className="page-title">Messages</h1>
          </div>
          <div className="page-actions">
            <button className="btn btn-outline" type="button" onClick={() => void load()} disabled={loading}>
              <Refresh />
              {loading ? 'Refreshing…' : 'Refresh'}
            </button>
            {canLog ? (
              <button
                className="btn btn-primary"
                type="button"
                onClick={() => { openThread(''); requestAnimationFrame(focusComposer); }}
              >
                New message
              </button>
            ) : null}
          </div>
        </div>
      </div>

      {error ? <div className="alert-inline" role="alert">Could not refresh: {error}. Showing the last loaded messages.</div> : null}
      {roleNote ? <div className="alert-inline">{roleNote}</div> : null}

      <div className="messages-layout">
        <div className="card">
          <div className="card-header">
            <div>
              <div className="card-title">Message log</div>
              <div className="card-subtitle">
                {conversations.length
                  ? `${conversations.length} conversation${conversations.length === 1 ? '' : 's'}, newest first. Click one to open its thread.`
                  : 'Every logged message, grouped by centre.'}
              </div>
            </div>
            <div className="dt-search">
              <input
                type="search"
                className="dt-input"
                autoComplete="off"
                placeholder="Search messages…"
                aria-label="Search conversations"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </div>
          </div>
          <div className="msg-list" role="list" aria-label="Conversations">
            {!conversations.length ? (
              <div className="empty-state">
                <div className="empty-state-icon"><Mail /></div>
                <div className="empty-state-title">No outreach messages yet</div>
                <div className="empty-state-text">
                  Log the first message for a centre and its conversation appears here.
                </div>
                {canLog ? (
                  <div className="empty-state-actions">
                    <button className="btn btn-primary" type="button" onClick={focusComposer}>Log the first message</button>
                  </div>
                ) : null}
              </div>
            ) : !filtered.length ? (
              <div className="empty-inline">No conversation matches “{search.trim()}”.</div>
            ) : (
              filtered.map((conversation) => {
                const last = conversation.messages[conversation.messages.length - 1];
                const current = conversation.threadKey === threadKey;
                return (
                  <button
                    key={conversation.threadKey}
                    type="button"
                    role="listitem"
                    className={`msg-row${current ? ' active' : ''}`}
                    aria-current={current ? 'true' : undefined}
                    onClick={() => openThread(conversation.threadKey)}
                  >
                    <span className="msg-row-name">
                      <span className="cell-clip" title={conversation.centerName}>{conversation.centerName}</span>
                      {conversation.placeholderOnly ? <span className="status status-blue">{PLACEHOLDER_LABEL}</span> : null}
                    </span>
                    <span className="msg-row-preview">{last.body}</span>
                    <span className="msg-row-meta">
                      <span>{channelLabel(last.channel)}</span>
                      <span aria-hidden="true">·</span>
                      <span>{formatMoment(conversation.lastAt)}</span>
                      <span aria-hidden="true">·</span>
                      <span>{conversation.count} message{conversation.count === 1 ? '' : 's'}</span>
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </div>

        <div className="card" ref={threadPanel}>
          <div className="card-header">
            <div>
              <div className="card-title">{active ? active.centerName : 'Conversation'}</div>
              <div className="card-subtitle">
                {active
                  ? active.count
                    ? `${active.count} message${active.count === 1 ? '' : 's'}, oldest first.`
                    : 'No messages yet.'
                  : 'Choose a conversation from the log, or log the first message for a centre.'}
              </div>
            </div>
            {active ? (
              <Link className="btn btn-outline" to={`/centers?open=${encodeURIComponent(active.centerId)}`}>
                Open centre
              </Link>
            ) : null}
          </div>

          {active ? (
            active.messages.length ? (
              <ol className="thread" aria-label={`Conversation with ${active.centerName}`}>
                {active.messages.map((message) => <MessageBubble key={message.id} message={message} />)}
              </ol>
            ) : (
              <div className="empty-inline">No messages in this conversation yet. Write the first one below.</div>
            )
          ) : (
            <div className="empty-inline">
              No conversation selected. Pick one from the log, or choose a centre below to start a thread.
            </div>
          )}

          <MessageComposer
            key={active?.threadKey ?? 'new'}
            centres={centres}
            lockedCentre={lockedCentre}
            defaultCentreId={active?.centerId ?? ''}
            canLog={canLog}
            onSaved={onSaved}
          />
        </div>
      </div>
    </div>
  );
}

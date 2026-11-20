import { useCallback, useEffect, useMemo, useState, type DragEvent, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { PageState } from '../components/PageState';
import { Refresh } from '../components/icons';
import { effectiveRole } from '../../shared/roles.js';
import type { Center } from '../lib/types';
import { useData } from '../lib/store';
import { useTenant } from '../lib/tenant';
import {
  canMoveCards,
  formatMoment,
  groupCards,
  NEUTRAL_AUTHOR,
  nextPosition,
  PIPELINE_STAGES,
  PIPELINE_STATUS_META,
  PLACEHOLDER_LABEL,
  STAGE_META,
  stageLabel,
  validateCard,
  validateStageMove,
  type Pipeline,
  type PipelineCard,
  type PipelineStage,
} from '../lib/outreach';
import { createCard, fetchOutreach, moveCard, type OutreachData } from '../lib/outreachApi';

interface CardFormProps {
  pipeline: Pipeline;
  centres: Center[];
  cards: PipelineCard[];
  onCreated: () => Promise<void>;
}

function CardForm({ pipeline, centres, cards, onCreated }: CardFormProps) {
  const [candidateName, setCandidateName] = useState('');
  const [centreId, setCentreId] = useState('');
  const [stage, setStage] = useState<string>(PIPELINE_STAGES[0]);
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const checked = validateCard({ candidateName, stage });
    if (!checked.ok) {
      setError(checked.error);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await createCard(checked.value, pipeline.id, nextPosition(cards, checked.value.stage), centreId || null, notes);
      setCandidateName('');
      setNotes('');
      setCentreId('');
      setStage(PIPELINE_STAGES[0]);
      await onCreated();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save the card.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <form className="card card-form" onSubmit={(event) => void onSubmit(event)}>
      <div className="card-header">
        <div>
          <div className="card-title">Add a candidate card</div>
          <div className="card-subtitle">The card opens in Sourced unless you choose another stage.</div>
        </div>
      </div>
      <div className="card-body">
        <div className="card-form-grid">
          <label className="composer-field">
            <span>Candidate name</span>
            <input
              className="form-control"
              value={candidateName}
              placeholder="Full name"
              aria-label="Candidate name"
              onChange={(event) => setCandidateName(event.target.value)}
            />
          </label>
          <label className="composer-field">
            <span>Centre (optional)</span>
            <select className="form-control" value={centreId} aria-label="Centre" onChange={(event) => setCentreId(event.target.value)}>
              <option value="">No centre linked</option>
              {centres.map((centre) => (
                <option key={centre.id} value={centre.id}>{centre.name}</option>
              ))}
            </select>
          </label>
          <label className="composer-field">
            <span>Stage</span>
            <select className="form-control" value={stage} aria-label="Stage" onChange={(event) => setStage(event.target.value)}>
              {PIPELINE_STAGES.map((value) => (
                <option key={value} value={value}>{STAGE_META[value].label}</option>
              ))}
            </select>
          </label>
        </div>
        <label className="composer-field">
          <span>Notes</span>
          <textarea
            className="form-control"
            rows={2}
            value={notes}
            placeholder="Documents received, interview date, next step…"
            aria-label="Card notes"
            onChange={(event) => setNotes(event.target.value)}
          />
        </label>
        {error ? <p className="auth-error" role="alert">{error}</p> : null}
        <div className="composer-actions">
          <span className="composer-note">The move and its timestamp are recorded when you move the card.</span>
          <button className="btn btn-primary" type="submit" disabled={saving}>{saving ? 'Saving…' : 'Add card'}</button>
        </div>
      </div>
    </form>
  );
}

export function Pipelines() {
  const { snapshot } = useData();
  const { config } = useTenant();
  const role = effectiveRole(config.role, config.mode);
  const canMove = canMoveCards(role);
  const [data, setData] = useState<OutreachData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pipelineId, setPipelineId] = useState('');
  const [dragging, setDragging] = useState<string | null>(null);
  const [overStage, setOverStage] = useState<PipelineStage | null>(null);
  const [boardError, setBoardError] = useState<string | null>(null);
  const [savingCard, setSavingCard] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setData(await fetchOutreach());
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not load the recruitment board.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const centres = snapshot?.centers ?? [];
  const centreById = useMemo(() => new Map(centres.map((centre) => [centre.id, centre])), [centres]);
  const pipelines = data?.pipelines ?? [];
  const selected = pipelines.find((pipeline) => pipeline.id === pipelineId) ?? pipelines[0] ?? null;
  const cards = useMemo(
    () => (selected ? (data?.cards ?? []).filter((card) => card.pipelineId === selected.id) : []),
    [data, selected],
  );
  const grouped = useMemo(() => groupCards(cards), [cards]);

  const move = async (card: PipelineCard, stage: string) => {
    const checked = validateStageMove(stage, card.stage);
    if (!checked.ok) {
      setBoardError(checked.error);
      return;
    }
    setBoardError(null);
    setNotice(null);
    setSavingCard(card.id);
    try {
      await moveCard(card.id, checked.value, nextPosition(cards, checked.value));
      await load();
      setNotice(`${card.candidateName} moved to ${STAGE_META[checked.value].label}.`);
    } catch (cause) {
      setBoardError(cause instanceof Error ? cause.message : 'Could not move the card.');
    } finally {
      setSavingCard(null);
    }
  };

  const onDrop = (stage: PipelineStage) => (event: DragEvent<HTMLElement>) => {
    event.preventDefault();
    setOverStage(null);
    const id = event.dataTransfer.getData('text/plain') || dragging;
    setDragging(null);
    const card = cards.find((item) => item.id === id);
    if (card) void move(card, stage);
  };

  if (!data) {
    return <PageState pretitle="Recruitment" title="Pipelines" loading={loading} error={error} onRetry={load} />;
  }

  const roleNote =
    role === 'caller'
      ? 'Caller membership: you can read the recruitment board. Card moves are limited to an owner or admin by the ticket 05 policy matrix.'
      : role === 'viewer'
        ? 'Viewer membership: read-only.'
        : !canMove
          ? 'Read-only: this membership has no write role.'
          : null;

  const renderCard = (card: PipelineCard) => {
    const centre = card.centerId ? centreById.get(card.centerId) ?? null : null;
    const moved = card.movedByLabel || card.movedAt;
    return (
      <article
        key={card.id}
        className={`pipeline-card${dragging === card.id ? ' is-dragging' : ''}`}
        draggable={canMove}
        onDragStart={(event) => {
          if (!canMove) return;
          event.dataTransfer.setData('text/plain', card.id);
          event.dataTransfer.effectAllowed = 'move';
          setDragging(card.id);
        }}
        onDragEnd={() => { setDragging(null); setOverStage(null); }}
      >
        <div className="pipeline-card-top">
          <strong className="cell-clip" title={card.candidateName}>{card.candidateName}</strong>
          {card.isPlaceholder ? <span className="status status-blue">{PLACEHOLDER_LABEL}</span> : null}
        </div>
        {card.centerId ? (
          <Link className="pipeline-centre" to={`/centers?open=${encodeURIComponent(card.centerId)}`}>
            {centre?.name ?? 'Open centre record'}
          </Link>
        ) : null}
        {card.notes ? <p className="pipeline-notes">{card.notes}</p> : null}
        <div className="pipeline-meta">
          {moved ? `Moved by ${card.movedByLabel ?? NEUTRAL_AUTHOR} · ${formatMoment(card.movedAt)}` : 'No move recorded yet'}
        </div>
        {canMove ? (
          <label className="pipeline-move">
            <span>Move to</span>
            <select
              className="form-control"
              value={card.stage ?? ''}
              disabled={savingCard === card.id}
              aria-label={`Move ${card.candidateName} to another stage`}
              onChange={(event) => void move(card, event.target.value)}
            >
              {card.stage ? null : <option value="">Choose a stage…</option>}
              {PIPELINE_STAGES.map((stage) => (
                <option key={stage} value={stage}>{STAGE_META[stage].label}</option>
              ))}
            </select>
          </label>
        ) : (
          <div className="pipeline-stage">{stageLabel(card.stage)}</div>
        )}
      </article>
    );
  };

  return (
    <div className="page-wrapper">
      <div className="page-header">
        <div className="page-header-row">
          <div>
            <div className="page-pretitle">Recruitment</div>
            <h1 className="page-title">Pipelines</h1>
          </div>
          <div className="page-actions">
            <button className="btn btn-outline" type="button" onClick={() => void load()} disabled={loading}>
              <Refresh />
              {loading ? 'Refreshing…' : 'Refresh'}
            </button>
          </div>
        </div>
      </div>

      {error ? <div className="alert-inline" role="alert">Could not refresh: {error}. Showing the last loaded board.</div> : null}
      {roleNote ? <div className="alert-inline">{roleNote}</div> : null}

      {!pipelines.length ? (
        <div className="card">
          <div className="empty-state">
            <div className="empty-state-title">No pipelines yet</div>
            <div className="empty-state-text">
              A pipeline groups candidate cards for one employer corridor. An owner or admin creates the first one.
            </div>
          </div>
        </div>
      ) : null}

      {selected ? (
        <>
          <div className="card">
            <div className="card-header">
              <div>
                <div className="card-title">{selected.name}</div>
                <div className="card-subtitle">
                  {[selected.employer, selected.country, selected.quota ? `${selected.quota} seats` : null, PIPELINE_STATUS_META[selected.status].label]
                    .filter(Boolean)
                    .join(' · ')}
                  {selected.isPlaceholder ? ' · sample pipeline' : ''}
                </div>
              </div>
              <div className="chart-tabs pipeline-tabs" role="tablist" aria-label="Pipelines">
                {pipelines.map((pipeline) => (
                  <button
                    key={pipeline.id}
                    type="button"
                    role="tab"
                    aria-selected={pipeline.id === selected.id}
                    className={`chart-tab${pipeline.id === selected.id ? ' active' : ''}`}
                    onClick={() => { setPipelineId(pipeline.id); setBoardError(null); setNotice(null); }}
                  >
                    {pipeline.name}
                  </button>
                ))}
              </div>
            </div>

            {boardError ? <div className="alert-inline" role="alert">{boardError}</div> : null}
            {notice ? <div className="alert-inline" role="status">{notice}</div> : null}
            {!cards.length ? (
              <div className="empty-inline">
                No cards in this pipeline yet. {canMove ? 'Add the first candidate below.' : 'An owner or admin adds the first candidate.'}
              </div>
            ) : null}

            <div className="pipeline-board" aria-label={`${selected.name} board`}>
              {PIPELINE_STAGES.map((stage) => (
                <section
                  key={stage}
                  className={`pipeline-column${overStage === stage ? ' is-over' : ''}`}
                  aria-label={`${STAGE_META[stage].label}: ${grouped.byStage[stage].length} card${grouped.byStage[stage].length === 1 ? '' : 's'}`}
                  onDragOver={(event) => {
                    if (!canMove) return;
                    event.preventDefault();
                    event.dataTransfer.dropEffect = 'move';
                    setOverStage(stage);
                  }}
                  onDragLeave={() => setOverStage((current) => (current === stage ? null : current))}
                  onDrop={canMove ? onDrop(stage) : undefined}
                >
                  <div className="pipeline-column-head">
                    <h3>{STAGE_META[stage].label}</h3>
                    <span className="pipeline-count">{grouped.byStage[stage].length}</span>
                  </div>
                  <p className="stage-hint">{STAGE_META[stage].hint}</p>
                  {grouped.byStage[stage].map(renderCard)}
                  {!grouped.byStage[stage].length ? (
                    <div className="empty-inline">{canMove ? 'Drop a card here.' : 'No cards here.'}</div>
                  ) : null}
                </section>
              ))}
            </div>
          </div>

          {grouped.unknown.length ? (
            <div className="card">
              <div className="card-header">
                <div>
                  <div className="card-title">Stage not recognised ({grouped.unknown.length})</div>
                  <div className="card-subtitle">
                    These cards carry a stage this board does not know. {canMove ? 'Move one to a board stage to repair it.' : 'An owner or admin can repair them.'}
                  </div>
                </div>
              </div>
              <div className="pipeline-unknown-list">{grouped.unknown.map(renderCard)}</div>
            </div>
          ) : null}

          {canMove ? <CardForm pipeline={selected} centres={centres} cards={cards} onCreated={async () => { await load(); setNotice('Card added.'); }} /> : null}
        </>
      ) : null}
    </div>
  );
}

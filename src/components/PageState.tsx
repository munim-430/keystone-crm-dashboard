import { Alert, Refresh } from './icons';

interface PageStateProps {
  pretitle: string;
  title: string;
  loading: boolean;
  error: string | null;
  onRetry: () => void | Promise<void>;
  // The surface names what it is reading; the default is the original table.
  loadingText?: string;
}

export function PageState({ pretitle, title, loading, error, onRetry, loadingText }: PageStateProps) {
  const failed = Boolean(error) && !loading;
  return (
    <div className="page-wrapper">
      <div className="page-header">
        <div className="page-header-row">
          <div>
            <div className="page-pretitle">{pretitle}</div>
            <h1 className="page-title">{title}</h1>
          </div>
        </div>
      </div>
      <div className={`card${failed ? '' : ' is-refreshing'}`}>
        <div className="empty-state" role={failed ? 'alert' : 'status'}>
          <div className="empty-state-icon">{failed ? <Alert /> : <Refresh className="spin" />}</div>
          <div className="empty-state-title">{failed ? 'Could not load live data' : 'Loading live data…'}</div>
          <div className="empty-state-text">{failed ? error : loadingText ?? 'Reading centers from Supabase.'}</div>
          {failed ? (
            <div className="empty-state-actions">
              <button className="btn btn-primary" type="button" onClick={() => void onRetry()}>Try again</button>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

import { applyUpdate, useUpdates } from '../update';

/** Shown on any screen once a newer build is fetched and waiting. */
export function UpdateNotice() {
  const { ready } = useUpdates();
  if (!ready) return null;
  return (
    <div className="update-notice" role="status">
      <span>A new version is ready.</span>
      <button type="button" className="btn primary" onClick={applyUpdate}>Update</button>
    </div>
  );
}

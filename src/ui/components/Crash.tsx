// The last resort: if a screen breaks, say so and offer a way back, not an
// empty page. The game is saved after every move, so little or nothing is lost.

import { Component, ReactNode } from 'react';
import { tr } from '../../text';

export class Crash extends Component<{ children: ReactNode }, { error: string | null }> {
  state = { error: null as string | null };

  static getDerivedStateFromError(error: unknown) {
    return { error: error instanceof Error ? error.message : String(error) };
  }

  render() {
    if (this.state.error === null) return this.props.children;
    return (
      <main className="overlay">
        <div className="sheet" role="alert">
          <h2>{tr('Something broke')}</h2>
          <p>{tr('Your game is saved. Reload to carry on from the title screen.')}</p>
          <button type="button" className="btn primary" onClick={() => location.reload()}>{tr('Reload')}</button>
          <p className="muted small">{this.state.error.slice(0, 200)}</p>
        </div>
      </main>
    );
  }
}

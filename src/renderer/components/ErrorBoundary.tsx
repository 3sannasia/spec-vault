import { Component, type ReactNode } from 'react';

interface Props {
  onHome: () => void;
  children: ReactNode;
}

/** Keeps a render error in one page from blanking the whole window. */
export class ErrorBoundary extends Component<Props, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  private goHome = () => {
    this.props.onHome();
    this.setState({ failed: false });
  };

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="page-wrap">
        <div className="empty">
          <p>Something went wrong showing this page.</p>
          <button type="button" className="btn" onClick={this.goHome}>
            Back to Home
          </button>
        </div>
      </div>
    );
  }
}

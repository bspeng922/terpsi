/**
 * ErrorBoundary — Fault-isolating React Error Boundary protecting the root pet shell,
 * WebGL stage, and detached control panel from cascading crashes.
 *
 * CALLING SPEC:
 *   <ErrorBoundary label="Partner Handbook" compact={false}>{children}</ErrorBoundary>
 *   Side effects: Logs caught render errors to console.error.
 */
import { Component, type ErrorInfo, type ReactNode } from 'react';
import { translateText } from '../i18n';

interface ErrorBoundaryProps {
  label: string;
  compact?: boolean;
  children: ReactNode;
}

interface ErrorBoundaryState {
  error: Error | null;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(`[ErrorBoundary:${this.props.label}]`, error, info.componentStack);
  }

  private handleReset = () => {
    this.setState({ error: null });
  };

  render() {
    if (!this.state.error) return this.props.children;
    if (this.props.compact) {
      return (
        <div className="desktop-webgl-notice" role="alert" data-pet-interactive>
          <p>{translateText('{label} encountered an error', { label: this.props.label })}</p>
          <button type="button" className="desktop-secondary" onClick={this.handleReset}>
            {translateText('Retry')}
          </button>
        </div>
      );
    }
    return (
      <div className="settings-section m-5" role="alert">
        <h3 className="settings-heading">{translateText('{label} encountered an error', { label: this.props.label })}</h3>
        <p className="settings-note">
          {this.state.error.message || translateText('An unexpected rendering error occurred.')}
        </p>
        <button
          type="button"
          onClick={this.handleReset}
          className="desktop-secondary"
        >
          {translateText('Reload Panel')}
        </button>
      </div>
    );
  }
}

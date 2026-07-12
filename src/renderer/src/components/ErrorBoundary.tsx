import { Component, createRef, type ErrorInfo, type ReactNode } from "react";
import {
  createRendererIncident,
  publicIncidentSummary,
  type RendererIncident,
  type RendererIncidentKind,
} from "../renderer-incident";

type Props = { children: ReactNode };
type State = { incident: RendererIncident | null; resetKey: number };

export class ErrorBoundary extends Component<Props, State> {
  state: State = { incident: null, resetKey: 0 };
  private readonly headingRef = createRef<HTMLHeadingElement>();

  static getDerivedStateFromError(): Partial<State> {
    return { incident: createRendererIncident("render") };
  }

  componentDidCatch(_error: Error, _info: ErrorInfo): void {
    void _error;
    void _info;
    // Raw exception messages and component stacks may contain user content.
    // The recovery UI intentionally exposes only the generated incident reference.
  }

  componentDidMount(): void {
    window.addEventListener("error", this.handleWindowError);
    window.addEventListener("unhandledrejection", this.handleUnhandledRejection);
  }

  componentDidUpdate(_previousProps: Props, previousState: State): void {
    if (!previousState.incident && this.state.incident) this.headingRef.current?.focus();
  }

  componentWillUnmount(): void {
    window.removeEventListener("error", this.handleWindowError);
    window.removeEventListener("unhandledrejection", this.handleUnhandledRejection);
  }

  private readonly handleWindowError = (event: ErrorEvent): void => {
    event.preventDefault();
    this.capture("unhandled-error");
  };

  private readonly handleUnhandledRejection = (event: PromiseRejectionEvent): void => {
    event.preventDefault();
    this.capture("unhandled-rejection");
  };

  private capture(kind: RendererIncidentKind): void {
    this.setState((state) => state.incident ? state : { ...state, incident: createRendererIncident(kind) });
  }

  private readonly tryAgain = (): void => {
    this.setState((state) => ({ incident: null, resetKey: state.resetKey + 1 }));
  };

  private readonly reload = (): void => {
    window.location.reload();
  };

  render(): ReactNode {
    if (this.state.incident) {
      const incident = this.state.incident;
      return <main className="recovery-screen" aria-labelledby="recovery-title">
        <section className="recovery-card" role="alert">
          <div className="recovery-mark" aria-hidden="true"><span /><span /><span /></div>
          <p className="eyebrow">Protected recovery</p>
          <h1 id="recovery-title" ref={this.headingRef} tabIndex={-1}>Gideon’s interface encountered a problem</h1>
          <p className="recovery-copy">Your conversations, encrypted credentials, workspace files, and action receipts were not deleted. Try restoring the interface, or reload Gideon if the issue continues.</p>
          <dl className="incident-reference">
            <div><dt>Incident reference</dt><dd>{incident.id}</dd></div>
            <div><dt>Area</dt><dd>{incident.kind}</dd></div>
            <div><dt>Time</dt><dd>{new Date(incident.occurredAt).toLocaleString()}</dd></div>
          </dl>
          <div className="recovery-actions">
            <button type="button" className="secondary-button" onClick={this.reload}>Reload Gideon</button>
            <button type="button" className="primary-button" onClick={this.tryAgain}>Try interface again</button>
          </div>
          <p className="recovery-note">Diagnostic reference: {publicIncidentSummary(incident)}. Exception text is hidden to protect private content.</p>
        </section>
      </main>;
    }
    return <div key={this.state.resetKey} className="app-boundary">{this.props.children}</div>;
  }
}

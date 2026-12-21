import { Component, ErrorInfo, ReactNode } from 'react';
import { Button, Card } from './ui';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string | null;
}

export class ErrorBoundary extends Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, errorMessage: null };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error.message || 'An unexpected error occurred.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('ExactRun ErrorBoundary caught error:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen flex-col items-center justify-center bg-er-bg px-6 text-center text-er-primary">
          <Card variant="elevated" padding="lg" className="w-full max-w-md">
            <h1 className="er-dialog-title">Something went wrong</h1>
            <p className="er-body mt-2">
              Your saved runs are safe on this device. Reload ExactRun to continue.
            </p>
            <Button
              variant="primary"
              size="md"
              className="mt-5"
              onClick={() => window.location.reload()}
            >
              Reload App
            </Button>
          </Card>
        </div>
      );
    }

    return this.props.children;
  }
}

import { Component, ErrorInfo, ReactNode } from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('UI ErrorBoundary caught error:', error.message, info.componentStack);
  }

  render(): ReactNode {
    if (this.state.hasError) {
      return (
        <div
          dir="rtl"
          className="flex min-h-screen items-center justify-center bg-[#06040d] p-6 text-center text-[#f5f2fa]"
        >
          <div className="max-w-sm space-y-4 rounded-3xl border border-white/10 bg-[#0e0a1a] p-8">
            <h1 className="text-lg font-bold text-white">حدث خطأ غير متوقع</h1>
            <p className="text-xs leading-relaxed text-white/65">
              تعذّر عرض هذه الصفحة حالياً. اضغط زر التحديث للمحاولة من جديد.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex h-10 items-center justify-center rounded-xl bg-[#7a22e0] px-6 text-xs font-semibold text-white hover:bg-[#8c32f0] transition-colors"
            >
              تحديث الصفحة
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

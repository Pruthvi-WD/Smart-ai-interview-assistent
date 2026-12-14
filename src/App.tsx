/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Component, lazy, Suspense, type ErrorInfo, type ReactNode } from "react";
import { BrowserRouter as Router, Routes, Route, Navigate } from "react-router-dom";
import Navbar from "@/components/layout/Navbar";
import Footer from "@/components/layout/Footer";
import LandingPage from "@/pages/LandingPage";
import { Toaster } from "@/components/ui/sonner";

const Dashboard = lazy(() => import("@/pages/Dashboard"));
const InterviewRoom = lazy(() => import("@/pages/InterviewRoom"));
const ReportPage = lazy(() => import("@/pages/ReportPage"));
const HistoryPage = lazy(() => import("@/pages/HistoryPage"));

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

class AppErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  declare props: ErrorBoundaryProps;
  state: ErrorBoundaryState = { hasError: false, message: "" };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, message: error?.message || "Unexpected rendering error" };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("Application error boundary caught:", error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#070312] text-white flex flex-col items-center justify-center p-6 text-center space-y-4">
          <h1 className="text-2xl font-black font-heading">Something went wrong</h1>
          <p className="text-sm text-slate-400 max-w-md">{this.state.message}</p>
          <button
            onClick={() => window.location.reload()}
            className="glow-btn-primary px-6 py-2.5 rounded-full text-sm font-bold"
          >
            Reload Application
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

function PageLoader() {
  return (
    <div className="flex flex-col items-center justify-center min-h-[65vh] space-y-3 pt-20">
      <div className="w-10 h-10 rounded-full border-2 border-purple-500/30 border-t-purple-400 animate-spin" />
      <p className="text-xs font-mono text-slate-400">Loading studio...</p>
    </div>
  );
}

export default function App() {
  return (
    <AppErrorBoundary>
      <Router>
        <div className="min-h-screen bg-background flex flex-col">
          <Navbar />
          <main className="flex-grow pt-20">
            <Suspense fallback={<PageLoader />}>
              <Routes>
                <Route path="/" element={<LandingPage />} />
                <Route path="/dashboard" element={<Dashboard />} />
                <Route path="/history" element={<HistoryPage />} />
                <Route path="/interview/:id" element={<InterviewRoom />} />
                <Route path="/report/:id" element={<ReportPage />} />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </Suspense>
          </main>
          <Footer />
          <Toaster position="top-right" />
        </div>
      </Router>
    </AppErrorBoundary>
  );
}

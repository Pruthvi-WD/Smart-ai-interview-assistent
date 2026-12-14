import React, { Suspense, lazy, type ReactNode } from "react";
import { BrowserRouter as Router, Routes, Route } from "react-router-dom";
import { AuthProvider } from "@/context/AuthContext";
import { Toaster } from "@/components/ui/sonner";
import Navbar, { SidebarRail } from "@/components/layout/Navbar";
import Footer from "@/components/layout/Footer";
import LandingPage from "@/pages/LandingPage";

const Dashboard = lazy(() => import("@/pages/Dashboard"));
const InterviewRoom = lazy(() => import("@/pages/InterviewRoom"));
const HistoryPage = lazy(() => import("@/pages/HistoryPage"));
const ReportPage = lazy(() => import("@/pages/ReportPage"));

class AppErrorBoundary extends React.Component<
  { children: ReactNode },
  { hasError: boolean; message: string }
> {
  declare props: Readonly<{ children: ReactNode }>;
  state = { hasError: false, message: "" };

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error?.message || "Unexpected rendering error." };
  }

  componentDidCatch(error: Error) {
    console.error("AppErrorBoundary caught error:", error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center p-6 bg-[#000000] text-[#F5F3EF]">
          <div className="editorial-card max-w-md w-full p-8 rounded-2xl text-center space-y-5">
            <div className="index-label">SYSTEM NOTICE</div>
            <h1 className="text-3xl font-editorial italic text-[#F5F3EF]">Something went wrong</h1>
            <p className="text-sm text-[#CBC8C1] leading-relaxed">{this.state.message}</p>
            <button
              type="button"
              onClick={() => window.location.assign("/")}
              className="editorial-btn-primary px-6 py-2.5 rounded-full text-xs font-semibold tracking-wide cursor-pointer"
            >
              Return Home
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function PageLoader() {
  return (
    <div className="min-h-[60vh] flex flex-col items-center justify-center gap-3 text-[#9A9891]">
      <div className="w-7 h-7 rounded-full border-2 border-[#1F2222] border-t-[#C8FF00] animate-spin" />
      <p className="index-label">Loading workspace</p>
    </div>
  );
}

export function App() {
  return (
    <AppErrorBoundary>
      <AuthProvider>
        <Router>
          <div className="min-h-screen bg-[#000000] text-[#F5F3EF] lg:p-6 xl:p-8">
            <div className="editorial-shell max-w-[1440px] mx-auto min-h-screen lg:min-h-[calc(100vh-4rem)] lg:rounded-[28px] flex overflow-x-clip">
              <SidebarRail />
              <div className="flex-1 min-w-0 flex flex-col bg-[#050606]">
                <Navbar />
                <main className="flex-1 min-w-0">
                  <Suspense fallback={<PageLoader />}>
                    <Routes>
                      <Route path="/" element={<LandingPage />} />
                      <Route path="/dashboard" element={<Dashboard />} />
                      <Route path="/interview/:id" element={<InterviewRoom />} />
                      <Route path="/history" element={<HistoryPage />} />
                      <Route path="/report/:id" element={<ReportPage />} />
                    </Routes>
                  </Suspense>
                </main>
                <Footer />
              </div>
            </div>
            <Toaster position="bottom-right" theme="dark" />
          </div>
        </Router>
      </AuthProvider>
    </AppErrorBoundary>
  );
}

export default App;

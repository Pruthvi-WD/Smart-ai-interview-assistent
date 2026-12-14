import { Link } from "react-router-dom";

export default function Footer() {
  return (
    <footer className="border-t border-[#1F2222] bg-[#050606] px-7 sm:px-11 py-6 no-print">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 text-xs text-[#9A9891]">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="font-editorial italic text-lg text-[#F5F3EF]">
            AI Smart Interview Assistant
          </span>
          <span className="text-[#2E3333]">·</span>
          <span className="font-mono text-[11px]">
            Local browser audio &amp; camera · Gemini text rubric scoring
          </span>
        </div>

        <div className="flex items-center gap-6 font-mono text-[11px] uppercase tracking-[0.1em]">
          <Link to="/dashboard" className="hover:text-[#C8FF00] transition-colors">
            Dashboard
          </Link>
          <Link to="/history" className="hover:text-[#C8FF00] transition-colors">
            Records
          </Link>
        </div>
      </div>
    </footer>
  );
}

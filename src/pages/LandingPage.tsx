import { Link } from "react-router-dom";
import { ArrowUpRight, Check, Play } from "lucide-react";

export default function LandingPage() {
  return (
    <div className="bg-[#050606] text-[#F5F3EF]">
      {/* ROW 1 — 3-Column Hairline-Divided Editorial Band (N° 01, N° 02, N° 03) */}
      <section className="grid grid-cols-1 lg:grid-cols-12 border-b border-[#1F2222]">
        {/* N° 01 — OVERVIEW HERO */}
        <div className="lg:col-span-4 p-8 sm:p-10 lg:border-r border-b lg:border-b-0 border-[#1F2222] flex flex-col justify-between gap-8">
          <div className="space-y-5">
            <div className="index-label">N° 01 — INTERVIEW STUDIO</div>

            <div className="space-y-3">
              <h1 className="font-editorial italic text-4xl sm:text-[42px] font-normal text-[#F5F3EF] leading-[1.06]">
                Practice Out Loud
              </h1>

              <div className="flex flex-wrap items-center gap-1.5 font-mono text-[9.5px] uppercase tracking-[0.1em] text-[#CBC8C1]">
                <span className="px-2.5 py-0.5 rounded-full border border-[#2E3333] bg-[#0E1010]">
                  7 TRACKS
                </span>
                <span className="px-2.5 py-0.5 rounded-full border border-[#2E3333] bg-[#0E1010]">
                  3 TIERS
                </span>
                <span className="px-2.5 py-0.5 rounded-full border border-[#B5E600] bg-[#C8FF00] text-[#050606] font-semibold">
                  RUBRIC V2
                </span>
              </div>
            </div>

            <p className="text-sm text-[#CBC8C1] leading-relaxed">
              Prepare with structured feedback across timed spoken interviews. Questions are read
              aloud in your browser, camera video stays local, and answers are scored by Google
              Gemini.
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Link
                to="/dashboard"
                className="editorial-btn-primary rounded-full px-6 h-11 text-xs font-semibold inline-flex items-center gap-2 whitespace-nowrap"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                <span>Get Started</span>
              </Link>

              <Link
                to="/history"
                className="editorial-btn-outline rounded-full px-5 h-11 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <span>Scorecards</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </Link>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-4 pt-6 border-t border-[#1F2222]">
            <div>
              <div className="font-mono text-[9.5px] uppercase tracking-[0.12em] text-[#9A9891]">
                TRACKS
              </div>
              <div className="display-numeral text-3xl text-[#F5F3EF] mt-1">7</div>
              <div className="font-mono text-[10px] text-[#CBC8C1] mt-0.5">+ custom</div>
            </div>
            <div>
              <div className="font-mono text-[9.5px] uppercase tracking-[0.12em] text-[#9A9891]">
                TIERS
              </div>
              <div className="display-numeral text-3xl text-[#F5F3EF] mt-1">3</div>
              <div className="font-mono text-[10px] text-[#CBC8C1] mt-0.5">easy–hard</div>
            </div>
            <div>
              <div className="font-mono text-[9.5px] uppercase tracking-[0.12em] text-[#9A9891]">
                RUBRIC
              </div>
              <div className="display-numeral text-3xl text-[#C8FF00] mt-1">5D</div>
              <div className="font-mono text-[10px] text-[#CBC8C1] mt-0.5">verified</div>
            </div>
          </div>
        </div>

        {/* N° 02 — EVALUATION ORBIT (matching reference concentric orbit panel) */}
        <div className="lg:col-span-4 p-8 sm:p-10 lg:border-r border-b lg:border-b-0 border-[#1F2222] flex flex-col justify-between items-center">
          <div className="w-full flex items-center justify-between">
            <span className="index-label">N° 02 — EVALUATION ORBIT</span>
          </div>

          <div className="my-4 flex items-center justify-center">
            <svg
              viewBox="0 0 264 264"
              className="w-60 h-60 sm:w-64 sm:h-64 overflow-visible"
              aria-hidden="true"
            >
              <defs>
                <radialGradient id="landingOrbCore" cx="34%" cy="30%" r="70%">
                  <stop offset="0%" stopColor="#C8FF00" />
                  <stop offset="56%" stopColor="#DEFE68" />
                  <stop offset="100%" stopColor="#F5F3EF" />
                </radialGradient>
              </defs>

              {/* Outer dashed ring */}
              <circle
                cx="132"
                cy="132"
                r="112"
                fill="none"
                stroke="#3A3D3B"
                strokeWidth="1"
                strokeDasharray="2 4"
              />
              {/* Middle solid ring */}
              <circle cx="132" cy="132" r="82" fill="none" stroke="#4D504D" strokeWidth="1" />
              {/* Inner solid ring */}
              <circle cx="132" cy="132" r="54" fill="none" stroke="#666965" strokeWidth="1" />

              {/* Luminous lime-to-alabaster center orb */}
              <circle cx="132" cy="132" r="36" fill="url(#landingOrbCore)" />
              <circle
                cx="132"
                cy="132"
                r="36"
                fill="none"
                stroke="#F5F3EF"
                strokeOpacity="0.35"
                strokeWidth="1.4"
              />
              <text
                x="132"
                y="138"
                textAnchor="middle"
                fill="#050606"
                fontFamily="Cormorant Garamond, Georgia, serif"
                fontStyle="italic"
                fontWeight="600"
                fontSize="20"
              >
                AI
              </text>

              {/* Outer ring nodes */}
              {[12, 58, 108, 154, 198, 248, 304].map((deg, idx) => {
                const rad = (deg * Math.PI) / 180;
                return (
                  <circle
                    key={`lo-${idx}`}
                    cx={132 + 112 * Math.cos(rad)}
                    cy={132 + 112 * Math.sin(rad)}
                    r={2.2}
                    fill="#666965"
                  />
                );
              })}

              {/* Middle ring nodes */}
              {[25, 118, 212, 315].map((deg, idx) => {
                const rad = (deg * Math.PI) / 180;
                return (
                  <circle
                    key={`lm-${idx}`}
                    cx={132 + 82 * Math.cos(rad)}
                    cy={132 + 82 * Math.sin(rad)}
                    r={3.5}
                    fill="#F5F3EF"
                  />
                );
              })}

              {/* Inner ring nodes */}
              {[15, 105, 195, 285].map((deg, idx) => {
                const rad = (deg * Math.PI) / 180;
                return (
                  <circle
                    key={`li-${idx}`}
                    cx={132 + 54 * Math.cos(rad)}
                    cy={132 + 54 * Math.sin(rad)}
                    r={4.8}
                    fill="#C8FF00"
                    stroke="#050606"
                    strokeWidth="1.2"
                  />
                );
              })}

              <text
                x="216"
                y="62"
                fill="#9A9891"
                fontFamily="JetBrains Mono, monospace"
                fontSize="8"
                letterSpacing="0.08em"
              >
                TRACKS
              </text>
              <text
                x="198"
                y="88"
                fill="#F5F3EF"
                fontFamily="JetBrains Mono, monospace"
                fontSize="8"
                letterSpacing="0.08em"
              >
                DELIVERY
              </text>
              <text
                x="182"
                y="112"
                fill="#C8FF00"
                fontFamily="JetBrains Mono, monospace"
                fontSize="8"
                fontWeight="600"
                letterSpacing="0.08em"
              >
                DEPTH
              </text>
            </svg>
          </div>

          <div className="text-center font-mono text-[10.5px] text-[#9A9891]">
            7 role tracks · 5 rubric dimensions · local camera
          </div>
        </div>

        {/* N° 03 — STUDIO LEDGER */}
        <div className="lg:col-span-4 p-8 sm:p-10 flex flex-col justify-between gap-6">
          <div className="space-y-2">
            <div className="index-label">N° 03 — ARCHITECTURE</div>
            <div className="text-xs text-[#CBC8C1]">Calibrated evaluation rubric</div>
            <div className="display-numeral text-5xl sm:text-[56px] text-[#F5F3EF] pt-1">
              5 Dimensions
            </div>
            <div className="font-mono text-[10px] text-[#9A9891] pt-1">
              relevance · accuracy · structure · communication · impact
            </div>
          </div>

          <div className="divide-y divide-[#1F2222] border-t border-[#1F2222] text-xs">
            <div className="py-3.5 flex items-center justify-between gap-3">
              <span className="text-[#CBC8C1]">Question Prompter</span>
              <span className="font-mono font-medium text-[#F5F3EF]">Browser TTS</span>
            </div>
            <div className="py-3.5 flex items-center justify-between gap-3">
              <span className="text-[#CBC8C1]">Camera &amp; Video</span>
              <span className="font-mono font-medium text-[#F5F3EF]">Local in Browser</span>
            </div>
            <div className="py-3.5 flex items-center justify-between gap-3">
              <span className="text-[#CBC8C1]">Response Timers</span>
              <span className="font-mono font-medium text-[#F5F3EF] tabular-nums">
                90s · 120s · 180s
              </span>
            </div>
            <div className="py-3.5 flex items-center justify-between gap-3">
              <span className="text-[#CBC8C1]">Practice Studio</span>
              <Link
                to="/dashboard"
                className="font-editorial text-lg font-semibold text-[#C8FF00] hover:text-[#F5F3EF] transition-colors inline-flex items-center gap-1"
              >
                <span>Open Cockpit</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* ROW 2 — FULL-WIDTH STUDIO WORKFLOW CURVE (N° 04, matching reference middle band) */}
      <section className="p-8 sm:p-10 border-b border-[#1F2222] space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="index-label">N° 04 — SESSION WORKFLOW, END TO END</div>
          <div className="flex items-center gap-5 font-mono text-[10.5px] uppercase tracking-[0.1em] text-[#9A9891]">
            <span className="text-[#F5F3EF] font-semibold border-b-2 border-[#C8FF00] pb-0.5">
              SPOKEN
            </span>
            <span>TEXT-ONLY</span>
            <span>FOLLOW-UPS</span>
            <span>STUDY PLAN</span>
          </div>
        </div>

        <div className="w-full overflow-x-auto">
          <svg
            viewBox="0 0 1120 205"
            className="w-full min-w-[680px] h-48 sm:h-52"
            role="img"
            aria-label="Four-stage interview workflow: Configure Track, Speak or Type Answer, Gemini Rubric Scoring, and Personalised Study Plan"
          >
            <defs>
              <linearGradient id="landingCurveWash" x1="0" y1="0" x2="1" y2="0">
                <stop offset="0%" stopColor="#C8FF00" stopOpacity="0.38" />
                <stop offset="55%" stopColor="#C8FF00" stopOpacity="0.16" />
                <stop offset="100%" stopColor="#F5F3EF" stopOpacity="0.06" />
              </linearGradient>
              <linearGradient id="landingCurveFade" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="white" stopOpacity="1" />
                <stop offset="100%" stopColor="white" stopOpacity="0.04" />
              </linearGradient>
              <mask id="landingFadeMask">
                <rect x="0" y="0" width="1120" height="170" fill="url(#landingCurveFade)" />
              </mask>
            </defs>

            {/* Hairline baseline */}
            <line x1="16" y1="166" x2="1050" y2="166" stroke="#2E3333" strokeWidth="1" />

            {/* Electric lime under-curve wash */}
            <path
              d="M 24 134 C 130 130, 190 118, 280 114 C 370 110, 440 94, 540 88 C 650 82, 720 62, 810 68 C 900 74, 960 88, 1044 82 L 1044 166 L 24 166 Z"
              fill="url(#landingCurveWash)"
              mask="url(#landingFadeMask)"
            />

            {/* Crisp electric lime curve */}
            <path
              d="M 24 134 C 130 130, 190 118, 280 114 C 370 110, 440 94, 540 88 C 650 82, 720 62, 810 68 C 900 74, 960 88, 1044 82"
              fill="none"
              stroke="#C8FF00"
              strokeWidth="1.9"
            />

            {/* Milestone 1 flag */}
            <line x1="250" y1="74" x2="250" y2="115" stroke="#4D504D" strokeWidth="1" />
            <circle cx="250" cy="115" r="4" fill="#C8FF00" stroke="#050606" strokeWidth="1.6" />
            <rect
              x="256"
              y="64"
              width="150"
              height="34"
              rx="6"
              fill="#0E1010"
              stroke="#2E3333"
              strokeWidth="1"
            />
            <text
              x="266"
              y="78"
              fill="#F5F3EF"
              fontFamily="JetBrains Mono, monospace"
              fontSize="9"
              fontWeight="600"
            >
              TRACK &amp; RESUME
            </text>
            <text
              x="266"
              y="91"
              fill="#9A9891"
              fontFamily="JetBrains Mono, monospace"
              fontSize="8"
            >
              STEP 01 · CALIBRATE
            </text>

            {/* Milestone 2 flag */}
            <line x1="742" y1="24" x2="742" y2="66" stroke="#4D504D" strokeWidth="1" />
            <circle cx="742" cy="66" r="4" fill="#C8FF00" stroke="#050606" strokeWidth="1.6" />
            <rect
              x="748"
              y="14"
              width="154"
              height="34"
              rx="6"
              fill="#0E1010"
              stroke="#2E3333"
              strokeWidth="1"
            />
            <text
              x="758"
              y="28"
              fill="#F5F3EF"
              fontFamily="JetBrains Mono, monospace"
              fontSize="9"
              fontWeight="600"
            >
              RUBRIC V2 SCORED
            </text>
            <text
              x="758"
              y="41"
              fill="#9A9891"
              fontFamily="JetBrains Mono, monospace"
              fontSize="8"
            >
              STEP 03 · SERVER HMAC
            </text>

            {/* Endpoint dot + electric lime pill with obsidian text */}
            <circle cx="1044" cy="82" r="4.8" fill="#C8FF00" stroke="#050606" strokeWidth="1.6" />
            <rect x="972" y="46" width="84" height="24" rx="12" fill="#C8FF00" />
            <text
              x="1014"
              y="62"
              textAnchor="middle"
              fill="#050606"
              fontFamily="JetBrains Mono, monospace"
              fontSize="10"
              fontWeight="700"
            >
              Scorecard
            </text>

            {/* X-axis stage labels */}
            <text x="24" y="188" fill="#9A9891" fontFamily="JetBrains Mono, monospace" fontSize="9.5">
              01 CONFIGURE
            </text>
            <text x="310" y="188" fill="#9A9891" fontFamily="JetBrains Mono, monospace" fontSize="9.5">
              02 DEVICE CHECK
            </text>
            <text x="620" y="188" fill="#9A9891" fontFamily="JetBrains Mono, monospace" fontSize="9.5">
              03 SPEAK OR TYPE
            </text>
            <text x="935" y="188" fill="#9A9891" fontFamily="JetBrains Mono, monospace" fontSize="9.5">
              04 STUDY PLAN
            </text>
          </svg>
        </div>
      </section>

      {/* ROW 3 — 3-Column Bottom Editorial Band (N° 05, N° 06, N° 07) */}
      <section className="grid grid-cols-1 lg:grid-cols-12">
        {/* N° 05 — CALIBRATED PACING BAR */}
        <div className="lg:col-span-4 p-8 sm:p-10 lg:border-r border-b lg:border-b-0 border-[#1F2222] flex flex-col justify-between gap-6">
          <div className="space-y-3">
            <div className="index-label">N° 05 — SESSION PACING</div>
            <div className="flex items-baseline gap-2.5">
              <span className="display-numeral text-5xl text-[#F5F3EF]">3–8</span>
              <span className="font-mono text-[11px] text-[#CBC8C1]">questions · timed or free</span>
            </div>
          </div>

          <div className="space-y-2.5">
            <div className="h-10 w-full rounded-full border border-[#2E3333] bg-[#0E1010] p-1 flex items-center">
              <div className="h-full w-3/4 rounded-full iridescent-bar" />
            </div>
            <div className="flex justify-between font-mono text-[10px] text-[#9A9891] tabular-nums">
              <span>EASY 90S</span>
              <span>MEDIUM 120S</span>
              <span>HARD 180S</span>
            </div>
          </div>

          <p className="text-xs text-[#CBC8C1] leading-relaxed">
            Every session supports browser voice capture, 1-click answer reset, manual editing, and
            optional adaptive follow-up questions.
          </p>
        </div>

        {/* N° 06 — STUDIO CAPABILITIES */}
        <div className="lg:col-span-4 p-8 sm:p-10 lg:border-r border-b lg:border-b-0 border-[#1F2222] flex flex-col justify-between gap-5">
          <div className="flex items-center justify-between">
            <span className="index-label">N° 06 — CORE CAPABILITIES</span>
            <span className="font-mono text-[10px] px-2 py-0.5 rounded-full bg-[#C8FF00] text-[#050606] font-semibold">
              4 MODULES
            </span>
          </div>

          <div className="divide-y divide-[#1F2222] border-y border-[#1F2222] text-xs">
            <div className="py-3 flex justify-between gap-4">
              <span className="font-medium text-[#F5F3EF]">Spoken Question Prompter</span>
              <span className="font-mono text-[10.5px] text-[#9A9891] shrink-0">Skip &amp; Replay</span>
            </div>
            <div className="py-3 flex justify-between gap-4">
              <span className="font-medium text-[#F5F3EF]">Local Camera Preview</span>
              <span className="font-mono text-[10.5px] text-[#9A9891] shrink-0">Stays in Browser</span>
            </div>
            <div className="py-3 flex justify-between gap-4">
              <span className="font-medium text-[#F5F3EF]">Speech Delivery Metrics</span>
              <span className="font-mono text-[10.5px] text-[#9A9891] shrink-0">WPM &amp; Fillers</span>
            </div>
            <div className="py-3 flex justify-between gap-4">
              <span className="font-medium text-[#F5F3EF]">Personalised Study Plan</span>
              <span className="font-mono text-[10.5px] text-[#9A9891] shrink-0">Copy &amp; Print</span>
            </div>
          </div>

          <div className="font-mono text-[10.5px] text-[#9A9891]">
            Export JSON or delete all account data anytime.
          </div>
        </div>

        {/* N° 07 — VERIFICATION CERTIFICATE */}
        <div className="lg:col-span-4 p-8 sm:p-10 flex items-center">
          <div className="certificate-surface border border-[#2E3333] rounded-2xl p-6 w-full space-y-5">
            <div className="flex items-start justify-between gap-4">
              <div className="space-y-1">
                <div className="index-label">N° 07 — EVALUATION CERTIFICATE</div>
                <div className="font-editorial italic text-2xl sm:text-[26px] text-[#F5F3EF] leading-tight">
                  Rubric v2 verified
                </div>
                <div className="font-mono text-[9.5px] uppercase tracking-[0.12em] text-[#C8FF00] font-semibold">
                  SERVER-SIGNED · GOOGLE GEMINI
                </div>
              </div>

              <div className="w-13 h-13 rounded-full border border-dashed border-[#F5F3EF]/35 p-1.5 shrink-0 flex items-center justify-center bg-[#050606]">
                <div className="w-full h-full rounded-full iridescent-orb flex items-center justify-center">
                  <Check className="w-4 h-4 text-[#050606]" strokeWidth={2.4} />
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4 pt-3 border-t border-[#1F2222] text-xs">
              <div>
                <div className="font-mono text-[9px] uppercase tracking-[0.12em] text-[#9A9891]">
                  MODEL ENGINE
                </div>
                <div className="font-mono text-[11px] text-[#F5F3EF] font-medium mt-0.5">
                  Gemini Server API
                </div>
              </div>
              <div>
                <div className="font-mono text-[9px] uppercase tracking-[0.12em] text-[#9A9891]">
                  MEDIA PRIVACY
                </div>
                <div className="font-mono text-[11px] text-[#F5F3EF] font-medium mt-0.5">
                  Zero Video Upload
                </div>
              </div>
            </div>

            <div className="pt-3 border-t border-[#1F2222] flex items-center justify-between font-mono text-[10px] uppercase tracking-[0.1em]">
              <span className="text-[#9A9891]">READY FOR PRACTICE</span>
              <Link
                to="/dashboard"
                className="text-[#C8FF00] font-semibold hover:text-[#F5F3EF] transition-colors inline-flex items-center gap-1"
              >
                <span>LAUNCH STUDIO</span>
                <ArrowUpRight className="w-3 h-3" />
              </Link>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
